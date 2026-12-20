/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import { Haptics } from "../src/services/hapticsService.js";
import {
  cancelCalibrationDraft,
  clearActivePose,
  commitCalibrationDraft,
  deleteSavedCalibration,
  getState,
  openCalibrationDraft,
  updateSettings
} from "../src/state/store.js";
import * as squircleMascotMod from "../src/ui/squircleMascot.js";
import { createCalibrationFaceLoader } from "../src/ui/screens/calibrationFaceLoader.js";
import { resolveCalibrationStageHint } from "../src/ui/screens/calibrationModeSync.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const makeFaceData = (o = {}) => ({
  yawDeg: -12,
  pitchDeg: 3,
  rollDeg: -10,
  centerX: 0.44,
  centerY: 0.41,
  radiusX: 0.21,
  radiusY: 0.18,
  eyeLineY: -0.1,
  noseOffsetX: -0.14,
  isProfile: false,
  autoDetected: true,
  ...o
});

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] @returns {import("../src/core/types.js").PoseReference} */
function makeDraftPose(o = {}) {
  const lms = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "face-ui-pose-1",
    name: "Портрет тест",
    source: "custom",
    category: "saved",
    framing: "full",
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,AAA",
    photoUrl: "data:image/jpeg;base64,AAA",
    aspect: 538 / 720,
    landmarks: lms,
    autoLandmarks: lms.map((p) => ({ ...p })),
    autoDetected: true,
    trackingMode: "skeleton",
    createdAt: 1700000000000,
    ...o
  });
}

function makeCanvasCtxSpy() {
  /** @type {number[][]} */
  const dashes = [];
  const fns =
    "clearRect fillRect save restore translate rotate scale clip drawImage beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill fillText";
  return Object.assign(Object.fromEntries(fns.split(" ").map((k) => [k, vi.fn()])), {
    dashes,
    setLineDash: vi.fn((d) => dashes.push([...d])),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1
  });
}

const makeMistSpy = () => {
  let seq = 0;
  return {
    start: vi.fn(() => ++seq),
    complete: vi.fn(),
    hideImmediate: vi.fn(),
    isActive: vi.fn(() => false)
  };
};

/** @param {Element} root @param {string} sel */
const qEl = (root, sel) => /** @type {HTMLElement} */ (root.querySelector(sel));
/** @param {Element} root @param {string} sel */
const qBtn = (root, sel) => /** @type {HTMLButtonElement} */ (root.querySelector(sel));
/** @param {HTMLElement} el @param {string} prop */
const getCssVar = (el, prop) => {
  const calls = /** @type {any} */ (el.style).setProperty?.mock?.calls;
  if (!calls) return el.style.getPropertyValue(prop);
  const hit = calls.filter((/** @type {any} */ c) => c[0] === prop).at(-1);
  return hit ? String(hit[1]) : "";
};

