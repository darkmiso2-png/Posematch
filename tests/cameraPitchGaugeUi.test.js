/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_BLINK_BLUR_RESULT } from "../src/core/blinkBlurGateLogic.js";
import { INVALID_FACE_RESULT } from "../src/core/faceExpressionAnalyzer.js";
import { GAZE_HINT_COOLDOWN_MS, INVALID_GAZE_RESULT } from "../src/core/gazeLockAnalyzer.js";
import { PITCH_TAG_FADE_MS, createPitchGuidanceState } from "../src/core/pitchGuidanceLogic.js";
import { GAZE_HINT_DICTIONARY, PITCH_HINT_DICTIONARY } from "../src/core/voiceHintsCatalog.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { Haptics } from "../src/services/hapticsService.js";
import { resetOrientationPermissionState } from "../src/services/orientationService.js";
import { createCameraFrameGates } from "../src/ui/cameraFrameGates.js";
import { createCameraGuidesOverlay } from "../src/ui/screens/cameraGuidesOverlay.js";
import { createCameraTopControls } from "../src/ui/screens/cameraTopControls.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {any} [ctor] */
function installMockWindow(ctor = class {}) {
  /** @type {Map<string, Set<(e: any) => void>>} */
  const map = new Map();
  const win = {
    ...(ctor ? { DeviceOrientationEvent: ctor } : {}),
    screen: { orientation: { angle: 0 } },
    addEventListener: (/** @type {string} */ t, /** @type {(e: any) => void} */ fn) =>
      void (map.get(t) || map.set(t, new Set()).get(t))?.add(fn),
    removeEventListener: (/** @type {string} */ t, /** @type {(e: any) => void} */ fn) =>
      void map.get(t)?.delete(fn),
    dispatchEvent: (/** @type {any} */ ev) => (map.get(ev.type)?.forEach((fn) => fn(ev)), true),
    count: (/** @type {string} */ t) => map.get(t)?.size ?? 0
  };
  vi.stubGlobal("window", win);
  return win;
}

function makeFixture() {
  const viewportBox = document.createElement("div");
  viewportBox.className = "viewport-box";
  const r = { width: 390, height: 844, top: 0, left: 0, right: 390, bottom: 844 };
  viewportBox.getBoundingClientRect = () => /** @type {DOMRect} */ (r);
  const [bottomEl, dockEl] = [document.createElement("div"), document.createElement("div")];
  bottomEl.appendChild(dockEl);
  return { viewportBox, video: document.createElement("video"), bottomEl, dockEl };
}

/** @param {ReturnType<typeof createCameraGuidesOverlay>} g @param {Record<string, any>} [ov] */
const syncG = (g, ov = {}) =>
  g.sync({
    grid: false,
    horizonLevel: false,
    aspectRatio: "full",
    hasCameraError: false,
    isCameraScreen: true,
    targetPitchDeg: null,
    facingMode: "environment",
    ...ov
  });

/** @param {Record<string, any>} [ov] */
const makeDec = (ov = {}) =>
  /** @type {any} */ ({
    mode: "detected",
    trackingState: "locked",
    score: 92,
    hint: "Замри",
    hintId: "hold",
    holdMs: 200,
    cooldownMs: 0,
    shouldShoot: false,
    shouldSpeak: false,
    hasVoicePresence: true,
    ...ov
  });

