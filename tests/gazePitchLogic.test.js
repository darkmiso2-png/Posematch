import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GAZE_ENTER_SAMPLES,
  GAZE_EXIT_SAMPLES,
  GAZE_HINT_COOLDOWN_MS,
  INVALID_GAZE_RESULT,
  createGazeLockAnalyzer
} from "../src/core/gazeLockAnalyzer.js";
import {
  PITCH_BREAKDOWN_THRESHOLD_DEG,
  PITCH_LOCK_ENTER_DEG,
  PITCH_LOCK_EXIT_DEG,
  PITCH_TAG_FADE_MS,
  TARGET_PITCH_PRESETS,
  createPitchGuidanceState,
  formatTargetPitchCameraBadge,
  formatTargetPitchShortLabel,
  mapPitchToTrackPct,
  nextTargetPitchPreset,
  resolveCameraSignedPitchDeg,
  sanitizeTargetPitchDeg
} from "../src/core/pitchGuidanceLogic.js";
import { GAZE_HINT_DICTIONARY, PITCH_HINT_DICTIONARY } from "../src/core/voiceHintsCatalog.js";
import {
  computeCameraPitchDeg,
  createOrientationService,
  getOrientationPermissionState,
  needsOrientationPermission,
  requestOrientationPermission,
  resetOrientationPermissionState
} from "../src/services/orientationService.js";

const GAZE_BS_KEYS = (
  "eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookUpLeft eyeLookUpRight " +
  "eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight"
).split(" ");

/** @param {Record<string, number>} [ov] */
const makeGazeBs = (ov = {}) =>
  GAZE_BS_KEYS.map((categoryName) => ({ categoryName, score: ov[categoryName] ?? 0.04 }));

/** @param {{ dx?: number, dy?: number, eyeW?: number, openness?: number }} [cfg] */
function makeIrisLandmarks(cfg = {}) {
  const { dx = 0, dy = 0, eyeW = 0.08, openness = 0.35 } = cfg;
  const eyeH = eyeW * openness;
  const lms = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const setEye = (cx, cy, ir, c1, c2, up, lo) => {
    lms[c1] = { x: cx - eyeW * 0.5, y: cy, z: 0 };
    lms[c2] = { x: cx + eyeW * 0.5, y: cy, z: 0 };
    lms[up] = { x: cx, y: cy - eyeH * 0.5, z: 0 };
    lms[lo] = { x: cx, y: cy + eyeH * 0.5, z: 0 };
    lms[ir] = { x: cx + dx * eyeW * 0.5, y: cy + dy * eyeH * 0.5, z: 0 };
  };
  setEye(0.38, 0.42, 468, 33, 133, 159, 145);
  setEye(0.62, 0.42, 473, 362, 263, 386, 374);
  return lms;
}

