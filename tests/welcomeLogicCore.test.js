/* global localStorage */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_CONDITIONS } from "../src/core/ideasConditions.js";
import { PACK_PHOTO_CALIBRATIONS } from "../src/core/packPhotoCalibrations.js";
import {
  WELCOME_AUDIO_POSE,
  WELCOME_CATALOG_COUNT_LABEL,
  WELCOME_COACH_HINT_COPY,
  WELCOME_FAN_COVERS,
  WELCOME_FINISH_FAN,
  WELCOME_IDEAS_POSE,
  WELCOME_SETUP_TIPS,
  WELCOME_STEP_COPY,
  WELCOME_TRAINER_POSE,
  WELCOME_XRAY_DATA
} from "../src/core/welcomeContentData.js";
import {
  WELCOME_STEP_IDS,
  applyWelcomeLimbDrag,
  computeWelcomeAudioGameView,
  computeWelcomeStep5FrameTransform,
  createWelcomeAudioGameState,
  formatWelcomeCatalogCount,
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

describe("WELCOME-V13 — Core Logic, Content Data & Storage Service", () => {
  beforeEach(() => {
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("formats evergreen catalog count dynamically and validates calibrated poses & conditions", () => {
    expect(WELCOME_CATALOG_COUNT_LABEL).toMatch(/^115\+$/);
    expect(formatWelcomeCatalogCount(142)).toBe("142+");
    expect(formatWelcomeCatalogCount(10)).toBe("115+");
    expect(formatWelcomeCatalogCount(Number.NaN)).toBe("115+");

    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_IDEAS_POSE.photoUrl]).toBeTruthy();
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_TRAINER_POSE.photoUrl]).toBeTruthy();
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_AUDIO_POSE.photoUrl]).toBeTruthy();
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_XRAY_DATA.photoUrl]).toBeTruthy();
    for (const id of WELCOME_IDEAS_POSE.conditionIds) {
      expect(IDEA_CONDITIONS[id]).toBeTruthy();
    }
    expect(WELCOME_FAN_COVERS).toHaveLength(6);
    expect(WELCOME_FINISH_FAN).toHaveLength(3);
    expect(WELCOME_SETUP_TIPS).toHaveLength(4);
  });

  it("keeps copy free of middots, forbidden camera labels, and #34D399", () => {
    const serialized = JSON.stringify({
      WELCOME_STEP_COPY,
      WELCOME_SETUP_TIPS,
      WELCOME_XRAY_DATA,
      WELCOME_COACH_HINT_COPY
    });
    expect(serialized).not.toContain("\u00B7");
    expect(serialized).not.toMatch(/фронт|тыл/i);
    expect(serialized).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });

  it("handles replay routes, step indices, and coach hint predicates safely", () => {
    expect(resolveWelcomeStepIndex("v13-welcome-step1")).toBe(0);
    expect(resolveWelcomeStepIndex("v13-welcome-step9")).toBe(8);
    expect(resolveWelcomeStepIndex("unknown")).toBe(-1);
    expect(WELCOME_STEP_IDS).toHaveLength(9);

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
    expect(shouldShowCoachHint("posePills", null)).toBe(true);
    expect(shouldShowCoachHint("posePills", "1")).toBe(false);
    expect(shouldShowCoachHint(/** @type {any} */ ("invalid"), null)).toBe(false);
  });

  it("supports Step 7 aim preset (2/4) and computes Step 5 frame transform pivot & bounds cleanly", () => {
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

  it("persists all 3 Layer 2 hint flags and parses ?pose= query deep-links", () => {
    for (const id of /** @type {const} */ (["posePills", "surpriseSwipe", "galleryXray"])) {
      expect(isCoachHintSeen(id)).toBe(false);
      expect(markCoachHintSeen(id)).toBe(true);
      expect(isCoachHintSeen(id)).toBe(true);
    }
    expect(localStorage.getItem("pozy_hint_gallery_xray_v1")).toBe("1");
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