describe("calibrationFaceLoader [AI-40] — reuse, decode wait, Mist Loader & race cancel", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reuses draft.faceData, waits for decode, defers Mist Loader & cancels stale seq", async () => {
    vi.useFakeTimers();
    const [skipDetect, skipMist] = [vi.fn(), makeMistSpy()];
    const reuse = createCalibrationFaceLoader({
      detectFaceOnImage: skipDetect,
      mistLoader: /** @type {any} */ (skipMist),
      mistDeferMs: 0
    });
    reuse.ensureLoaded(makeDraftPose({ id: "preset-face", faceData: makeFaceData() }), null);
    expect([reuse.getStatus(), reuse.getFaceData()?.yawDeg]).toEqual(["ready", -12]);
    expect(skipDetect).not.toHaveBeenCalled();
    expect(skipMist.start).not.toHaveBeenCalled();

    /** @type {Array<(val: any) => void>} */
    const resolvers = [];
    const [detectSpy, disposeSpy, mist] = [
      vi.fn(() => new Promise((r) => resolvers.push(r))),
      vi.fn(),
      makeMistSpy()
    ];
    const loader = createCalibrationFaceLoader({
      detectFaceOnImage: detectSpy,
      disposeFaceImageLandmarker: disposeSpy,
      mistLoader: /** @type {any} */ (mist),
      mistDeferMs: 120
    });

    const d1 = makeDraftPose({ id: "d1", faceData: null });
    loader.ensureLoaded(d1, /** @type {any} */ ({ naturalWidth: 0, naturalHeight: 0 }));
    expect([loader.getStatus(), detectSpy.mock.calls.length]).toEqual(["loading", 0]);

    const decoded = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 500 });
    loader.ensureLoaded(d1, decoded);
    expect([detectSpy.mock.calls.length, mist.start.mock.calls.length]).toEqual([1, 0]);
    vi.advanceTimersByTime(120);
    expect(mist.start).toHaveBeenCalledWith({
      mode: "photo",
      text: "Ищу черты лица...",
      playAppearSound: false
    });

    const d2 = makeDraftPose({ id: "d2", photoUrl: "data:image/jpeg;base64,BBB", faceData: null });
    loader.ensureLoaded(d2, decoded);
    expect(mist.hideImmediate).toHaveBeenCalledWith(1);
    resolvers[0]({ found: true, faceData: makeFaceData({ yawDeg: 33 }) });
    await Promise.resolve();
    expect([loader.getStatus(), loader.getFaceData()]).toEqual(["loading", null]);

    vi.advanceTimersByTime(120);
    resolvers[1]({ found: false, faceData: null });
    await Promise.resolve();
    expect(loader.getStatus()).toBe("missing");
    expect(mist.hideImmediate).toHaveBeenCalledWith(2);

    const errLoader = createCalibrationFaceLoader({
      detectFaceOnImage: vi.fn().mockRejectedValue(new Error("boom")),
      disposeFaceImageLandmarker: disposeSpy,
      mistLoader: /** @type {any} */ (mist),
      mistDeferMs: 0
    });
    errLoader.ensureLoaded(makeDraftPose({ id: "d-err", faceData: null }), decoded);
    await vi.waitFor(() => expect(errLoader.getStatus()).toBe("error"));
    expect(mist.hideImmediate).toHaveBeenCalledWith(3);
    loader.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });
});