afterEach(() => {
  resetOrientationPermissionState();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("[AI-29] gazeLockAnalyzer (DOM-free rear-lens gaze lock)", () => {
  it("stays strictly DOM-free, obeys budgets, and never exposes a blocked field", () => {
    for (const rel of ["src/core/gazeLockAnalyzer.js", "src/core/pitchGuidanceLogic.js"]) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage|globalThis)\b/);
      expect(src).not.toMatch(/\.\.\/(ui|services|state)\//);
      expect(src.split(/\r?\n/).length).toBeLessThanOrEqual(240);
    }
    expect([GAZE_HINT_COOLDOWN_MS, GAZE_ENTER_SAMPLES, GAZE_EXIT_SAMPLES]).toEqual([6500, 3, 2]);
    expect("blocked" in INVALID_GAZE_RESULT).toBe(false);
  });

  it("is active strictly on environment camera and resets hysteresis on user/empty", () => {
    const az = createGazeLockAnalyzer();
    const away = makeGazeBs({ eyeLookDownLeft: 0.72, eyeLookDownRight: 0.74 });
    const run = (facingMode, now) => az.analyze({ facingMode, blendshapes: away, now });

    expect(run("user", 1000)).toBe(INVALID_GAZE_RESULT);
    expect(run("", 1100)).toBe(INVALID_GAZE_RESULT);
    expect([run("environment", 1200).status, run("environment", 1400).status]).toEqual([
      "ok",
      "ok"
    ]);
    expect(run("user", 1600)).toBe(INVALID_GAZE_RESULT);
    expect([run("environment", 1800).status, run("environment", 2000).status]).toEqual([
      "ok",
      "ok"
    ]);
    const third = run("environment", 2200);
    expect(third).toMatchObject({
      status: "gaze_away",
      rawStatus: "gaze_away",
      hintId: "gaze_look_lens",
      hint: GAZE_HINT_DICTIONARY.gaze_look_lens,
      valid: true,
      shouldHint: true
    });
    expect("blocked" in third).toBe(false);
  });

  it("supports Record blendshapes, iris 468/473 guards, blink/profile rejection, 3/2 hysteresis, and 6500ms cooldown", () => {
    const az = createGazeLockAnalyzer();
    const awayRec = { eyeLookOutLeft: 0.7, eyeLookInRight: 0.68, eyeBlinkLeft: 0.05 };
    const okRec = { eyeLookDownLeft: 0.05, eyeLookDownRight: 0.05, eyeLookOutLeft: 0.04 };

    const blink = az.analyze({
      facingMode: "environment",
      blendshapes: { ...awayRec, eyeBlinkLeft: 0.58 },
      now: 1000
    });
    expect([blink.valid, blink.shouldHint, blink.metrics.rejectedReason]).toEqual([
      false,
      false,
      "blink"
    ]);
    const prof = az.analyze({
      facingMode: "environment",
      blendshapes: awayRec,
      headYawDeg: -28,
      now: 1100
    });
    expect([prof.valid, prof.metrics.rejectedReason]).toEqual([false, "profile"]);

    az.analyze({ facingMode: "environment", blendshapes: awayRec, now: 2000 });
    az.analyze({ facingMode: "environment", blendshapes: awayRec, now: 2200 });
    const entered = az.analyze({ facingMode: "environment", blendshapes: awayRec, now: 2400 });
    expect([entered.status, entered.shouldHint]).toEqual(["gaze_away", true]);

    az.markSpoken(2400);
    expect([
      az.getLastResult(5000).shouldHint,
      az.getLastResult(8899).shouldHint,
      az.getLastResult(8900).shouldHint
    ]).toEqual([false, false, true]);
    expect([
      az.analyze({ facingMode: "environment", blendshapes: okRec, now: 2600 }).status,
      az.analyze({ facingMode: "environment", blendshapes: okRec, now: 2800 }).status
    ]).toEqual(["gaze_away", "ok"]);

    const irisAz = createGazeLockAnalyzer({ enterSamples: 1 });
    const checkIris = (faceLandmarks, now) =>
      irisAz.analyze({ facingMode: "environment", faceLandmarks, now });
    expect(checkIris(makeIrisLandmarks().slice(0, 468), 100).valid).toBe(false);
    expect(checkIris(makeIrisLandmarks({ eyeW: 0.01, dx: 0.6 }), 200).valid).toBe(false);
    expect(checkIris(makeIrisLandmarks({ openness: 0.1, dx: 0.6 }), 300).valid).toBe(false);
    const center = checkIris(makeIrisLandmarks({ dx: 0.04, dy: 0.05 }), 400);
    expect([center.valid, center.status, center.metrics.usedIris]).toEqual([true, "ok", true]);
    expect(checkIris(makeIrisLandmarks({ dx: 0.45, dy: 0.05 }), 600)).toMatchObject({
      valid: true,
      status: "gaze_away",
      hintId: "gaze_look_lens"
    });
    const dual = irisAz.analyze({
      facingMode: "environment",
      blendshapes: { eyeLookDownLeft: 0.4, eyeLookDownRight: 0.4 },
      faceLandmarks: makeIrisLandmarks({ dx: 0.02, dy: 0.02 }),
      now: 800
    });
    expect([dual.rawStatus, dual.metrics.usedBlendshapes, dual.metrics.usedIris]).toEqual([
      "ok",
      true,
      true
    ]);
    irisAz.reset();
    expect(irisAz.getLastResult(900)).toBe(INVALID_GAZE_RESULT);
  });
});

