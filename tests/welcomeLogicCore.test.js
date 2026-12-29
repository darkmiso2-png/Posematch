/* global localStorage */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PACK_PHOTO_CALIBRATIONS } from "../src/core/packPhotoCalibrations.js";
import {
  WELCOME_AUDIO_POSE,
  WELCOME_CATALOG_COUNT_LABEL,
  WELCOME_COACH_HINT_COPY,
  WELCOME_FAN_COVERS,
  WELCOME_HELLO_QUOTES,
  WELCOME_SETUP_TIPS,
  WELCOME_STEP_COPY,
  WELCOME_TRAINER_POSE,
  WELCOME_XRAY_DATA
} from "../src/core/welcomeContentData.js";
import {
  COACH_HINT_KEYS,
  WELCOME_STEP_IDS,
  WELCOME_TOUR_STEP_IDS,
  applyWelcomeLimbDrag,
  computeWelcomeAudioGameView,
  computeWelcomeStep5FrameTransform,
  createWelcomeAudioGameState,
  formatWelcomeCatalogCount,
  getNextWelcomeStep,
  resolveWelcomeExitRoute,
  resolveWelcomeStepIndex,
  shouldShowCoachHint
} from "../src/core/welcomeLogic.js";
import {
  hasStartupDeepLink,
  isCoachHintSeen,
  markCoachHintSeen
} from "../src/services/welcomeStorageService.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

describe("WELCOME-V13-COMPACT — Core Logic, Content Data & Storage Service", () => {
  beforeEach(() => {
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("formats evergreen catalog count dynamically and validates calibrated poses", () => {
    expect(WELCOME_CATALOG_COUNT_LABEL).toMatch(/^115\+$/);
    expect(formatWelcomeCatalogCount(142)).toBe("142+");
    expect(formatWelcomeCatalogCount(10)).toBe("115+");
    expect(formatWelcomeCatalogCount(Number.NaN)).toBe("115+");

    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_TRAINER_POSE.photoUrl]).toBeTruthy();
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_AUDIO_POSE.photoUrl]).toBeTruthy();
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_XRAY_DATA.photoUrl]).toBeTruthy();
    expect(WELCOME_FAN_COVERS).toHaveLength(3);
    expect(WELCOME_HELLO_QUOTES).toHaveLength(3);
    expect(WELCOME_SETUP_TIPS).toHaveLength(4);
  });

  it("keeps copy free of middots, sparkles, forbidden camera labels, and #34D399", () => {
    const serialized = JSON.stringify({
      WELCOME_STEP_COPY,
      WELCOME_HELLO_QUOTES,
      WELCOME_SETUP_TIPS,
      WELCOME_XRAY_DATA,
      WELCOME_COACH_HINT_COPY
    });
    expect(serialized).not.toContain("\u00B7");
    expect(serialized).not.toContain("\u2726");
    expect(serialized).not.toMatch(/фронт|тыл/i);
    expect(serialized).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });

  it("handles 4-step firstRun/replay, 3-step tour routes, and 4 coach hint predicates safely", () => {
    expect(WELCOME_STEP_IDS).toHaveLength(4);
    expect(WELCOME_TOUR_STEP_IDS).toHaveLength(3);
    expect(resolveWelcomeStepIndex("v13-welcome-step1")).toBe(0);
    expect(resolveWelcomeStepIndex("v13-welcome-step4")).toBe(3);
    expect(resolveWelcomeStepIndex("v13-tour-tips", "tour")).toBe(0);
    expect(resolveWelcomeStepIndex("v13-tour-xray", "tour")).toBe(2);
    expect(resolveWelcomeStepIndex("v13-welcome-step1", "tour")).toBe(-1);
    expect(resolveWelcomeStepIndex("unknown")).toBe(-1);

    expect(getNextWelcomeStep("v13-tour-audio", -1, "tour")).toBe("v13-tour-tips");
    expect(getNextWelcomeStep("v13-tour-audio", 1, "tour")).toBe("v13-tour-xray");

    expect(resolveWelcomeExitRoute("ideas", "replay")).toEqual({
      targetScreen: "ideas",
      openSheet: null,
      activateCamera: false,
      persistSeen: false
    });
    expect(resolveWelcomeExitRoute("upload", "replay")).toEqual({
      targetScreen: "hub",
      openSheet: "uploadPhoto",
      activateCamera: false,
      persistSeen: false
    });
    expect(resolveWelcomeExitRoute("closeReplay", "tour")).toEqual({
      targetScreen: null,
      openSheet: null,
      activateCamera: false,
      persistSeen: false
    });
    expect(shouldShowCoachHint("posePills", null)).toBe(true);
    expect(shouldShowCoachHint("cameraSoloTips", null)).toBe(true);
    expect(shouldShowCoachHint("cameraSoloTips", "1")).toBe(false);
    expect(shouldShowCoachHint(/** @type {any} */ ("invalid"), null)).toBe(false);
  });

  it("supports Tour Audio aim preset (2/4) and computes Step 2 frame transform pivot & bounds cleanly", () => {
    const aim = createWelcomeAudioGameState({ aim: true });
    const aimView = computeWelcomeAudioGameView(aim);
    expect(aimView.doneCount).toBe(2);
    expect(aimView.activePart).toBe("legL");
    expect(aimView.allLocked).toBe(false);
    expect(aimView.tier).toBe("hint");

    const partial = applyWelcomeLimbDrag(aim, "legL", 30);
    expect(computeWelcomeAudioGameView(partial).doneCount).toBe(2);

    const lockedState = createWelcomeAudioGameState({ locked: true });
    expect(computeWelcomeAudioGameView(lockedState).allLocked).toBe(true);

    const lockedTf = computeWelcomeStep5FrameTransform({
      score: 90,
      stageW: 390,
      stageH: 844,
      imgW: 600,
      imgH: 800,
      anchorY: 0.18
    });
    expect(lockedTf.tier).toBe("lock");
    expect(lockedTf.rollDeg).toBe(0);
    expect(lockedTf.pitchDotTop).toBe(50);
    expect(lockedTf.camScale).toBe(1);
    expect(lockedTf.pivX).toBe(195);
    expect(lockedTf.pivY).toBe(354.5);
  });

  it("persists all 4 Layer 2 hint flags and parses ?pose= query deep-links", () => {
    for (const id of /** @type {const} */ ([
      "posePills",
      "surpriseSwipe",
      "galleryXray",
      "cameraSoloTips"
    ])) {
      expect(isCoachHintSeen(id)).toBe(false);
      expect(markCoachHintSeen(id)).toBe(true);
      expect(isCoachHintSeen(id)).toBe(true);
    }
    expect(localStorage.getItem(COACH_HINT_KEYS.cameraSoloTips)).toBe("1");
    expect(
      hasStartupDeepLink({
        href: "https://pozy.app/?pose=v1.AAECAw",
        search: "?pose=v1.AAECAw",
        hash: ""
      })
    ).toBe(true);
    expect(hasStartupDeepLink(null)).toBe(false);
  });
});