describe("calibrationScreen [AI-40] & [2.7] — 3 tabs, Овал|Оси, error recovery, Mirror/Reset & Pitch", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof makeCanvasCtxSpy>} */
  let stageCtx;
  /** @type {any[]} */
  let createdImages;
  /** @type {string[]} */
  const createdIds = [];

  beforeEach(() => {
    installPosesMinimalDom();
    stageCtx = makeCanvasCtxSpy();
    createdImages = [];
    const origCreate = document.createElement.bind(document);
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      if (tag === "canvas")
        [el.getContext, el.toDataURL] = [() => stageCtx, () => "data:image/jpeg;base64,MIRRORED"];
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420 });
      return el;
    };
    /** @type {any} */ (document).querySelector = () => root;
    /** @type {any} */ (window).getComputedStyle = () => ({
      getPropertyValue: (/** @type {string} */ p) =>
        p === "--coat-c1" ? "#c7d2fe" : p === "--coat-c2" ? "#f9a8d4" : ""
    });
    vi.stubGlobal("Image", function MockImage() {
      const img = { naturalWidth: 360, naturalHeight: 480, onload: null, onerror: null };
      createdImages.push(img);
      return img;
    });
    root = document.createElement("section");
    root.id = "screen-calibration";
    updateSettings({ overlayStyle: "skeleton" });
  });

  afterEach(() => {
    cancelCalibrationDraft();
    clearActivePose();
    while (createdIds.length > 0) deleteSavedCalibration(/** @type {string} */ (createdIds.pop()));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders 3 tabs, Zero-CLS 88px mutual controls, Овал|Оси haptics/audio, Mirror, Reset & Pitch", () => {
    const tabClickSpy = vi.spyOn(AudioFX, "tabClick").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const detectSpy = vi.fn();
    const screen = createCalibrationScreen(root, { detectFaceOnImage: detectSpy });

    openCalibrationDraft(
      makeDraftPose({
        id: "closeup-portrait-test",
        trackingMode: "face",
        framing: "closeup",
        framingLabel: "Крупный план",
        faceGuideStyle: "oval",
        targetPitchDeg: null,
        faceData: makeFaceData()
      })
    );
    screen.render(getState());

    const tabs = Array.from(root.querySelectorAll(".calib-mode-btn")).map((b) => b.textContent);
    expect(tabs).toEqual(["Скелет", "Силуэт", "Портрет"]);
    expect([
      getCssVar(qEl(root, "#calib-mode-track"), "--seg-index"),
      qEl(root, "#calib-subtitle").textContent,
      qEl(root, ".calib-layer-dock").hidden,
      qEl(root, "#calib-sil-opacity-bar").hidden,
      qEl(root, "#calib-face-style-track").hidden,
      qEl(root, ".calib-dock").classList.contains("calib-dock--2"),
      qBtn(root, "#calib-btn-qr").getAttribute("aria-disabled"),
      qBtn(root, "#calib-btn-qr").classList.contains("is-soft-disabled"),
      qBtn(root, "#calib-btn-confirm").disabled,
      qEl(root, "#calib-framing-hint-text").textContent
    ]).toEqual([
      "2",
      "Портрет",
      true,
      true,
      false,
      true,
      "true",
      true,
      false,
      "Овал показывает границы лица, линию глаз и поворот головы в Камере"
    ]);
    expect(detectSpy).not.toHaveBeenCalled();
    expect(stageCtx.dashes.some((d) => d[0] === 7 && d[1] === 5)).toBe(true);

    tabClickSpy.mockClear();
    hapticSpy.mockClear();
    qBtn(root, "#calib-face-style-axes").click();
    expect([
      getCssVar(qEl(root, "#calib-face-style-track"), "--seg-index"),
      qBtn(root, "#calib-face-style-axes").classList.contains("is-active"),
      qEl(root, "#calib-framing-hint-text").textContent,
      qBtn(root, "#calib-btn-reset").disabled
    ]).toEqual([
      "1",
      true,
      "Оси показывают только линию глаз и поворот носа, чтобы не загораживать лицо",
      false
    ]);
    expect(tabClickSpy).toHaveBeenCalledWith(1.04);
    expect(hapticSpy).toHaveBeenCalled();

    qBtn(root, "#calib-btn-mirror").click();
    expect(getState().draftCalibration?.faceData).toMatchObject({ yawDeg: 12, rollDeg: 10 });
    expect(getState().draftCalibration?.faceData?.centerX).toBeCloseTo(0.56, 4);

    const pitchBtn = qBtn(root, "#calib-btn-pitch");
    const pitchLabel = qEl(root, "#calib-pitch-label");
    const seqLabels = [pitchLabel.textContent];
    for (let i = 0; i < 4; i += 1) {
      pitchBtn.click();
      seqLabels.push(pitchLabel.textContent);
    }
    expect(seqLabels).toEqual(["Ракурс", "−15°", "0°", "+15°", "Ракурс"]);

    pitchBtn.click();
    expect(pitchBtn.classList.contains("is-active")).toBe(true);
    qBtn(root, "#calib-btn-reset").click();
    expect([
      getState().draftCalibration?.faceData?.yawDeg,
      getCssVar(qEl(root, "#calib-face-style-track"), "--seg-index"),
      pitchLabel.textContent,
      qBtn(root, "#calib-btn-reset").disabled
    ]).toEqual([-12, "0", "Ракурс", true]);

    qBtn(root, "#calib-face-style-axes").click();
    pitchBtn.click();
    qBtn(root, "#calib-btn-confirm").click();
    const saved = getState().activeReference;
    expect(saved).toMatchObject({
      trackingMode: "face",
      framing: "closeup",
      framingLabel: "Крупный план",
      faceGuideStyle: "axes",
      targetPitchDeg: -15
    });
    expect(saved?.faceData?.yawDeg).toBe(-12);
    if (saved?.id) createdIds.push(saved.id);

    const bad = commitCalibrationDraft(
      makeDraftPose({ id: "bad-face", trackingMode: "face", faceData: null }),
      true
    );
    expect(bad.ok).toBe(false);
    screen.cleanup();
  });

  it("shows face error card with puzzled Pozy, recovers 1-tap to Skeleton, cleans up & enforces static contracts", async () => {
    /** @type {Array<ReturnType<typeof vi.fn>>} */
    const destroySpies = [];
    const origFactory = squircleMascotMod.createSquircleMascot;
    vi.spyOn(squircleMascotMod, "createSquircleMascot").mockImplementation((opts) => {
      const inst = origFactory(opts);
      const spy = vi.fn(() => inst.destroy());
      destroySpies.push(spy);
      return { ...inst, destroy: spy };
    });

    const [detectSpy, disposeSpy] = [
      vi.fn().mockResolvedValue({ found: false, faceData: null }),
      vi.fn()
    ];
    const screen = createCalibrationScreen(root, {
      detectFaceOnImage: detectSpy,
      disposeFaceImageLandmarker: disposeSpy
    });
    const draft = makeDraftPose({ id: "no-face-1", trackingMode: "skeleton", faceData: null });
    openCalibrationDraft(draft);
    screen.render(getState());

    const canvas = /** @type {any} */ (root.querySelector("#calib-canvas"));
    const releaseSpy = vi.fn();
    canvas.setPointerCapture = vi.fn();
    canvas.hasPointerCapture = vi.fn(() => true);
    canvas.releasePointerCapture = releaseSpy;
    canvas.dispatchEvent({
      type: "pointerdown",
      pointerId: 9,
      pointerType: "touch",
      button: 0,
      clientX: draft.landmarks[0].x * 320,
      clientY: draft.landmarks[0].y * 420
    });

    qBtn(root, "#calib-mode-face").click();
    expect(releaseSpy).toHaveBeenCalledWith(9);
    expect(qEl(root, "#calib-face-error-card").hidden).toBe(true);
    expect(qBtn(root, "#calib-btn-confirm").disabled).toBe(true);

    createdImages.at(-1)?.onload?.();
    await vi.waitFor(() => expect(qEl(root, "#calib-face-error-card").hidden).toBe(false));
    const errCard = qEl(root, "#calib-face-error-card");
    const errMascot = /** @type {HTMLElement | null} */ (errCard.querySelector(".pozy-squircle"));
    expect(errCard.querySelector(".pozy-squircle--chip")).not.toBeNull();
    expect([
      errMascot?.dataset.emotion,
      qEl(root, ".calib-face-error-text").textContent,
      qEl(root, "#calib-framing-hint-text").textContent,
      qBtn(root, "#calib-btn-confirm").disabled
    ]).toEqual([
      "puzzled",
      "Лицо не видно в кадре",
      "Лицо не видно на этом фото — выбери другой режим или другой кадр",
      true
    ]);
    qBtn(root, "#calib-btn-switch-skeleton").click();
    expect([
      getCssVar(qEl(root, "#calib-mode-track"), "--seg-index"),
      errCard.hidden,
      qEl(root, ".calib-layer-dock").hidden,
      qBtn(root, "#calib-btn-confirm").disabled
    ]).toEqual(["0", true, false, false]);

    expect(destroySpies).toHaveLength(3);
    screen.cleanup();
    expect(destroySpies.every((s) => s.mock.calls.length === 1)).toBe(true);
    expect(disposeSpy).toHaveBeenCalledTimes(1);

    const mainCss = fs.readFileSync(path.resolve("styles/calibration.css"), "utf8");
    const modeCss = fs.readFileSync(path.resolve("styles/calibrationMode.css"), "utf8");
    expect(modeCss).not.toMatch(/#34d399|52,\s*211,\s*153|top:\s*10px|top:\s*52px/i);
    expect(mainCss).toContain("top: 12px");
    const screenSrc = fs.readFileSync(path.resolve("src/ui/screens/calibrationScreen.js"), "utf8");
    expect(screenSrc).not.toMatch(/onToast\s*\(|toast\??\.show\(/);
    const hintArg = /** @type {any} */ ({
      trackingMode: "face",
      faceGuideStyle: "oval",
      faceStatus: "ready"
    });
    expect(resolveCalibrationStageHint(hintArg).text).toBe(
      "Овал показывает границы лица, линию глаз и поворот головы в Камере"
    );

    const uiFiles =
      "calibrationModeSync calibrationFaceLoader calibrationPortraitDom calibrationModeDom calibrationMentorView calibrationStageSync calibrationCanvasRenderer calibrationScreen calibrationScreenBindings calibrationToolBindings".split(
        " "
      );
    for (const name of uiFiles) {
      const src = fs.readFileSync(path.resolve("src/ui/screens", `${name}.js`), "utf8");
      expect(src, name).not.toMatch(/#34d399|52,\s*211,\s*153|фронт|тыл|·/i);
    }
  });
});
