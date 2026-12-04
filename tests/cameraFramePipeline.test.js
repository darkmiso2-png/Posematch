/* global Blob */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCapturedShotRecord,
  createCameraFramePipeline
} from "../src/core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS, SHUTTER_COOLDOWN_MS } from "../src/core/constants.js";
import { createDefaultOverlayTransform } from "../src/core/overlayTransformLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";

/** @returns {import("../src/core/types.js").PoseReference} */
function makeRef(overrides = {}) {
  const skeleton = createDefaultSkeleton();
  return {
    id: "ref-1",
    name: "Прямая стойка",
    source: "preset",
    category: "fullbody",
    framing: "full",
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skeleton,
    autoLandmarks: skeleton,
    autoDetected: true,
    createdAt: 1000,
    ...overrides
  };
}

/** @returns {import("../src/core/types.js").RuntimeStatus} */
function makeRuntime(overrides = {}) {
  return {
    mpStatus: "gpu",
    mpMessage: "",
    cameraReady: true,
    cameraError: null,
    isRecordingPose: false,
    countdownSec: 0,
    holdMs: 0,
    shutterCooldownMs: 0,
    ...overrides
  };
}

describe("cameraFramePipeline: DOM-free evaluation, precache & shot record", () => {
  it("is strictly DOM-free and registered with cameraShotCapture in PRECACHE_URLS", () => {
    const src = readFileSync(resolve(process.cwd(), "src/core/cameraFramePipeline.js"), "utf8");
    expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(PRECACHE_URLS).toContain("./src/core/cameraFramePipeline.js");
    expect(PRECACHE_URLS).toContain("./src/ui/cameraShotCapture.js");
  });

  it("returns free mode with cooldown decay and proximity reset when ref is null", () => {
    const pipeline = createCameraFramePipeline();
    const res = pipeline.evaluateFrame({
      ref: null,
      userLandmarks: null,
      userWorldLandmarks: null,
      videoAspect: 4 / 3,
      mirrorCamera: true,
      dtMs: 100,
      timestamp: 1000,
      streamReady: true,
      isTimerRunning: false,
      settings: normalizeSettings(null),
      overlayTransform: createDefaultOverlayTransform(),
      runtime: makeRuntime({ holdMs: 400, shutterCooldownMs: 250 })
    });

    expect(res.mode).toBe("free");
    expect(res.trackingState).toBe("free");
    expect(res.score).toBe(0);
    expect(res.holdMs).toBe(0);
    expect(res.cooldownMs).toBe(150);
    expect(res.shouldShoot).toBe(false);
    expect(res.shouldResetProximity).toBe(true);
    expect(res.refLms).toBeNull();
  });

  it("returns waiting mode with transformed reference and enter_frame hint when no person", () => {
    const pipeline = createCameraFramePipeline();
    const ref = makeRef();
    const res = pipeline.evaluateFrame({
      ref,
      userLandmarks: null,
      userWorldLandmarks: null,
      videoAspect: 0.75,
      mirrorCamera: false,
      dtMs: 30,
      timestamp: 1000,
      streamReady: true,
      isTimerRunning: false,
      settings: { ...normalizeSettings(null), mirrorRef: true },
      overlayTransform: createDefaultOverlayTransform(),
      runtime: makeRuntime({ holdMs: 300, shutterCooldownMs: 0 })
    });

    expect(res.mode).toBe("waiting");
    expect(res.trackingState).toBe("waiting");
    expect(res.hint).toBe("Встань в кадр");
    expect(res.hintId).toBe("enter_frame");
    expect(res.holdMs).toBe(0);
    expect(res.refLms?.[0].x).toBeCloseTo(1 - ref.landmarks[0].x, 5);
  });

  it("triggers auto shutter after AUTO_SHUTTER_HOLD_MS and suppresses voice while locked/cooldown", () => {
    const pipeline = createCameraFramePipeline();
    const ref = makeRef();
    const user = ref.landmarks.map((p) => ({ ...p }));
    const settings = { ...normalizeSettings(null), mirrorRef: false, threshold: 80 };

    const shotRes = pipeline.evaluateFrame({
      ref,
      userLandmarks: user,
      userWorldLandmarks: null,
      videoAspect: ref.aspect,
      mirrorCamera: false,
      dtMs: 50,
      timestamp: 1200,
      streamReady: true,
      isTimerRunning: false,
      settings,
      overlayTransform: createDefaultOverlayTransform(),
      runtime: makeRuntime({ holdMs: AUTO_SHUTTER_HOLD_MS - 30, shutterCooldownMs: 0 })
    });

    expect(shotRes.mode).toBe("detected");
    expect(shotRes.trackingState).toBe("locked");
    expect(shotRes.shouldShoot).toBe(true);
    expect(shotRes.cooldownMs).toBe(SHUTTER_COOLDOWN_MS);
    expect(shotRes.hint).toBe("Снимок сохранён!");
    expect(shotRes.shouldSpeak).toBe(false);

    const manualRes = pipeline.evaluateFrame({
      ref,
      userLandmarks: user,
      userWorldLandmarks: null,
      videoAspect: ref.aspect,
      mirrorCamera: false,
      dtMs: 50,
      timestamp: 1250,
      streamReady: true,
      isTimerRunning: false,
      settings: { ...settings, captureMode: "manual" },
      overlayTransform: createDefaultOverlayTransform(),
      runtime: makeRuntime({ holdMs: AUTO_SHUTTER_HOLD_MS, shutterCooldownMs: 0 })
    });
    expect(manualRes.shouldShoot).toBe(false);
    expect(manualRes.holdMs).toBe(0);
  });

  it("preserves Subject Lock on resetDetection(false) and clears on resetDetection(true)/resetAll()", () => {
    const pipeline = createCameraFramePipeline();
    const main = createDefaultSkeleton();
    const passerby = main.map((p) => ({ ...p, x: Math.max(0.02, p.x - 0.35) }));

    const first = pipeline.selectValidatedPose([main], 1000, 1, () => null);
    expect(first.userLandmarks).toBe(main);

    pipeline.resetDetection(false);
    const duringGrace = pipeline.selectValidatedPose([passerby], 1200, 1, () => null);
    expect(duringGrace.userLandmarks).toBeNull();

    pipeline.resetDetection(true);
    const afterReset = pipeline.selectValidatedPose([passerby], 1250, 1, () => null);
    expect(afterReset.userLandmarks).toBe(passerby);

    pipeline.resetAll();
    const afterAll = pipeline.selectValidatedPose([main], 1300, 1, () => null);
    expect(afterAll.userLandmarks).toBe(main);
  });

  it("builds CapturedShot for active reference (with XOR mirror) and free shooting", () => {
    const ref = makeRef();
    const user = createDefaultSkeleton();
    const frame = { imageBlob: new Blob(["jpg"], { type: "image/jpeg" }), imageUrl: "blob:shot-1" };

    const withRef = buildCapturedShotRecord({
      activeRef: ref,
      mirrorRefSetting: true,
      overlayFlipX: true,
      userLandmarks: user,
      mirrorCamera: true,
      score: 91,
      frame,
      now: 5000,
      randomSuffix: "abcd"
    });
    expect(withRef.id).toBe("shot-5000-abcd");
    expect(withRef.refMirrored).toBe(false);
    expect(withRef.cameraMirrored).toBe(true);
    expect(withRef.score).toBe(91);
    expect(withRef.userLandmarks?.[0].x).toBeCloseTo(1 - user[0].x, 5);

    const free = buildCapturedShotRecord({
      activeRef: null,
      mirrorRefSetting: true,
      overlayFlipX: false,
      userLandmarks: null,
      mirrorCamera: false,
      score: 88,
      frame,
      now: 6000,
      randomSuffix: "ef12"
    });
    expect(free.referenceId).toBe("");
    expect(free.referenceName).toBe("Свободный кадр");
    expect(free.score).toBe(0);
    expect(free.refMirrored).toBe(false);
    expect(free.refLandmarks).toBeNull();
  });
});
