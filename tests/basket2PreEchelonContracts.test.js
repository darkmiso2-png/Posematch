import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import {
  playBurstTick,
  playHorizonWhisper,
  playMentorTip
} from "../src/services/audioFxBasket2.js";
import { scheduleHeartPluckCue, scheduleSeriesStepCue } from "../src/services/audioUiCues.js";
import {
  clearActivePose,
  clearPoseQueue,
  commitCalibrationDraft,
  deleteCustomPose,
  deleteSavedCalibration,
  getState,
  importSharedPose,
  navigateTo,
  openCalibrationDraft,
  renameCustomPose,
  setActiveReference,
  setCameraFaceGuideStyle,
  setPoseQueueIndex,
  startPoseQueue,
  togglePoseFavorite
} from "../src/state/store.js";
import { buildCommittedCalibration } from "../src/state/storeHelpers.js";
import { createUiIcon } from "../src/ui/uiIcons.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} id @param {string} name @param {Partial<import("../src/core/types.js").PoseReference>} [extra] */
function makePose(id, name, extra = {}) {
  const lms = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id,
    name,
    source: "custom",
    category: "saved",
    imageDataUrl: "",
    aspect: 0.75,
    framing: "full",
    trackingMode: "skeleton",
    landmarks: lms,
    autoLandmarks: lms,
    autoDetected: true,
    createdAt: 1000,
    ...extra
  });
}

describe("Basket 2 Pre-Echelon contracts", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    clearPoseQueue();
    navigateTo("hub");
    setCameraFaceGuideStyle(null);
  });

  afterEach(() => {
    clearPoseQueue();
    setCameraFaceGuideStyle(null);
  });

  it("resets cameraFaceGuideStyle on all 8 activeReference replacement sites and preserves on metadata-only ops", () => {
    const p1 = getState().presets[0];
    const p2 = getState().presets[1];
    setActiveReference(p1);
    setCameraFaceGuideStyle("axes");
    expect(getState().cameraFaceGuideStyle).toBe("axes");

    // 1. setActiveReference
    setActiveReference(p2);
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // 2. clearActivePose
    setCameraFaceGuideStyle("oval");
    clearActivePose();
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // 3. commitCalibrationDraft
    const custom1 = makePose("b2-c1", "Поза 1");
    openCalibrationDraft(custom1);
    setCameraFaceGuideStyle("oval");
    commitCalibrationDraft(custom1, true);
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // Metadata-only: renameCustomPose & togglePoseFavorite MUST preserve cameraFaceGuideStyle
    setCameraFaceGuideStyle("axes");
    renameCustomPose("b2-c1", "Поза 1R");
    togglePoseFavorite("b2-c1");
    expect(getState().cameraFaceGuideStyle).toBe("axes");

    // 4. importSharedPose
    const shared = makePose("b2-shared", "QR Поза", { source: "custom" });
    importSharedPose(shared);
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // 5. startPoseQueue & 6. setPoseQueueIndex
    setCameraFaceGuideStyle("oval");
    startPoseQueue([p1.id, p2.id]);
    expect(getState().cameraFaceGuideStyle).toBeNull();
    setCameraFaceGuideStyle("axes");
    setPoseQueueIndex(1);
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // 7. deleteCustomPose
    setActiveReference(shared);
    setCameraFaceGuideStyle("oval");
    deleteCustomPose(shared.id);
    expect(getState().cameraFaceGuideStyle).toBeNull();

    // 8. deleteSavedCalibration
    const custom2 = makePose("b2-c2", "Поза 2");
    commitCalibrationDraft(custom2, true);
    setCameraFaceGuideStyle("axes");
    deleteSavedCalibration(custom2.id);
    expect(getState().cameraFaceGuideStyle).toBeNull();
    deleteCustomPose("b2-c1");
  });

  it("blocks commitCalibrationDraft when noHumanDetected is true and strips it in buildCommittedCalibration", () => {
    const emptyDraft = makePose("b2-empty", "Без человека", { noHumanDetected: true });
    openCalibrationDraft(emptyDraft);
    const savedBefore = getState().savedCalibrations.length;
    commitCalibrationDraft(emptyDraft, true);
    expect(getState().savedCalibrations.length).toBe(savedBefore);
    expect(getState().currentScreen).toBe("calibration");

    const built = buildCommittedCalibration(emptyDraft, "Без человека", true);
    expect("noHumanDetected" in built).toBe(false);
    expect(built.id).toBe("b2-empty");
  });

  it("fixes uiIcons.undo path and exposes Basket 2 audio contract stubs", () => {
    const undoSvg = createUiIcon("undo");
    const paths = Array.from(undoSvg.children).map((el) => el.getAttribute("d") || "");
    expect(paths).toContain("M9 14L4 9l5-5");
    expect(paths).toContain("M20 20v-7a4 4 0 0 0-4-4H4");
    expect(typeof playBurstTick).toBe("function");
    expect(typeof playMentorTip).toBe("function");
    expect(typeof playHorizonWhisper).toBe("function");
    expect(typeof scheduleHeartPluckCue).toBe("function");
    expect(typeof scheduleSeriesStepCue).toBe("function");
    expect(typeof AudioFX.heartPluck).toBe("function");
    expect(typeof AudioFX.seriesStep).toBe("function");
    expect(() => playBurstTick(0, false)).not.toThrow();
    expect(() => playMentorTip(false)).not.toThrow();
    expect(() => playHorizonWhisper(false)).not.toThrow();
    expect(() => AudioFX.heartPluck(true, false)).not.toThrow();
    expect(() => AudioFX.seriesStep(2, true, false)).not.toThrow();
  });
});