describe("[2.7] cameraPitchGauge UI, cameraGuidesOverlay & guardrails", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    resetOrientationPermissionState();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetOrientationPermissionState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("enforces 0 #34D399 in JS, strict .is-locked CSS scoping, and 0 forbidden camera labels", () => {
    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    expect(read("src/ui/screens/cameraPitchGauge.js")).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    const css = read("styles/cameraPitchGauge.css");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toMatch(/\.cam-pitch-wrap\s*\{[^}]*z-index:\s*12;[^}]*pointer-events:\s*none;/s);
    expect(css).toMatch(
      /\.cam-pitch-gauge\s*\{[^}]*width:\s*32px;[^}]*height:\s*152px;[^}]*pointer-events:\s*none;/s
    );
    for (const block of css.split("}")) {
      if (!/#34d399|52,\s*211,\s*153/i.test(block)) continue;
      const sel = block.split("{")[0] || "";
      if (!/без\s+#34d399/i.test(sel)) expect(sel).toContain(".cam-pitch-wrap.is-locked");
    }
    const uiFiles = [
      "src/ui/screens/cameraPitchGauge.js",
      "src/ui/screens/cameraGuidesOverlay.js",
      "src/ui/screens/cameraTopControls.js",
      "src/ui/cameraFrameGates.js"
    ];
    for (const rel of uiFiles) expect(read(rel), rel).not.toMatch(/фронт|тыл/i);
  });

  it("shares one sensor listener, handles lock + 1500ms tag fade + single ping/haptic, and cleans up", () => {
    vi.useFakeTimers();
    const win = installMockWindow();
    const pingSpy = vi.spyOn(audioFxV13, "playPitchLockPing").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const fx = makeFixture();
    const guides = createCameraGuidesOverlay(fx);
    const q = (s) => /** @type {HTMLElement} */ (fx.viewportBox.querySelector(s));
    const [wrap, tag, dot] = [q("#cam-pitch-wrap"), q("#cam-pitch-tag"), q("#cam-pitch-dot")];
    const send = (beta) => win.dispatchEvent({ type: "deviceorientation", beta, gamma: 0 });

    syncG(guides, { targetPitchDeg: null });
    expect([wrap.hidden, win.count("deviceorientation")]).toEqual([true, 0]);
    syncG(guides, { horizonLevel: true, targetPitchDeg: -15 });
    expect([win.count("deviceorientation"), wrap.hidden, dot.hidden]).toEqual([1, false, true]);
    expect(wrap.classList.contains("is-ready")).toBe(false);

    send(90);
    expect([wrap.classList.contains("is-ready"), wrap.classList.contains("is-locked")]).toEqual([
      true,
      false
    ]);
    expect([tag.textContent, pingSpy.mock.calls.length]).toEqual(["Нижний ракурс", 0]);

    for (let i = 0; i < 15; i += 1) send(105);
    expect([wrap.classList.contains("is-locked"), tag.textContent]).toEqual([
      true,
      "Ракурс пойман"
    ]);
    expect([pingSpy.mock.calls.length, pingSpy.mock.calls[0][0]]).toEqual([1, false]);
    expect(tickSpy).toHaveBeenCalled();

    vi.advanceTimersByTime(PITCH_TAG_FADE_MS);
    expect(tag.classList.contains("is-faded")).toBe(true);
    syncG(guides, { targetPitchDeg: 15 });
    expect([wrap.classList.contains("is-locked"), tag.classList.contains("is-faded")]).toEqual([
      false,
      false
    ]);
    expect(tag.textContent).toBe("Верхний ракурс");
    guides.cleanup();
    expect([win.count("deviceorientation"), wrap.hidden]).toEqual([0, true]);
  });

  it("handles iOS permission strictly on #cam-pitch-grant click with hidePermissionPill & unmount guard", async () => {
    /** @type {(v: string) => void} */
    let resolvePerm = () => {};
    const reqPerm = vi.fn(() => new Promise((r) => (resolvePerm = r)));
    const win = installMockWindow({ requestPermission: reqPerm });
    const fx = makeFixture();
    const vpAddSpy = vi.spyOn(fx.viewportBox, "addEventListener");
    const guides = createCameraGuidesOverlay(fx);
    expect(vpAddSpy).not.toHaveBeenCalled();

    syncG(guides, { targetPitchDeg: -15 });
    expect([reqPerm.mock.calls.length, win.count("deviceorientation")]).toEqual([0, 0]);
    expect(guides.isPitchPermissionPillVisible()).toBe(true);

    const perm = /** @type {HTMLElement} */ (fx.bottomEl.querySelector(".cam-pitch-perm-wrap"));
    const btn = /** @type {HTMLButtonElement} */ (fx.bottomEl.querySelector("#cam-pitch-grant"));
    expect(perm.innerHTML).toContain("Нет доступа к датчику наклона");
    expect([btn.textContent, Boolean(fx.bottomEl.querySelector(".pozy-squircle--chip"))]).toEqual([
      "Разрешить",
      true
    ]);
    syncG(guides, { targetPitchDeg: -15, hidePermissionPill: true });
    const hiddenWhenSuppressed = perm.hidden;
    syncG(guides, { targetPitchDeg: -15, hidePermissionPill: false });
    expect([hiddenWhenSuppressed, perm.hidden]).toEqual([true, false]);

    btn.click();
    expect(reqPerm).toHaveBeenCalledTimes(1);
    guides.cleanup();
    resolvePerm("granted");
    await Promise.resolve();
    await Promise.resolve();
    expect(win.count("deviceorientation")).toBe(0);

    resetOrientationPermissionState();
    const reqGrant = vi.fn().mockResolvedValue("granted");
    const win2 = installMockWindow({ requestPermission: reqGrant });
    syncG(guides, { targetPitchDeg: -15 });
    expect(reqGrant).not.toHaveBeenCalled();
    btn.click();
    await vi.waitFor(() => expect(win2.count("deviceorientation")).toBe(1));
    expect(perm.hidden).toBe(true);
    guides.cleanup();
  });

  it("exposes getActiveFacingMode on cameraTopControls", () => {
    const [b, s] = [() => document.createElement("button"), () => document.createElement("span")];
    const header = { btnTimer: b(), timerLbl: s(), btnFlash: b(), flashLbl: s(), flashIc: s() };
    const vp = {
      video: document.createElement("video"),
      overlayCanvas: document.createElement("canvas"),
      viewportBox: document.createElement("div")
    };
    const ctrl = createCameraTopControls(
      /** @type {any} */ ({ header, bottom: { btnSwitchCam: b() }, viewport: vp })
    );
    const m0 = ctrl.getActiveFacingMode();
    ctrl.setCameraList(/** @type {any} */ ([{ deviceId: "r1", label: "R" }]), "r1", "environment");
    const m1 = ctrl.getActiveFacingMode();
    ctrl.setCameraSwitchState({ currentFacing: "user", isSwitching: false });
    expect([m0, m1, ctrl.getActiveFacingMode()]).toEqual(["", "environment", "user"]);
  });
});

