import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTO_SHUTTER_HOLD_MS } from "../src/core/constants.js";
import {
  DEFAULT_PHOTOBOMBER_OPTIONS,
  PHOTOBOMBER_HINT_ID,
  createPhotobomberGate
} from "../src/core/photobomberGateLogic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  PHOTOBOMBER_HINT_DICTIONARY,
  resolveVoiceHintText
} from "../src/core/voiceHintsCatalog.js";
import * as audioVoiceService from "../src/services/audioVoiceService.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import { getState, setActiveReference, updateSettings } from "../src/state/store.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";

/**
 * Создаёт валидный скелет человека, сдвинутый по X и отмасштабированный для теста прохожего.
 * @param {number} shiftX
 * @param {number} [scale]
 * @param {number} [visibility]
 */
function makePerson(shiftX = 0, scale = 1, visibility = 0.9) {
  const base = createDefaultSkeleton();
  return base.map((pt) => ({
    x: 0.5 + shiftX + (pt.x - 0.5) * scale,
    y: 0.5 + (pt.y - 0.5) * scale,
    z: pt.z ?? 0,
    visibility
  }));
}

function makeOverlayCtx() {
  const noop = vi.fn();
  const ks = ["clearRect", "save", "restore", "beginPath", "moveTo", "lineTo", "arc", "stroke"];
  return Object.fromEntries([...ks, "fill", "setLineDash"].map((k) => [k, noop]));
}

