import { POSE_HINT_DICTIONARY } from "../core/poseHints.js";
import { setSpeechPaused } from "../services/audioVoiceService.js";
import {
  listVideoDevices,
  startCameraStream,
  stopCameraStream
} from "../services/cameraService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { getState, resetCameraRuntime } from "../state/store.js";
import { createCameraCaptureCoordinator } from "./cameraCaptureCoordinator.js";
import {
  createCameraFrameProcessor,
  isCameraPanelOpen,
  watchCameraPanels
} from "./cameraFrameProcessor.js";
import { createPoseRecorder } from "./cameraPoseRecorder.js";
import { createCameraStreamActions } from "./cameraStreamActions.js";

/**
 * Контроллер видеопотока, жизненного цикла камеры, серии burst (3 кадра) и записи позы 3 сек.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   listDevices?: typeof listVideoDevices,
 *   startStream?: typeof startCameraStream,
 *   stopStream?: typeof stopCameraStream,
 *   onShotSaved?: (info: { mode: import("../core/types.js").CaptureMode, score: number, burstCount?: number }) => void,
 *   onCancelToasts?: () => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", durationMs?: number }) => void,
 *   mistLoader?: import("../core/types.js").MistLoaderController | null
 * }} [deps]
 */
export function createCameraController(cameraView, deps = {}) {
  const {
    listDevices = listVideoDevices,
    startStream = startCameraStream,
    stopStream = stopCameraStream
  } = deps;
  let [lastFrameTime, isActive, rafId, sessionToken] = [performance.now(), false, 0, 0];
  let lastEngineProfile = getState().settings.engineProfile;
  let lastDefaultCamera = getState().settings.defaultCamera;
  /** @type {(() => void) | null} */
  let cleanupPanelWatch = null;
  const lightSampler = createFrameLightSamplerService();

  const isCameraViewActive = () => isActive && getState().currentScreen === "camera";

  const syncSpeechPanelState = () =>
    setSpeechPaused(!isCameraViewActive() || isCameraPanelOpen(cameraView));

  const frameProcessor = createCameraFrameProcessor(cameraView, {
    onAutoShutterTriggered: (score, mirrorCamera) =>
      void capture.triggerCapture(score, mirrorCamera, false),
    isTimerRunning: () => capture.isTimerRunning(),
    getFacingMode: () => streamActions.getActiveFacingMode(),
    lightSamplerService: lightSampler
  });

  const streamActions = createCameraStreamActions({
    cameraView,
    listDevices,
    startStream,
    stopStream,
    isActive: () => isActive,
    getSessionToken: () => sessionToken,
    deactivate,
    clearDetectionState: frameProcessor.clearDetectionState,
    clearRecorderPending: () => recorder.clearPending(),
    onCancelBurst: () => capture.cancelBurst(),
    onCancelTimer: () => capture.cancelTimer(),
    onStreamReady: (info) => capture.syncFlashForFacing(info.facingMode),
    onToast: deps.onToast,
    mistLoader: deps.mistLoader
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

  const capture = createCameraCaptureCoordinator({
    cameraView,
    lightSampler,
    isCameraViewActive,
    isVideoStreamReady,
    getActiveFacingMode: () => streamActions.getActiveFacingMode(),
    getEffectiveMirrorCamera: () => streamActions.getEffectiveMirrorCamera(),
    getLastScore: frameProcessor.getLastScore,
    getUserLandmarks: frameProcessor.getUserLandmarks,
    getLastFaceBlendshapes: (now) => frameProcessor.getLastFaceBlendshapes(now),
    takeShot: frameProcessor.takeShot,
    onSeriesPoseStep,
    onShotSaved: deps.onShotSaved,
    onCancelToasts: deps.onCancelToasts
  });

  const recorder = createPoseRecorder({
    cameraView,
    isStreamReady: isVideoStreamReady,
    isCameraMirrored: streamActions.getEffectiveMirrorCamera,
    ensureConnect: () =>
      !streamActions.hasPendingConnect() &&
      !streamActions.isSwitching() &&
      !getState().runtime.cameraError &&
      streamActions.connectCamera(),
    getUserLandmarks: frameProcessor.getUserLandmarks,
    getUserWorldLandmarks: frameProcessor.getUserWorldLandmarks
  });

  /** @param {number} now */
  function tick(now) {
    if (!isActive) return;
    const dt = Math.min(100, Math.max(0, now - lastFrameTime));
    lastFrameTime = now;
    syncSpeechPanelState();
    if (getState().currentScreen === "camera" && !streamActions.isSwitching()) {
      recorder.step(dt);
      if (!isActive) return;
      frameProcessor.processFrame(
        dt,
        now,
        isVideoStreamReady(),
        streamActions.getEffectiveMirrorCamera()
      );
    }
    if (isActive) rafId = requestAnimationFrame(tick);
  }

  function activate() {
    if (isActive) return;
    isActive = true;
    sessionToken += 1;
    capture.cancelBurst();
    streamActions.resetSession();
    frameProcessor.resetForSession();
    const st = getState();
    lastEngineProfile = st.settings.engineProfile;
    lastDefaultCamera = st.settings.defaultCamera;
    void setVideoEngineProfile(lastEngineProfile);
    cleanupPanelWatch?.();
    cleanupPanelWatch = watchCameraPanels(cameraView, syncSpeechPanelState);
    syncSpeechPanelState();
    lastFrameTime = performance.now();
    cameraView.updateHud(0, st.activeReference ? POSE_HINT_DICTIONARY.enter_frame.text : "", 0);
    streamActions.connectCamera();
    rafId = requestAnimationFrame(tick);
  }

  function deactivate() {
    if (!isActive) return;
    isActive = false;
    sessionToken += 1;
    cleanupPanelWatch?.();
    cleanupPanelWatch = null;
    capture.deactivate();
    streamActions.resetSession();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    recorder.cancel();
    setSpeechPaused(true);
    stopStream(cameraView.video);
    frameProcessor.resetForSession();
    frameProcessor.clearOverlay();
    if (!(
      getState().currentScreen === "calibration" &&
      deps.mistLoader?.isActive?.() &&
      deps.mistLoader?.getState?.()?.mode === "photo"
    )) {
      deps.mistLoader?.hideImmediate?.();
    }
    deps.onCancelToasts?.();
    cameraView.updateHud(0, "Камера на паузе", 0);
    resetCameraRuntime();
  }

  function onSeriesPoseStep() {
    capture.onSeriesPoseStep();
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = 0;
    frameProcessor.resetSmoothing();
    frameProcessor.clearDetectionState(false);
    const nextHint = st.activeReference ? POSE_HINT_DICTIONARY.enter_frame.text : "";
    cameraView.updateHud(0, nextHint, 0, st.activeReference ? "waiting" : "free");
  }

  /** @param {import("../core/types.js").AppSettings} settings */
  function syncSettings(settings) {
    capture.syncTimerSetting(settings.timer);
    if (settings.engineProfile !== lastEngineProfile) {
      lastEngineProfile = settings.engineProfile;
      void setVideoEngineProfile(settings.engineProfile);
      frameProcessor.clearDetectionState(true);
    }
    if (settings.defaultCamera !== lastDefaultCamera) {
      lastDefaultCamera = settings.defaultCamera;
      void streamActions.syncDefaultCamera(settings.defaultCamera);
    }
    syncSpeechPanelState();
  }

  return {
    activate,
    deactivate,
    connectCamera: streamActions.connectCamera,
    selectCamera: streamActions.selectCamera,
    switchCamera: streamActions.switchCamera,
    takeManualShot: () => capture.takeManualShot(),
    setFlashMode: (/** @type {import("../core/types.js").FlashMode} */ nextMode) =>
      capture.setFlashMode(nextMode),
    syncSettings,
    onSeriesPoseStep,
    recordPose3Sec: () => recorder.request(),
    cancelRecordPose: () => recorder.cancel(),
    resetSmoothing: frameProcessor.resetSmoothing
  };
}
