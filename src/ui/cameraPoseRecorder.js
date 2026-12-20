import {
  cancelCountdown,
  createIdleCountdown,
  startCountdown,
  stepCountdown
} from "../core/cameraHudLogic.js";
import { transformShotLandmarksForCapture } from "../core/cameraMirrorLogic.js";
import { POSE_RECORD_SECONDS } from "../core/constants.js";
import { mirrorWorldLandmarks } from "../core/pose3dAnalyzer.js";
import { cloneLandmarks } from "../core/poseMath.js";
import { generateNextCustomPoseName } from "../core/poseNamingLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { captureVideoFrame } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import { getState, openCalibrationDraft, updateRuntime } from "../state/store.js";

/**
 * Контроллер 3-секундной записи эталонной позы с камеры.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   isStreamReady: () => boolean,
 *   isCameraMirrored: () => boolean,
 *   ensureConnect: () => void,
 *   getUserLandmarks: () => import("../core/types.js").JointPoint[] | null,
 *   getUserWorldLandmarks?: () => import("../core/types.js").JointPoint[] | null
 * }} deps
 */
export function createPoseRecorder(deps) {
  let countdownState = createIdleCountdown();
  let pendingRequest = false;

  /** @param {boolean} [fromGesture] */
  function startNow(fromGesture = false) {
    if (countdownState.status === "running") return;
    if (!deps.isStreamReady()) {
      pendingRequest = false;
      playErrorThud(fromGesture);
      Haptics.tick();
      deps.cameraView.showNotice("Подключи камеру перед записью позы.", "error");
      return;
    }

    pendingRequest = false;
    deps.cameraView.clearNotice();
    countdownState = startCountdown(POSE_RECORD_SECONDS);
    updateRuntime({
      isRecordingPose: true,
      countdownSec: countdownState.displaySec,
      holdMs: 0
    });
    AudioFX.countdownTick(fromGesture);
    Haptics.tick();
  }

  function finish() {
    updateRuntime({ isRecordingPose: false, countdownSec: 0 });
    if (!deps.isStreamReady()) {
      playErrorThud(false);
      Haptics.tick();
      deps.cameraView.showNotice("Камера не готова — запись позы отменена.", "error");
      return;
    }

    const userLms = deps.getUserLandmarks();
    if (!userLms) {
      playErrorThud(false);
      Haptics.tick();
      deps.cameraView.showNotice("Человек не найден в кадре — запись позы отменена.", "error");
      deps.cameraView.updateHud(0, "Встань в кадр полностью и повтори запись", 0);
      return;
    }

    const { video } = deps.cameraView;
    const mirrored = deps.isCameraMirrored();
    const dataUrl = captureVideoFrame(video, mirrored, "image/jpeg", 0.9);
    if (!dataUrl) return;

    AudioFX.shutter(false);
    Haptics.shutter();
    deps.cameraView.triggerFlash();
    const captured = transformShotLandmarksForCapture(userLms, mirrored);
    if (!captured) return;
    const rawWorld = deps.getUserWorldLandmarks?.() || null;
    const worldLandmarks = rawWorld
      ? mirrored
        ? mirrorWorldLandmarks(rawWorld)
        : cloneLandmarks(rawWorld)
      : null;
    openCalibrationDraft({
      id: `rec-${Date.now()}`,
      name: generateNextCustomPoseName(getState().savedCalibrations),
      source: "recorded",
      category: "saved",
      imageDataUrl: dataUrl,
      aspect: video.videoWidth / video.videoHeight,
      landmarks: captured,
      autoLandmarks: cloneLandmarks(captured),
      ...(worldLandmarks ? { worldLandmarks } : {}),
      autoDetected: true,
      createdAt: Date.now()
    });
  }

  return {
    request() {
      if (countdownState.status === "running") return;
      if (deps.isStreamReady()) {
        startNow(true);
        return;
      }
      pendingRequest = true;
      deps.ensureConnect();
    },

    cancel() {
      pendingRequest = false;
      if (countdownState.status === "running") {
        countdownState = cancelCountdown(countdownState);
        countdownState = createIdleCountdown();
        updateRuntime({ isRecordingPose: false, countdownSec: 0 });
      }
    },

    clearPending() {
      pendingRequest = false;
    },

    /** @param {number} dtMs */
    step(dtMs) {
      if (pendingRequest && deps.isStreamReady()) {
        startNow(false);
      }
      if (countdownState.status !== "running") return;

      const nextCd = stepCountdown(countdownState, dtMs);
      countdownState = nextCd.state;
      if (nextCd.tickChanged) {
        updateRuntime({ countdownSec: countdownState.displaySec });
        AudioFX.countdownTick(false);
        Haptics.tick();
      }
      if (nextCd.finished) {
        countdownState = createIdleCountdown();
        finish();
      }
    }
  };
}