describe("[AI-29] + [2.7] cameraFrameGates integration", () => {
  it("reuses preDetectedFace in basic+face, never blocks shutter, and enforces pitch/gaze priority", () => {
    const awayBs = [
      { categoryName: "eyeLookDownLeft", score: 0.82 },
      { categoryName: "eyeLookDownRight", score: 0.84 }
    ];
    const preFace = { blendshapes: awayBs, attempted: true, status: /** @type {const} */ ("gpu") };
    const faceDetectSpy = vi.fn(() => preFace);
    const qEvalSpy = vi.fn(() => IDLE_BLINK_BLUR_RESULT);
    const noop = vi.fn();
    const noLight = { valid: false, status: "ok", rawStatus: "ok", hintId: null, metrics: {} };
    const gates = createCameraFrameGates(
      /** @type {any} */ ({
        faceLandmarkerService: { detectForVideo: faceDetectSpy, dispose: noop },
        shutterQualityGateService: { evaluate: qEvalSpy, reset: noop, dispose: noop },
        lightSamplerService: { sample: () => ({ analysis: noLight }), reset: noop, dispose: noop }
      })
    );
    const video = /** @type {any} */ ({ videoWidth: 480, videoHeight: 640 });
    const ev = (ov) =>
      gates.evaluateGates(
        /** @type {any} */ ({
          decision: makeDec(),
          ref: { id: "p1", trackingMode: "face", landmarks: [] },
          video,
          preparedSource: video,
          candidates: [],
          userLandmarks: null,
          threshold: 85,
          captureMode: "auto",
          isRecordingPose: false,
          isTimerRunning: false,
          dtMs: 33,
          lastTimestamp: 1000,
          engineProfile: "basic",
          trackingMode: "face",
          preDetectedFace: preFace,
          ...ov
        })
      );

    expect(ev({ facingMode: "user", now: 1000 }).gazeResult).toBe(INVALID_GAZE_RESULT);
    ev({ facingMode: "environment", now: 1100 });
    ev({ facingMode: "environment", now: 1300 });
    const res = ev({ facingMode: "environment", now: 1500 });
    expect(res.gateBlocked).toBe(false);
    expect([res.gazeResult.status, res.gazeResult.shouldHint]).toEqual(["gaze_away", true]);
    expect("blocked" in res.gazeResult).toBe(false);
    expect([faceDetectSpy.mock.calls.length, qEvalSpy.mock.calls.length]).toEqual([0, 0]);
    expect(gates.getLastFaceBlendshapes(2100)?.blendshapes).toBe(awayBs);
    expect(gates.getLastFaceBlendshapes(2101)).toBeNull();

    const idleGate = { blocked: false, hintId: null, hint: "" };
    const resolveFor = (ov = {}) =>
      gates.resolveHintAndSpeech(
        /** @type {any} */ ({
          decision: makeDec(),
          gate: idleGate,
          qGate: IDLE_BLINK_BLUR_RESULT,
          faceResult: INVALID_FACE_RESULT,
          video,
          userLandmarks: null,
          now: 1500,
          cooldownMs: 0,
          isRecordingPose: false,
          isTimerRunning: false,
          engineProfile: "basic",
          ...ov
        })
      );

    const s1 = resolveFor({ gazeResult: res.gazeResult });
    expect(s1.shouldSpeakHint).toBe(false);
    expect(s1.gazeVoiceHint).toEqual({
      hintId: "gaze_look_lens",
      hint: GAZE_HINT_DICTIONARY.gaze_look_lens
    });
    gates.markGazeHintSpoken(1500);
    const cool = ev({ facingMode: "environment", now: 1500 + GAZE_HINT_COOLDOWN_MS - 100 });
    expect(cool.gazeResult.shouldHint).toBe(false);

    const pitchSnap = createPitchGuidanceState().update({
      targetPitchDeg: -15,
      facingMode: "environment",
      rawPitchDeg: 0,
      hasData: true
    });
    const inFrame = (hintId, hint) =>
      makeDec({ trackingState: "in_frame", hintId, hint, shouldSpeak: true });
    const p2 = resolveFor({
      decision: inFrame("left_arm_up", "Руку выше"),
      gazeResult: res.gazeResult,
      pitchSnapshot: pitchSnap,
      now: 9000
    });
    expect(p2.resolvedHint).toMatchObject({
      hintId: "pitch_lower_phone",
      hint: PITCH_HINT_DICTIONARY.pitch_lower_phone,
      isPitchHint: true
    });
    expect([p2.shouldSpeakHint, p2.gazeVoiceHint]).toEqual([true, null]);
    const p1 = resolveFor({ decision: inFrame("step_back", "Назад"), pitchSnapshot: pitchSnap });
    const pb = { blocked: true, hintId: "photobomber_wait", hint: "Подожди" };
    const pg = resolveFor({ gate: pb, pitchSnapshot: pitchSnap });
    expect([p1.resolvedHint.hintId, pg.resolvedHint.hintId]).toEqual([
      "step_back",
      "photobomber_wait"
    ]);

    const adv = {
      ref: { id: "p2", trackingMode: "skeleton", landmarks: [] },
      trackingMode: "skeleton",
      engineProfile: "advanced",
      preDetectedFace: null,
      facingMode: "environment"
    };
    gates.clearDetection(true);
    ev({ ...adv, now: 10000 });
    ev({ ...adv, now: 10050 });
    expect(faceDetectSpy).toHaveBeenCalledTimes(1);
    gates.dispose();
  });
});