describe("[2.7] pitchGuidanceLogic & orientationService pitch/permission contract", () => {
  it("cycles presets, sanitizes pitch, formats RU labels with 0 middle dots, and maps track pct", () => {
    expect(TARGET_PITCH_PRESETS).toEqual([null, -15, 0, 15]);
    expect([
      PITCH_LOCK_ENTER_DEG,
      PITCH_LOCK_EXIT_DEG,
      PITCH_BREAKDOWN_THRESHOLD_DEG,
      PITCH_TAG_FADE_MS
    ]).toEqual([3, 4.2, 5, 1500]);
    expect([null, -15, 0, 15, -5].map(nextTargetPitchPreset)).toEqual([-15, 0, 15, null, 0]);
    expect([
      sanitizeTargetPitchDeg(-15.4),
      sanitizeTargetPitchDeg(90),
      sanitizeTargetPitchDeg(NaN)
    ]).toEqual([-15, 45, null]);

    const shortLabels = [null, -15, 0, 15].map(formatTargetPitchShortLabel);
    const badges = [null, -15, 0, 15].map(formatTargetPitchCameraBadge);
    expect(shortLabels).toEqual(["Любой", "Нижний −15°", "Уровень глаз 0°", "Верхний +15°"]);
    expect(badges).toEqual(["", "Нижний ракурс", "Уровень глаз", "Верхний ракурс"]);
    for (const txt of [...shortLabels, ...badges]) expect(txt).not.toContain("·");

    expect([mapPitchToTrackPct(0), mapPitchToTrackPct(15), mapPitchToTrackPct(-15)]).toEqual([
      50, 31, 69
    ]);
    expect([mapPitchToTrackPct(80), mapPitchToTrackPct(-80)]).toEqual([12, 88]);
  });

  it("computes rotation-invariant pitchDeg, flips sign on front camera, and applies ±3°/±4.2° hysteresis", () => {
    expect(computeCameraPitchDeg(90, 0)).toBeCloseTo(0, 2);
    expect(computeCameraPitchDeg(105, 0)).toBeCloseTo(-15, 2);
    expect(computeCameraPitchDeg(75, 0)).toBeCloseTo(15, 2);
    expect(computeCameraPitchDeg(0, -90)).toBeCloseTo(0, 2);
    expect(computeCameraPitchDeg(0, -105)).toBeCloseTo(-15, 2);
    expect(computeCameraPitchDeg(0, -75)).toBeCloseTo(15, 2);
    expect(computeCameraPitchDeg(NaN, 10)).toBe(0);
    expect([
      resolveCameraSignedPitchDeg(-15, "environment"),
      resolveCameraSignedPitchDeg(-15, "user")
    ]).toEqual([-15, 15]);

    const state = createPitchGuidanceState();
    expect(state.getSnapshot().active).toBe(false);
    state.update({ targetPitchDeg: -15, facingMode: "environment" });
    expect(state.getSnapshot()).toMatchObject({
      active: true,
      hasData: false,
      label: "Нижний ракурс",
      direction: "idle",
      hintId: null
    });
    expect(state.update({ rawPitchDeg: 0, hasData: true })).toMatchObject({
      deltaDeg: 15,
      isLocked: false,
      direction: "lower",
      hintId: "pitch_lower_phone",
      hint: PITCH_HINT_DICTIONARY.pitch_lower_phone
    });
    expect(state.update({ rawPitchDeg: -25, hasData: true })).toMatchObject({
      deltaDeg: -10,
      isLocked: false,
      direction: "raise",
      hintId: "pitch_raise_phone",
      hint: PITCH_HINT_DICTIONARY.pitch_raise_phone
    });
    expect(state.update({ rawPitchDeg: -12, hasData: true })).toMatchObject({
      isLocked: true,
      direction: "locked",
      label: "Ракурс пойман",
      hintId: null
    });
    expect(state.update({ rawPitchDeg: -11, hasData: true }).isLocked).toBe(true);
    expect(state.update({ rawPitchDeg: -10.7, hasData: true }).isLocked).toBe(false);
    expect(state.update({ facingMode: "user", rawPitchDeg: 15, hasData: true })).toMatchObject({
      currentPitchDeg: -15,
      deltaDeg: 0,
      isLocked: true
    });
    expect(state.reset().hasData).toBe(false);
  });

  it("streams linear EMA pitchDeg and tracks iOS orientation permission state cleanly", async () => {
    /** @type {Set<(e: any) => void>} */
    const listeners = new Set();
    vi.stubGlobal("window", {
      DeviceOrientationEvent: class {},
      screen: { orientation: { angle: 0 } },
      addEventListener: (_t, fn) => listeners.add(fn),
      removeEventListener: (_t, fn) => listeners.delete(fn)
    });
    expect([getOrientationPermissionState(), needsOrientationPermission()]).toEqual([
      "granted",
      false
    ]);

    const out =
      /** @type {import("../src/services/orientationService.js").OrientationReading[]} */ ([]);
    const svc = createOrientationService({ emaAlpha: 0.5, onChange: (r) => out.push(r) });
    svc.start();
    listeners.forEach((fn) => fn({ beta: 90, gamma: 0 }));
    listeners.forEach((fn) => fn({ beta: 110, gamma: 0 }));
    expect(out[0].pitchDeg).toBeCloseTo(0, 2);
    expect(out[1].pitchDeg).toBeCloseTo(-10, 1);
    svc.stop();

    const reqPerm = vi.fn().mockResolvedValueOnce("denied").mockResolvedValueOnce("granted");
    vi.stubGlobal("window", { DeviceOrientationEvent: { requestPermission: reqPerm } });
    expect([getOrientationPermissionState(), needsOrientationPermission()]).toEqual([
      "prompt",
      true
    ]);
    expect(await requestOrientationPermission()).toBe(false);
    expect([getOrientationPermissionState(), needsOrientationPermission()]).toEqual([
      "denied",
      true
    ]);
    expect(await requestOrientationPermission()).toBe(true);
    expect([getOrientationPermissionState(), needsOrientationPermission()]).toEqual([
      "granted",
      false
    ]);
  });
});
