import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import { resolveActiveVideoModel } from "../src/core/engineProfileLogic.js";
import { createFacePoseEvaluator, evaluateFaceFrame } from "../src/core/facePoseEvaluator.js";
import {
  computeFaceBoundingBox,
  deriveFallbackFaceDataFromPoseLandmarks,
  extractEulerFromFaceLandmarks,
  extractEulerFromFaceMatrix,
  extractFacePoseFromDetection,
  mirrorFaceReferencePose
} from "../src/core/facePoseLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { encodePoseToQrPayload } from "../src/core/poseQrCodec.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PORTRAIT_HINT_DICTIONARY } from "../src/core/voiceHintsCatalog.js";
import { createFaceImageService, detectFaceOnImage } from "../src/services/faceImageService.js";
import { createFaceLandmarkerService } from "../src/services/faceLandmarkerService.js";
import { enqueueSharedWasmOp, isSharedWasmQueueBusy } from "../src/services/mediapipeOpQueue.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { createCameraFrameDetector } from "../src/ui/cameraFrameDetector.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { COLOR_LOCKED } from "../src/ui/overlayStyleRenderer.js";
import { drawPortraitGuide } from "../src/ui/portraitGuideRenderer.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";

function deferred() {
  /** @type {(v?: unknown) => void} */
  let res = () => {};
  return { promise: new Promise((r) => (res = r)), resolve: res };
}

function buildMatrix(yawDeg, pitchDeg, rollDeg, rowMajor = false) {
  const [y, p, r] = [yawDeg, pitchDeg, rollDeg].map((d) => (d * Math.PI) / 180);
  const [cy, sy, cp, sp] = [Math.cos(y), Math.sin(y), Math.cos(p), Math.sin(p)];
  const [cr, sr] = [Math.cos(r), Math.sin(r)];
  const m = [
    [cy * cr + sy * sp * sr, cy * sr - sy * sp * cr, sy * cp, 0],
    [-cp * sr, cp * cr, sp, 0],
    [-sy * cr + cy * sp * sr, -sy * sr - cy * sp * cr, cy * cp, -40],
    [0, 0, 0, 1]
  ];
  const out = new Float32Array(16);
  for (let row = 0; row < 4; row += 1)
    for (let col = 0; col < 4; col += 1)
      out[rowMajor ? row * 4 + col : col * 4 + row] = m[row][col];
  return out;
}

function buildFaceLms(yawDeg = 0, pitchDeg = 0, rollDeg = 0, use3d = true) {
  const [cx, cy, rx, ry] = [0.5, 0.44, 0.18, 0.2];
  const lms = Array.from({ length: 478 }, () => ({ x: cx, y: cy, z: 0 }));
  const [yR, pR, rR] = [yawDeg, pitchDeg, rollDeg].map((d) => (d * Math.PI) / 180);
  const rot = (dx, dy) => ({
    x: cx + dx * Math.cos(rR) - dy * Math.sin(rR),
    y: cy + dx * Math.sin(rR) + dy * Math.cos(rR)
  });
  const [zC, xC] = [use3d ? rx * Math.sin(yR) : 0, use3d ? Math.max(0.01, rx * Math.cos(yR)) : rx];
  lms[234] = { ...rot(-xC, 0), z: -zC };
  lms[454] = { ...rot(xC, 0), z: zC };
  lms[10] = { ...rot(0, -ry), z: use3d ? ry * Math.sin(pR) : 0 };
  lms[152] = { ...rot(0, ry), z: use3d ? -ry * Math.sin(pR) : 0 };
  lms[33] = { ...rot(-xC * 0.52, -ry * 0.1), z: 0 };
  lms[263] = { ...rot(xC * 0.52, -ry * 0.1), z: 0 };
  lms[1] = { ...rot(rx * Math.sin(yR), ry * (0.08 - pitchDeg / 70)), z: -0.05 };
  return lms;
}

