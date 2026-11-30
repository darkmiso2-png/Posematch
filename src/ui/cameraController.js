import { SHUTTER_COOLDOWN_MS } from "../core/constants.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import {
  listVideoDevices,
  startCameraStream,
  stopCameraStream
} from "../services/cameraService.js";
import { getState, resetCameraRuntime } from "../state/store.js";
import { createCameraFrameProcessor } from "./cameraFrameProcessor.js";
import { createPoseRecorder } from "./cameraPoseRecorder.js";
import { createCameraStreamActions } from "./cameraStreamActions.js";

/**
 * Контроллер видеопотока, жизненного цикла камеры и координации записи позы 3 сек.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   listDevices?: typeof listVideoDevices,
 *   startStream?: typeof startCameraStream,
 *   stopStream?: typeof stopCameraStream
 * }} [deps]
 */
export function createCameraController(cameraView, deps = {}) {
  const listDevices = deps.listDevices || listVideoDevices;
  const startStream = deps.startStream || startCameraStream;
  const stopStream = deps.stopStream || stopCameraStream;

  const frameProcessor = createCameraFrameProcessor(cameraView);
  let lastFrameTime = performance.now();
  let isActive = false;
  let rafId = 0;
  let sessionToken = 0;

  const streamActions = createCameraStreamActions({
    cameraView,
    listDevices,
    startStream,
    stopStream,
    isActive: () => isActive,
    getSessionToken: () => sessionToken,
    deactivate,
    clearDetectionState: frameProcessor.clearDetectionState,
    clearRecorderPending: () => recorder.clearPending()
  });

  function isVideoStreamReady() {
    const v = cameraView.video;
    const st = getState();
    return Boolean(
      isActive &&
      !streamActions.isSwitching() &&
      st.currentScreen === "camera" &&
      st.runtime.cameraReady &&
      !st.runtime.cameraError &&
      v.videoWidth > 0 &&
      v.videoHeight > 0
    );
  }

  const recorder = createPoseRecorder({
    cameraView,
    isStreamReady: isVideoStreamReady,
    isCameraMirrored: streamActions.getEffectiveMirrorCamera,
    ensureConnect: () => {
      if (
        !streamActions.hasPendingConnect() &&
        !streamActions.isSwitching() &&
        !getState().runtime.cameraError
      ) {
        streamActions.connectCamera();
      }
    },
    getUserLandmarks: frameProcessor.getUserLandmarks
  });

  /** @param {number} now */
  function tick(now) {
    if (!isActive) return;

    const dt = Math.min(100, Math.max(0, now - lastFrameTime));
    lastFrameTime = now;
    const st = getState();

    if (st.currentScreen === "camera" && !streamActions.isSwitching()) {
      recorder.step(dt);
      if (!isActive) return;
      frameProcessor.processFrame(
        dt,
        now,
        isVideoStreamReady(),
        streamActions.getEffectiveMirrorCamera()
      );
    }

    if (isActive) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function activate() {
    if (isActive) return;
    isActive = true;
    sessionToken += 1;
    streamActions.resetSession();
    frameProcessor.resetForSession();
    lastFrameTime = performance.now();
    cameraView.updateHud(0, "Встаньте в кадр", 0);
    streamActions.connectCamera();
    rafId = requestAnimationFrame(tick);
  }

  function deactivate() {
    if (!isActive) return;
    isActive = false;
    sessionToken += 1;
    streamActions.resetSession();
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    recorder.cancel();
    cancelSpeech();
    stopStream(cameraView.video);
    frameProcessor.resetForSession();
    frameProcessor.clearOverlay();
    cameraView.updateHud(0, "Камера на паузе", 0);
    resetCameraRuntime();
  }

  async function takeManualShot() {
    if (!isVideoStreamReady()) return;
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;
    const score = frameProcessor.getLastScore();
    const saved = await frameProcessor.takeShot(score, streamActions.getEffectiveMirrorCamera());
    if (saved) {
      cameraView.updateHud(score, "Снимок сохранён!", 0);
    }
  }

  return {
    activate,
    deactivate,
    connectCamera: streamActions.connectCamera,
    selectCamera: streamActions.selectCamera,
    switchCamera: streamActions.switchCamera,
    takeManualShot,
    recordPose3Sec: () => recorder.request(),
    cancelRecordPose: () => recorder.cancel(),
    resetSmoothing: frameProcessor.resetSmoothing
  };
}
