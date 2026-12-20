import { SHUTTER_COOLDOWN_MS } from "../core/constants.js";
import { POSE_HINT_DICTIONARY } from "../core/poseHints.js";
import { setSpeechPaused } from "../services/audioVoiceService.js";
import { syncFlashDiagnostics, turnOffTorchSafe } from "../services/cameraFlashService.js";
import {
  getActiveVideoTrack,
  listVideoDevices,
  startCameraStream,
  stopCameraStream
} from "../services/cameraService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { getState, resetCameraRuntime } from "../state/store.js";
import {
  createBurstFrameCapture,
  createCameraBurstPlaylistFlow
} from "./cameraBurstPlaylistFlow.js";
import { createCameraBurstRunner } from "./cameraBurstRunner.js";
import {
  createCameraFrameProcessor,
  isCameraPanelOpen,
  watchCameraPanels
} from "./cameraFrameProcessor.js";
import { createPoseRecorder } from "./cameraPoseRecorder.js";
import { createCameraStreamActions } from "./cameraStreamActions.js";
import { createCameraTimerRunner } from "./cameraTimerRunner.js";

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
  /** @type {import("../core/types.js").FlashMode} */
  let flashMode = "off";
  let lastEngineProfile = getState().settings.engineProfile;
  let lastDefaultCamera = getState().settings.defaultCamera;
  /** @type {(() => void) | null} */
  let cleanupPanelWatch = null;
  const lightSampler = createFrameLightSamplerService();

  const isCameraViewActive = () => isActive && getState().currentScreen === "camera";

  const syncSpeechPanelState = () =>
    setSpeechPaused(!isCameraViewActive() || isCameraPanelOpen(cameraView));

  function resetFlashHardware() {
    cameraView.setScreenFlash?.(false);
    void turnOffTorchSafe(getActiveVideoTrack(), true);
  }

  /** @type {ReturnType<typeof createCameraBurstRunner> | null} */
  let burstRunner = null;
  const burstPlaylistFlow = createCameraBurstPlaylistFlow({
    isCameraViewActive,
    setBurstStatus: (s) => cameraView.setBurstStatus?.(s),
    setBurstRingState: (mode, count) => cameraView.setBurstRingState?.(mode, count),
    setBurstThumbCount: (count) => cameraView.setBurstThumbCount?.(count),
    setPlaylistBanner: (b) => cameraView.setPlaylistBanner?.(b),
    onAutoAdvancePose: () => onSeriesPoseStep()
  });

  function cancelBurst() {
    const hadBurst = Boolean(burstRunner?.cancel());
    burstPlaylistFlow.clearBurstStatus(true);
    resetFlashHardware();
    if (hadBurst) deps.onCancelToasts?.();
  }

  /** @type {ReturnType<typeof createCameraTimerRunner> | null} */
  let timerRunner = null;

  const frameProcessor = createCameraFrameProcessor(cameraView, {
    onAutoShutterTriggered: (score, mirrorCamera) =>
      void triggerCapture(score, mirrorCamera, false),
    isTimerRunning: () => Boolean(timerRunner?.isRunning()),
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
    onCancelBurst: cancelBurst,
    onCancelTimer: () => {
      timerRunner?.cancel();
      resetFlashHardware();
    },
    onStreamReady: (info) =>
      syncFlashDiagnostics(getActiveVideoTrack(), info.facingMode, flashMode),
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

  /** @param {boolean} [skipFlash] */
  function buildFlashContext(skipFlash = false) {
    return {
      flashMode,
      facingMode: streamActions.getActiveFacingMode(),
      track: getActiveVideoTrack(),
      lightAnalysis: lightSampler.getLastAnalysis(),
      isStreamReady: isVideoStreamReady,
      skipFlash
    };
  }

  /** @param {number} score @param {boolean} mirrorCamera @param {boolean} fromGesture @returns {Promise<boolean>} */
  async function triggerCapture(score, mirrorCamera, fromGesture) {
    if (!isVideoStreamReady() || burstRunner?.isBursting()) return false;
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;

    if (st.settings.captureMode !== "burst") {
      const saved = await frameProcessor.takeShot(
        score,
        mirrorCamera,
        fromGesture,
        buildFlashContext(false)
      );
      if (saved) {
        if (st.activeReference) cameraView.updateHud(score, "Снимок сохранён!", 0);
        if (!cameraView.isDockOpen?.()) {
          deps.onShotSaved?.({ mode: st.settings.captureMode, score });
        }
        burstPlaylistFlow.handleSingleShotFinished();
      }
      return saved;
    }

    return Boolean(await burstRunner?.start(score, mirrorCamera, fromGesture));
  }

  burstRunner = createCameraBurstRunner({
    capture: createBurstFrameCapture({
      video: cameraView.video,
      getUserLandmarks: frameProcessor.getUserLandmarks,
      getLastFaceBlendshapes: (now) => frameProcessor.getLastFaceBlendshapes(now),
      takeShot: frameProcessor.takeShot,
      buildFlashContext
    }),
    isStreamReady: isVideoStreamReady,
    isCameraViewActive,
    getLastScore: frameProcessor.getLastScore,
    getMirror: streamActions.getEffectiveMirrorCamera,
    onProgress: (completed, total) => burstPlaylistFlow.onBurstProgress(completed, total),
    onScoringStart: (savedCount) => burstPlaylistFlow.onBurstScoringStart(savedCount),
    onCancel: () => burstPlaylistFlow.clearBurstStatus(true),
    onFinish: (savedCount, lastBurstScore, frames, cancelled = false) => {
      if (!cancelled) {
        const cur = getState();
        cur.runtime.holdMs = 0;
        cur.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;
        burstPlaylistFlow.handleBurstFinished(savedCount, frames);
        if (cur.activeReference) cameraView.updateHud(lastBurstScore, "Снимок сохранён!", 0);
      }
      if (!cameraView.isDockOpen?.()) {
        deps.onShotSaved?.({ mode: "burst", score: lastBurstScore, burstCount: savedCount });
      }
    }
  });

  timerRunner = createCameraTimerRunner({
    getTimerSeconds: () => getState().settings.timer,
    isVoiceEnabled: () => Boolean(getState().settings.voiceHints || getState().settings.voice),
    isReady: () => isVideoStreamReady() && !burstRunner?.isBursting(),
    onCountdownTick: (secondsLeft) => cameraView.setTimerCountdown?.(secondsLeft),
    onComplete: () =>
      triggerCapture(frameProcessor.getLastScore(), streamActions.getEffectiveMirrorCamera(), false)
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
    cancelBurst();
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
    timerRunner?.cancel();
    cancelBurst();
    burstPlaylistFlow.deactivate();
    resetFlashHardware();
    streamActions.resetSession();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    recorder.cancel();
    setSpeechPaused(true);
    stopStream(cameraView.video);
    frameProcessor.resetForSession();
    frameProcessor.clearOverlay();
    deps.mistLoader?.hideImmediate();
    deps.onCancelToasts?.();
    cameraView.updateHud(0, "Камера на паузе", 0);
    resetCameraRuntime();
  }

  function onSeriesPoseStep() {
    timerRunner?.cancel();
    cancelBurst();
    burstPlaylistFlow.onManualPoseStep();
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = 0;
    frameProcessor.resetSmoothing();
    frameProcessor.clearDetectionState(false);
    const nextHint = st.activeReference ? POSE_HINT_DICTIONARY.enter_frame.text : "";
    cameraView.updateHud(0, nextHint, 0, st.activeReference ? "waiting" : "free");
  }

  /** @param {import("../core/types.js").FlashMode} nextMode */
  function setFlashMode(nextMode) {
    flashMode = nextMode;
    syncFlashDiagnostics(getActiveVideoTrack(), streamActions.getActiveFacingMode(), flashMode);
  }

  /** @param {import("../core/types.js").AppSettings} settings */
  function syncSettings(settings) {
    timerRunner?.syncTimerSetting(settings.timer);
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

  async function takeManualShot() {
    if (!timerRunner) return;
    if (timerRunner.isRunning()) {
      timerRunner.cancel();
      return;
    }
    if (!isVideoStreamReady() || burstRunner?.isBursting()) return;
    if (getState().settings.timer > 0) {
      timerRunner.trigger();
      return;
    }
    const score = frameProcessor.getLastScore();
    await triggerCapture(score, streamActions.getEffectiveMirrorCamera(), true);
  }

  return {
    activate,
    deactivate,
    connectCamera: streamActions.connectCamera,
    selectCamera: streamActions.selectCamera,
    switchCamera: streamActions.switchCamera,
    takeManualShot,
    setFlashMode,
    syncSettings,
    onSeriesPoseStep,
    recordPose3Sec: () => recorder.request(),
    cancelRecordPose: () => recorder.cancel(),
    resetSmoothing: frameProcessor.resetSmoothing
  };
}