/** @param {Partial<import("../src/core/faceTypes.js").FaceReferencePose>} [o] */
const facePose = (o = {}) => ({
  yawDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  centerX: 0.5,
  centerY: 0.44,
  radiusX: 0.2,
  radiusY: 0.18,
  eyeLineY: -0.1,
  noseOffsetX: 0,
  isProfile: false,
  autoDetected: true,
  ...o
});

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] */
const faceRef = (o = {}) => {
  const lms = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "face-1",
    name: "Портрет",
    source: "custom",
    category: "portrait",
    framing: "closeup",
    framingLabel: "Крупный план",
    imageDataUrl: "",
    aspect: 538 / 720,
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    trackingMode: "face",
    faceGuideStyle: "oval",
    faceData: facePose({ yawDeg: -10, rollDeg: -12, noseOffsetX: -0.15 }),
    createdAt: 1000,
    ...o
  });
};

function makeCtx() {
  /** @type {number[]} */
  const alphas = [];
  /** @type {number[][]} */
  const dashes = [];
  const n = vi.fn();
  const keys =
    "clearRect save restore translate rotate rect clip beginPath moveTo lineTo quadraticCurveTo fill";
  const ctx = Object.assign(Object.fromEntries(keys.split(" ").map((k) => [k, n])), {
    canvas: null,
    globalAlpha: 1,
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    ellipse: vi.fn(),
    arc: vi.fn(),
    setLineDash: vi.fn((d) => dashes.push([...d])),
    createLinearGradient: () => ({ addColorStop: n }),
    stroke: vi.fn(() => alphas.push(ctx.globalAlpha))
  });
  return { ctx: /** @type {any} */ (ctx), alphas, dashes };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AI-40 Core & Evaluator: Euler ±90°, mirror symmetry, scoring, hints & breakdown", () => {
  it("extracts Euler from 4x4 matrix (col/row-major) & 3D/2D landmark fallback up to ±85°", () => {
    const cases = [
      [0, 0, 0],
      [45, 10, -15],
      [-45, -12, 18],
      [85, 5, -10],
      [-85, -8, 12]
    ];
    for (const [y, p, r] of cases) {
      const col = extractEulerFromFaceMatrix(buildMatrix(y, p, r, false));
      const row = extractEulerFromFaceMatrix(buildMatrix(y, p, r, true));
      expect([col?.yawDeg, col?.pitchDeg, col?.rollDeg].map(Math.round)).toEqual([y, p, r]);
      expect([row?.yawDeg, row?.pitchDeg].map(Math.round)).toEqual([y, p]);
    }
    expect(extractEulerFromFaceMatrix(new Float32Array(16))).toBeNull();

    for (const yaw of [0, 45, -45, 85, -85]) {
      const lms = buildFaceLms(yaw, 8, -10, true);
      expect(Math.abs((extractEulerFromFaceLandmarks(lms)?.yawDeg ?? 0) - yaw)).toBeLessThanOrEqual(
        4
      );
      const det = extractFacePoseFromDetection({ faceLandmarks: lms, transformationMatrix: null });
      expect([det?.autoDetected, det?.isProfile]).toEqual([true, Math.abs(yaw) >= 45]);
    }
    expect(extractEulerFromFaceLandmarks(buildFaceLms(-85, 0, 0, false))?.yawDeg).toBeLessThan(-70);
    const orig = facePose({
      yawDeg: 22,
      pitchDeg: 7,
      rollDeg: -15,
      centerX: 0.42,
      noseOffsetX: 0.35
    });
    const mir = mirrorFaceReferencePose(orig);
    expect(mir).toMatchObject({
      yawDeg: -22,
      pitchDeg: 7,
      rollDeg: 15,
      centerX: 0.58,
      noseOffsetX: -0.35
    });
    expect(mirrorFaceReferencePose(mir)).toEqual(orig);
    expect(deriveFallbackFaceDataFromPoseLandmarks(createDefaultSkeleton())?.autoDetected).toBe(
      false
    );
    expect(computeFaceBoundingBox(buildFaceLms())).not.toBeNull();
  });

  it("scores exact match (100), preserves mirror symmetry & emits prioritized hints/factors", () => {
    const ref = faceRef({ faceData: facePose({ yawDeg: -15, rollDeg: -10 }) });
    const ev = createFacePoseEvaluator();
    const locked = ev.evaluateFaceFrame({
      ref,
      faceDetection: mirrorFaceReferencePose(ref.faceData),
      mirrorCamera: true,
      dtMs: 33,
      timestamp: 500
    });
    expect(locked).toMatchObject({
      mode: "detected",
      score: 100,
      trackingState: "locked",
      hintId: "face_hold",
      hint: PORTRAIT_HINT_DICTIONARY.face_hold
    });
    expect(locked.faceEvaluation.breakdownFactors).toEqual([]);

    const turnL = evaluateFaceFrame({ ref, faceDetection: facePose({ yawDeg: 10, rollDeg: -10 }) });
    expect(turnL.score).toBeLessThan(80);
    expect([turnL.hintId, turnL.faceEvaluation.turnDirection]).toEqual(["face_turn_left", "left"]);
    expect(turnL.faceEvaluation.breakdownFactors[0]?.reasonId).toBe("face_yaw_right");

    const mir = evaluateFaceFrame({
      ref,
      faceDetection: facePose({ yawDeg: -10, rollDeg: 10 }),
      mirrorRef: true
    });
    expect([mir.score, mir.hintId, mir.faceEvaluation.turnDirection]).toEqual([
      turnL.score,
      "face_turn_right",
      "right"
    ]);

    const h = (p) => evaluateFaceFrame({ ref, faceDetection: facePose(p) }).hintId;
    expect(h({ yawDeg: -15, rollDeg: -10, radiusX: 0.08, radiusY: 0.08 })).toBe("face_come_closer");
    expect(h({ yawDeg: -15, pitchDeg: -22, rollDeg: -10 })).toBe("face_chin_up");
    expect(h({ yawDeg: -15, pitchDeg: 22, rollDeg: -10 })).toBe("face_chin_down");
    expect(h({ yawDeg: -15, rollDeg: 18 })).toBe("tilt_head_left");
    expect(evaluateFaceFrame({ ref, faceDetection: null, dtMs: 33 })).toMatchObject({
      mode: "waiting",
      trackingState: "waiting",
      score: 0,
      hintId: "face_come_closer",
      shouldShoot: false
    });
  });
});

