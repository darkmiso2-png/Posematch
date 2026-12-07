import { BURST_INTERVAL_MS, BURST_SHOT_COUNT, SHUTTER_COOLDOWN_MS } from "../core/constants.js";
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

  let lastFrameTime = performance.now();
  let isActive = false;
  let rafId = 0;
  let sessionToken = 0;
  let isBursting = false;
  let burstToken = 0;
  /** @type {ReturnType<typeof setTimeout>[]} */
  const burstTimers = [];
  /** @type {import("../core/types.js").FlashMode} */
  let flashMode = "off";
  let lastEngineProfile = getState().settings.engineProfile;
  let lastDefaultCamera = getState().settings.defaultCamera;
  /** @type {(() => void) | null} */
  let cleanupPanelWatch = null;
  const lightSampler = createFrameLightSamplerService();

  const syncSpeechPanelState = () =>
    setSpeechPaused(
      !isActive || getState().currentScreen !== "camera" || isCameraPanelOpen(cameraView)
    );

  function resetFlashHardware() {
    cameraView.setScreenFlash?.(false);
    void turnOffTorchSafe(getActiveVideoTrack(), true);
  }

  function cancelBurst() {
    const hadBurst = isBursting || burstTimers.length > 0;
    burstToken += 1;
    isBursting = false;
    burstTimers.splice(0).forEach((id) => clearTimeout(id));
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

  /**
   * Захватывает 1 кадр (`manual`/`auto`) или серию из 3 кадров (`burst`, шаг 125 мс)
   * с защитой от повторного клика, отменой при потере потока и cooldown после серии.
   * @param {number} score
   * @param {boolean} mirrorCamera
   * @param {boolean} fromGesture
   * @returns {Promise<boolean>}
   */
  async function triggerCapture(score, mirrorCamera, fromGesture) {
    if (!isVideoStreamReady() || isBursting) return false;
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;
    const capture = (s, m, g, skip) => frameProcessor.takeShot(s, m, g, buildFlashContext(skip));

    if (st.settings.captureMode !== "burst") {
      const saved = await capture(score, mirrorCamera, fromGesture, false);
      if (saved) {
        if (st.activeReference) cameraView.updateHud(score, "Снимок сохранён!", 0);
        if (!cameraView.isDockOpen?.()) {
          deps.onShotSaved?.({ mode: st.settings.captureMode, score });
        }
      }
      return saved;
    }

    isBursting = true;
    const myBurst = ++burstToken;
    const firstSaved = await capture(score, mirrorCamera, fromGesture, false);
    if (!firstSaved || myBurst !== burstToken || !isVideoStreamReady()) {
      if (myBurst === burstToken) isBursting = false;
      return firstSaved;
    }

    for (let i = 1; i < BURST_SHOT_COUNT; i += 1) {
      const isLast = i === BURST_SHOT_COUNT - 1;
      const timerId = setTimeout(() => {
        const idx = burstTimers.indexOf(timerId);
        if (idx >= 0) burstTimers.splice(idx, 1);
        if (myBurst !== burstToken || !isVideoStreamReady()) {
          if (myBurst === burstToken) isBursting = false;
          return;
        }
        const curScore = frameProcessor.getLastScore();
        void capture(curScore, streamActions.getEffectiveMirrorCamera(), false, true).finally(
          () => {
            if (myBurst !== burstToken || !isLast) return;
            isBursting = false;
            const cur = getState();
            cur.runtime.holdMs = 0;
            cur.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;
            if (cur.activeReference) cameraView.updateHud(curScore, "Снимок сохранён!", 0);
            if (!cameraView.isDockOpen?.()) {
              deps.onShotSaved?.({ mode: "burst", score: curScore, burstCount: BURST_SHOT_COUNT });
            }
          }
        );
      }, BURST_INTERVAL_MS * i);
      burstTimers.push(timerId);
    }

    return true;
  }

  timerRunner = createCameraTimerRunner({
    getTimerSeconds: () => getState().settings.timer,
    isVoiceEnabled: () => Boolean(getState().settings.voiceHints || getState().settings.voice),
    isReady: () => isVideoStreamReady() && !isBursting,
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
    if (!isVideoStreamReady() || isBursting) return;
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