/** @param {ReturnType<typeof createPhotobomberGate>} gate @param {Partial<import("../src/core/engineTypes.js").PhotobomberGateInput>} input */
const stepGate = (gate, input) =>
  gate.evaluate({
    candidates: [],
    primaryLandmarks: null,
    score: 90,
    threshold: 85,
    autoEnabled: true,
    isBlockedByState: false,
    dtMs: 33,
    ...input
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("photobomberGateLogic (AI-25 DOM-free core)", () => {
  it("is strictly DOM-free, <= 200 lines, and registered in PRECACHE_URLS & voice catalog", () => {
    const read = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
    const coreSrc = read("src/core/photobomberGateLogic.js");
    const testSrc = read("tests/photobomberGate.test.js");
    expect(coreSrc).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    expect(coreSrc).not.toMatch(/\.\.\/(ui|services|state)\//);
    expect(coreSrc.split(/\r?\n/).length).toBeLessThanOrEqual(200);
    expect(testSrc.split(/\r?\n/).length).toBeLessThanOrEqual(350);
    expect(PRECACHE_URLS).toContain("./src/core/photobomberGateLogic.js");
    expect(PHOTOBOMBER_HINT_DICTIONARY[PHOTOBOMBER_HINT_ID]).toBe("Подожди, сзади идут");
    expect(resolveVoiceHintText(PHOTOBOMBER_HINT_ID)).toBe("Подожди, сзади идут");
  });

  it("does not block when only the locked primary subject is present", () => {
    const gate = createPhotobomberGate();
    const primary = makePerson(0, 1);
    const res = gate.evaluate({
      candidates: [primary],
      primaryLandmarks: primary,
      score: 92,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 33
    });
    expect(res).toEqual({
      blocked: false,
      hasPhotobomber: false,
      yielded: false,
      hintId: null,
      hint: "",
      otherPeopleCount: 0
    });
  });

  it("pauses auto-shutter at score >= 85%, avoids 1-frame flicker, and unblocks when clear", () => {
    const gate = createPhotobomberGate();
    const primary = makePerson(-0.2, 0.9);
    const passerby = makePerson(0.25, 0.7);

    const r1 = gate.evaluate({
      candidates: [primary, passerby],
      primaryLandmarks: cloneLandmarks(primary),
      score: 90,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 33
    });
    expect(r1.blocked).toBe(true);
    expect(r1.hintId).toBe("photobomber_wait");
    expect(r1.hint).toBe("Подожди, сзади идут");
    expect(r1.otherPeopleCount).toBe(1);

    // Кратковременный пропуск 2-й позы на 1 кадр (< exitGraceMs = 200ms) не мигает подсказкой
    const rFlicker = gate.evaluate({
      candidates: [primary],
      primaryLandmarks: primary,
      score: 90,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 33
    });
    expect(rFlicker.blocked).toBe(true);
    expect(rFlicker.hintId).toBe("photobomber_wait");

    // После полного ухода прохожего (>= exitGraceMs) автозатвор разблокируется
    const rClear = gate.evaluate({
      candidates: [primary],
      primaryLandmarks: primary,
      score: 90,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: DEFAULT_PHOTOBOMBER_OPTIONS.exitGraceMs
    });
    expect(rClear.blocked).toBe(false);
    expect(rClear.hintId).toBeNull();
  });

  it("does not interfere when score < 85%, in manual mode, or during timer/recording", () => {
    const gate = createPhotobomberGate();
    const primary = makePerson(-0.2, 0.9);
    const passerby = makePerson(0.25, 0.7);
    const candidates = [primary, passerby];

    expect(stepGate(gate, { candidates, primaryLandmarks: primary, score: 84 }).blocked).toBe(
      false
    );
    expect(
      stepGate(gate, { candidates, primaryLandmarks: primary, score: 95, autoEnabled: false })
        .blocked
    ).toBe(false);
    expect(
      stepGate(gate, { candidates, primaryLandmarks: primary, score: 95, isBlockedByState: true })
        .blocked
    ).toBe(false);
  });

  it("yields after continuous timeout (>= 2800ms) so shooting never hangs in a crowd", () => {
    const gate = createPhotobomberGate();
    const primary = makePerson(-0.2, 0.9);
    const seatedGuest = makePerson(0.25, 0.65);

    for (let t = 0; t < 2700; t += 100) {
      const step = gate.evaluate({
        candidates: [primary, seatedGuest],
        primaryLandmarks: primary,
        score: 91,
        threshold: 85,
        autoEnabled: true,
        isBlockedByState: false,
        dtMs: 100
      });
      expect(step.blocked).toBe(true);
      expect(step.yielded).toBe(false);
    }

    const yieldedStep = gate.evaluate({
      candidates: [primary, seatedGuest],
      primaryLandmarks: primary,
      score: 91,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 150
    });
    expect(yieldedStep.blocked).toBe(false);
    expect(yieldedStep.yielded).toBe(true);
    expect(yieldedStep.hintId).toBeNull();

    // Повторный кадр с тем же фоном остаётся в yielded и не зависает снова
    const nextStep = gate.evaluate({
      candidates: [primary, seatedGuest],
      primaryLandmarks: primary,
      score: 91,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 100
    });
    expect(nextStep.blocked).toBe(false);
    expect(nextStep.yielded).toBe(true);
  });

  it("ignores weak low-visibility ghosts, tiny bboxes, and degenerate empty inputs", () => {
    const gate = createPhotobomberGate();
    const primary = makePerson(-0.2, 0.9);
    const lowVisGhost = makePerson(0.25, 0.7, 0.36);
    const tinyGhost = makePerson(0.3, 0.05, 0.95);
    const fewJoints = makePerson(0.25, 0.7, 0.9).map((pt, idx) =>
      idx < 4 ? pt : { ...pt, visibility: 0.1 }
    );

    const resNoise = gate.evaluate({
      candidates: [primary, lowVisGhost, tinyGhost, fewJoints],
      primaryLandmarks: primary,
      score: 94,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: 50
    });
    expect(resNoise.blocked).toBe(false);
    expect(resNoise.otherPeopleCount).toBe(0);

    const bad = gate.evaluate({
      candidates: [/** @type {any} */ (null), [], [{ x: NaN, y: Infinity, visibility: 1 }]],
      primaryLandmarks: null,
      score: 95,
      threshold: 85,
      autoEnabled: true,
      isBlockedByState: false,
      dtMs: NaN
    });
    expect(bad.blocked).toBe(false);
    expect(bad.hintId).toBeNull();
  });
});

describe("cameraFrameProcessor + AI-25 Photobomber Gate integration", () => {
  it("delays auto-shutter with photobomber_wait, then releases when clear or after yield timeout", () => {
    const primary = makePerson(-0.18, 0.9);
    const passerby = makePerson(0.24, 0.72);
    const refPose = cloneLandmarks(primary);

    setActiveReference({
      id: "ref-ai25",
      name: "Test Pose",
      source: "preset",
      category: "fullbody",
      framing: "full",
      imageDataUrl: "",
      aspect: 9 / 16,
      landmarks: refPose,
      autoLandmarks: cloneLandmarks(refPose),
      autoDetected: true,
      createdAt: 1
    });
    const savedProfile = getState().settings.engineProfile;
    updateSettings({
      captureMode: "auto",
      threshold: 85,
      voice: true,
      parktronic: false,
      engineProfile: "advanced"
    });

    let currentPoses = [primary, passerby];
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => currentPoses);
    vi.spyOn(mediapipeService, "getWorldLandmarksForPose").mockReturnValue(null);
    const speakSpy = vi.spyOn(audioVoiceService, "speakRussianHint").mockReturnValue({ ok: true });

    const ctx = makeOverlayCtx();
    const updateHud = vi.fn();
    const onAutoShutterTriggered = vi.fn();
    const video = { videoWidth: 720, videoHeight: 1280, readyState: 4, currentTime: 0 };
    const overlayCanvas = {
      width: 0,
      height: 0,
      clientWidth: 360,
      clientHeight: 640,
      getContext: () => ctx
    };
    const processor = createCameraFrameProcessor(
      /** @type {any} */ ({
        video,
        overlayCanvas,
        updateHud,
        notifyMissingRuVoice: vi.fn()
      }),
      {
        onAutoShutterTriggered,
        photobomberGateOptions: { exitGraceMs: 100, yieldTimeoutMs: 2600 }
      }
    );

    let now = 1000;
    for (let i = 0; i < 12; i += 1) {
      video.currentTime += 0.1;
      now += 100;
      processor.processFrame(100, now, true, false);
    }

    expect(onAutoShutterTriggered).not.toHaveBeenCalled();
    expect(updateHud).toHaveBeenLastCalledWith(
      expect.any(Number),
      "Подожди, сзади идут",
      AUTO_SHUTTER_HOLD_MS,
      "locked"
    );
    expect(getState().runtime.shutterCooldownMs).toBe(0);
    expect(speakSpy).toHaveBeenCalledWith(
      "Подожди, сзади идут",
      true,
      expect.any(Number),
      expect.any(Number),
      "photobomber_wait",
      false,
      "RU"
    );

    // Прохожий уходит -> автозатвор срабатывает
    currentPoses = [primary];
    video.currentTime += 0.1;
    now += 120;
    processor.processFrame(120, now, true, false);
    expect(onAutoShutterTriggered).toHaveBeenCalledTimes(1);

    // Повторная проверка: уступка по таймауту при статичном прохожем
    processor.clearDetectionState(true);
    getState().runtime.shutterCooldownMs = 0;
    getState().runtime.holdMs = 0;
    currentPoses = [primary, passerby];
    for (let i = 0; i < 30; i += 1) {
      video.currentTime += 0.1;
      now += 100;
      processor.processFrame(100, now, true, false);
    }
    expect(onAutoShutterTriggered).toHaveBeenCalledTimes(2);
    processor.resetForSession();
    updateSettings({ engineProfile: savedProfile });
  });
});