describe("AI-40 WASM queue, face services, BUG-68 exclusivity, QR & Renderer", () => {
  it("serializes shared WASM queue, skips video detect when busy & closes sync-idle vs queued-busy", async () => {
    const g1 = deferred();
    /** @type {string[]} */
    const log = [];
    const op1 = enqueueSharedWasmOp(
      async () => (log.push("1s"), await g1.promise, log.push("1e"), "ok1")
    );
    expect(isSharedWasmQueueBusy()).toBe(true);
    const op2 = enqueueSharedWasmOp(() => (log.push("2"), "ok2"));

    const closeMock = vi.fn();
    const detectMock = vi.fn(() => ({
      faceBlendshapes: [{ categories: [{ categoryName: "browDownLeft", score: 0.1 }] }],
      faceLandmarks: [buildFaceLms(12)],
      facialTransformationMatrixes: [{ data: buildMatrix(12, 0, 0) }]
    }));
    const svc = createFaceLandmarkerService({
      loadVision: vi.fn().mockResolvedValue({ wasm: true }),
      createFromOptions: /** @type {any} */ (
        vi.fn().mockResolvedValue({ detectForVideo: detectMock, close: closeMock })
      )
    });
    const vid = /** @type {any} */ ({ videoWidth: 480, videoHeight: 640, readyState: 4 });
    expect(svc.detectForVideo(vid, 100)).toMatchObject({ attempted: false, faceLandmarks: null });

    g1.resolve();
    await expect(Promise.all([op1, op2])).resolves.toEqual(["ok1", "ok2"]);
    expect([log, isSharedWasmQueueBusy()]).toEqual([["1s", "1e", "2"], false]);

    svc.detectForVideo(vid, 100);
    await vi.waitFor(() => expect(svc.isInitialized()).toBe(true));
    const res = svc.detectForVideo(vid, 200);
    expect([res.attempted, res.faceLandmarks?.length, res.transformationMatrix?.length]).toEqual([
      true,
      478,
      16
    ]);

    const g2 = deferred();
    const blocker = enqueueSharedWasmOp(() => g2.promise);
    svc.dispose();
    expect(closeMock).not.toHaveBeenCalled();
    g2.resolve();
    await blocker;
    await vi.waitFor(() => expect(closeMock).toHaveBeenCalledTimes(1));
  });

  it("runs faceImageService create outside queue, detect inside, GPU->CPU fallback & 0x0 cleanup", async () => {
    /** @type {Array<{ width: number, height: number }>} */
    const canvases = [];
    /** @type {string[]} */
    const fills = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const c2d = {
          fillStyle: "",
          filter: "",
          save: vi.fn(),
          restore: vi.fn(),
          drawImage: vi.fn(),
          fillRect: vi.fn(() => fills.push(c2d.fillStyle)),
          getImageData: vi.fn(() => ({
            data: new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 0])
          }))
        };
        const c = { width: 0, height: 0, getContext: () => c2d };
        canvases.push(c);
        return c;
      }
    });

    let [qCreate, qDetect] = [false, false];
    const closeMock = vi.fn();
    const detectMock = vi
      .fn()
      .mockImplementationOnce(() => ((qDetect = isSharedWasmQueueBusy()), { faceLandmarks: [] }))
      .mockImplementationOnce(() => ({
        faceLandmarks: [buildFaceLms(-20)],
        facialTransformationMatrixes: [{ data: buildMatrix(-20, 4, -8) }],
        faceBlendshapes: [{ categories: [{ categoryName: "mouthSmileLeft", score: 0.4 }] }]
      }));
    const createMock = vi
      .fn()
      .mockImplementationOnce(
        async () => ((qCreate = isSharedWasmQueueBusy()), Promise.reject(new Error("GPU")))
      )
      .mockResolvedValueOnce({ detect: detectMock, close: closeMock });

    const imgSvc = createFaceImageService({
      getVisionFileset: vi.fn().mockResolvedValue({ wasm: true }),
      createFromOptions: /** @type {any} */ (createMock)
    });
    const res = await imgSvc.detectFaceOnImage(
      /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 500 })
    );
    expect([res.found, qCreate, qDetect, createMock.mock.calls.length]).toEqual([
      true,
      false,
      true,
      2
    ]);
    expect(res.faceData?.yawDeg).toBeCloseTo(-20, 0);
    expect(fills).toContain("#9E9E9E");
    expect(canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true);
    expect(canvases.length).toBeGreaterThanOrEqual(2);
    await imgSvc.disposeFaceImageLandmarker();
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(typeof detectFaceOnImage).toBe("function");
  });

  it("enforces BUG-68 basic 1-network exclusivity, QR face rejection, guide renderer & guardrails", () => {
    expect(resolveActiveVideoModel("basic", "face")).toBe("face");
    expect(resolveActiveVideoModel("advanced", "face")).toBe("face");
    expect(resolveActiveVideoModel("basic", "silhouette")).toBe("none");
    expect(resolveActiveVideoModel("basic", "skeleton")).toBe("pose");

    const poseSpy = vi.spyOn(mediapipeService, "detectPosesOnVideo").mockReturnValue([]);
    const getImgData = vi.fn();
    const faceDetect = vi.fn(() => ({
      blendshapes: null,
      faceLandmarks: buildFaceLms(-10),
      transformationMatrix: buildMatrix(-10, 0, -12),
      attempted: true,
      status: /** @type {const} */ ("gpu")
    }));
    const faceDispose = vi.fn();
    const faceSvc = /** @type {any} */ ({
      detectForVideo: faceDetect,
      getStatus: () => "gpu",
      isInitialized: () => true,
      dispose: faceDispose
    });
    const det = createCameraFrameDetector({
      pipeline: createCameraFramePipeline(),
      preRotator: /** @type {any} */ ({
        prepareFrame: (v) => ({ source: v, angleDeg: 0, rotated: false }),
        reset: vi.fn(),
        dispose: vi.fn()
      }),
      faceLandmarkerService: faceSvc
    });
    const video = /** @type {any} */ ({
      videoWidth: 480,
      videoHeight: 640,
      readyState: 4,
      currentTime: 1,
      getImageData: getImgData
    });
    const ref = faceRef();
    const runFrame = (r, now) =>
      det.detectFrame({
        video,
        ref: r,
        isRecordingPose: false,
        now,
        videoAspect: 0.75,
        engineProfile: "basic"
      });

    runFrame(ref, 1000);
    runFrame(ref, 1016);
    expect(faceDetect).toHaveBeenCalledTimes(1);
    expect(poseSpy).not.toHaveBeenCalled();
    expect(getImgData).not.toHaveBeenCalled();
    expect(det.getLastFaceDetection()?.result.attempted).toBe(true);
    expect(det.getLastFaceRoi()).not.toBeNull();
    expect(det.getFaceLandmarkerService()).toBe(faceSvc);

    video.currentTime = 2;
    runFrame({ ...ref, trackingMode: "skeleton" }, 1050);
    expect(faceDispose).toHaveBeenCalledTimes(1);
    expect(poseSpy).toHaveBeenCalledTimes(1);
    expect(() => encodePoseToQrPayload(ref)).toThrow("только для поз в режиме «Скелет».");

    const faceData = PRESET_DEFINITIONS.find((p) => p.id === "closeup-portrait")?.faceData || null;
    expect(faceData).not.toBeNull();
    const [s1, s2, s3] = [makeCtx(), makeCtx(), makeCtx()];
    const gBase = { width: 390, height: 844, faceData, opacity: 100 };
    drawPortraitGuide(s1.ctx, { ...gBase, guideStyle: "oval", turnDirection: "left" });
    expect(s1.dashes.some((d) => d[0] === 7 && d[1] === 5)).toBe(true);
    drawPortraitGuide(s2.ctx, { ...gBase, guideStyle: "axes", isEmpty: true });
    expect(Math.max(...s2.alphas)).toBeLessThanOrEqual(0.45);
    const ev = evaluateFaceFrame({
      ref: faceRef({ faceData }),
      faceDetection: faceData
    }).faceEvaluation;
    const sm = { initialized: false, cx: 0, cy: 0, torsoPx: 0 };
    drawStageOverlay(s3.ctx, 390, 844, null, null, 538 / 720, false, sm, null, 80, {
      trackingMode: "face",
      faceData,
      faceGuideStyle: "oval",
      faceEvaluation: ev
    });
    expect(COLOR_LOCKED).toBe("#34D399");
    expect(s3.ctx.ellipse).toHaveBeenCalled();

    const built = buildInitialPresets().find((p) => p.id === "closeup-portrait");
    expect(built).toMatchObject({ trackingMode: "face", faceGuideStyle: "oval" });
    expect(built?.faceData?.autoDetected).toBe(true);

    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    expect(read("src/ui/portraitGuideRenderer.js")).not.toMatch(
      /#34d399|52,\s*211,\s*153|OffscreenCanvas|createElement\(/i
    );
    expect(read("src/services/faceLandmarkerService.js").split(/\r?\n/).length).toBeLessThanOrEqual(
      200
    );
    for (const rel of ["src/core/facePoseLogic.js", "src/core/facePoseEvaluator.js"]) {
      expect(read(rel)).not.toMatch(
        /\b(document|window|navigator|localStorage)\b|\.\.\/(ui|services|state)\//
      );
    }
  });
});
