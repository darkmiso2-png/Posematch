import { t } from "../core/i18n.js";
import { setSpeechPaused } from "../services/audioVoiceService.js";
import {
  createCameraSessionAdapter,
  getActiveCameraAdapter,
  setActiveCameraAdapter
} from "../services/cameraSessionAdapter.js";
import { getState, resetCameraRuntime } from "../state/store.js";
import { createCameraCaptureCoordinator } from "./cameraCaptureCoordinator.js";
import {
  createCameraFrameProcessor,
  isCameraPanelOpen,
  watchCameraPanels
} from "./cameraFrameProcessor.js";
import { createCameraStreamActions } from "./cameraStreamActions.js";
import { createNativeCameraViewportSync } from "./nativeCameraViewportSync.js";

/**
 * Контроллер видеопотока, жизненного цикла камеры и серии burst (3 кадра).
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter,
 *   listDevices?: typeof import("../services/cameraService.js").listVideoDevices,
 *   startStream?: typeof import("../services/cameraService.js").startCameraStream,
 *   stopStream?: typeof import("../services/cameraService.js").stopCameraStream,
 *   onShotSaved?: (info: { mode: import("../core/types.js").CaptureMode, score: number, burstCount?: number }) => void,
 *   onCancelToasts?: () => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", durationMs?: number }) => void,
 *   mistLoader?: import("../core/types.js").MistLoaderController | null
 * }} [deps]
 */
export function createCameraController(cameraView, deps = {}) {
  const adapter =
    deps.cameraAdapter ||
    createCameraSessionAdapter({
      video: cameraView.video,
      listDevices: deps.listDevices,
      startStream: deps.startStream,
      stopStream: deps.stopStream
    });
  cameraView.setCameraAdapter?.(adapter);

  let [lastFrameTime, isActive, rafId, sessionToken] = [performance.now(), false, 0, 0];
  let [inTick, zoomBusy, zoomTransitionToken] = [false, false, 0];
  let lastEngineProfile = getState().settings.engineProfile;
  let lastDefaultCamera = getState().settings.defaultCamera;
  let lastShootingRole = getState().settings.shootingRole;
  let lastMirrorFrontCamera = getState().settings.mirrorFrontCamera;
  let poseEngineInitStarted = false;
  /** @type {import("../core/cameraAdapterTypes.js").CameraPoseEngineStatusCallback | null} */
  let poseEngineStatusCb = null;
  /** @type {(() => void) | null} */
  let cleanupPanelWatch = null;
  /** @type {(() => void) | null} */
  let unsubZoomState = null;
  const viewportBox =
    cameraView.viewportBox ||
    cameraView.video?.closest?.(".viewport-box") ||
    cameraView.video?.parentElement ||
    null;
  const viewportSync =
    adapter.kind === "native"
      ? createNativeCameraViewportSync({
          viewportBox,
          onBoundsChange: (bounds) => adapter.setViewportBounds?.(bounds)
        })
      : null;

  const isCameraViewActive = () => isActive && getState().currentScreen === "camera";

  const syncSpeechPanelState = () =>
    setSpeechPaused(!isCameraViewActive() || isCameraPanelOpen(cameraView));

  const frameProcessor = createCameraFrameProcessor(cameraView, {
    cameraAdapter: adapter,
    onAutoShutterTriggered: (score, mirrorCamera) =>
      void capture.triggerCapture(score, mirrorCamera, false),
    isTimerRunning: () => capture.isTimerRunning(),
    getSessionToken: () => sessionToken,
    getConnectGen: () => streamActions.getConnectGen(),
    getFacingMode: () => streamActions.getActiveFacingMode()
  });

  const streamActions = createCameraStreamActions({
    cameraView,
    cameraAdapter: adapter,
    isActive: () => isActive,
    getSessionToken: () => sessionToken,
    deactivate,
    clearDetectionState: frameProcessor.clearDetectionState,
    onCancelBurst: () => capture.cancelBurst(),
    onCancelTimer: () => capture.cancelTimer(),
    onStreamReady: (info) => {
      viewportSync?.setCameraActive(true);
      capture.syncFlashForFacing(info.facingMode);
      cameraView.setLensState?.(adapter.getZoomState?.() ?? null);
    },
    onStreamInactive: () => {
      viewportSync?.setCameraActive(false);
      cameraView.setLensState?.(null);
    },
    getInitialViewportBounds: () => viewportSync?.readBounds?.() ?? null,
    onToast: deps.onToast,
    mistLoader: deps.mistLoader
  });

  function isCameraStreamLive() {
    const st = getState();
    return Boolean(
      isActive &&
      !streamActions.isSwitching() &&
      st.currentScreen === "camera" &&
      st.runtime.cameraReady &&
      !st.runtime.cameraError &&
      adapter.isStreamReady()
    );
  }

  function isVideoStreamReady() {
    return isCameraStreamLive() && !zoomBusy;
  }

  const capture = createCameraCaptureCoordinator({
    cameraView,
    cameraAdapter: adapter,
    isCameraViewActive,
    isVideoStreamReady,
    getSessionToken: () => sessionToken,
    getActiveFacingMode: () => streamActions.getActiveFacingMode(),
    getEffectiveMirrorCamera: () => streamActions.getEffectiveMirrorCamera(),
    getLastScore: frameProcessor.getLastScore,
    getUserLandmarks: frameProcessor.getUserLandmarks,
    getLastFaceBlendshapes: (now) => frameProcessor.getLastFaceBlendshapes(now),
    takeShot: frameProcessor.takeShot,
    onSeriesPoseStep,
    onShotSaved: deps.onShotSaved,
    onCancelToasts: deps.onCancelToasts,
    onCaptureBusyChange: (busy) => cameraView.setLensBusy?.(busy)
  });

  /** @param {number} ratio */
  async function handleSelectLens(ratio) {
    if (!isCameraStreamLive() || capture.isCaptureOrBurstBusy() || !adapter.setZoomRatio) return;
    capture.cancelTimer();
    getState().runtime.holdMs = 0;
    const myToken = sessionToken;
    const myZoomTok = ++zoomTransitionToken;
    zoomBusy = true;
    try {
      const res = await adapter.setZoomRatio(ratio);
      if (!isActive || myToken !== sessionToken || myZoomTok !== zoomTransitionToken || !res?.ok)
        return;
      getState().runtime.holdMs = 0;
      frameProcessor.resetSmoothing();
      frameProcessor.clearDetectionState(false);
      cameraView.setLensState?.(adapter.getZoomState?.() ?? null);
    } finally {
      if (myZoomTok === zoomTransitionToken) zoomBusy = false;
    }
  }

  /** @param {number} now */
  function tick(now) {
    if (!isActive || inTick) return;
    inTick = true;
    try {
      const dt = Math.min(100, Math.max(0, now - lastFrameTime));
      lastFrameTime = now;
      syncSpeechPanelState();
      if (getState().currentScreen === "camera" && !streamActions.isSwitching()) {
        frameProcessor.processFrame(
          dt,
          now,
          isVideoStreamReady(),
          streamActions.getEffectiveMirrorCamera()
        );
      }
      if (isActive) rafId = requestAnimationFrame(tick);
    } finally {
      inTick = false;
    }
  }

  /** @param {import("../core/cameraAdapterTypes.js").CameraPoseEngineStatusCallback} onStatus */
  function initPoseEngine(onStatus) {
    poseEngineStatusCb = onStatus;
    poseEngineInitStarted = true;
    return adapter.initPoseEngine(onStatus);
  }

  /** @param {import("../core/cameraAdapterTypes.js").CameraPoseEngineStatusCallback} onStatus */
  function deferPoseEngineInit(onStatus) {
    poseEngineStatusCb = onStatus;
  }

  function ensurePoseEngineInit() {
    if (poseEngineInitStarted || !poseEngineStatusCb) return Promise.resolve(null);
    poseEngineInitStarted = true;
    return adapter.initPoseEngine(poseEngineStatusCb);
  }

  function activate() {
    void ensurePoseEngineInit();
    if (isActive) {
      const st = getState();
      if (
        st.currentScreen === "camera" &&
        !adapter.isStreamReady() &&
        !streamActions.hasPendingConnect() &&
        !st.runtime.cameraError
      ) {
        streamActions.connectCamera();
      }
      return;
    }
    isActive = true;
    sessionToken += 1;
    zoomBusy = false;
    zoomTransitionToken += 1;
    setActiveCameraAdapter(adapter);
    cameraView.setCameraAdapter?.(adapter);
    unsubZoomState?.();
    unsubZoomState =
      adapter.subscribeZoomState?.((snap) => cameraView.setLensState?.(snap)) ?? null;
    cameraView.setLensSelectHandler?.((ratio) => void handleSelectLens(ratio));
    cameraView.setLensBusy?.(false);
    capture.cancelBurst();
    streamActions.resetSession();
    frameProcessor.resetForSession();
    const st = getState();
    lastEngineProfile = st.settings.engineProfile;
    lastDefaultCamera = st.settings.defaultCamera;
    lastShootingRole = st.settings.shootingRole;
    lastMirrorFrontCamera = st.settings.mirrorFrontCamera;
    viewportSync?.attach();
    void adapter.setEngineProfile(lastEngineProfile);
    cleanupPanelWatch?.();
    cleanupPanelWatch = watchCameraPanels(cameraView, syncSpeechPanelState);
    syncSpeechPanelState();
    lastFrameTime = performance.now();
    cameraView.updateHud(0, st.activeReference ? t("cam.hud.enterFrame", st.settings.lang) : "", 0);
    streamActions.connectCamera();
    rafId = requestAnimationFrame(tick);
  }

  function deactivate() {
    if (!isActive) return;
    isActive = false;
    sessionToken += 1;
    zoomBusy = false;
    zoomTransitionToken += 1;
    cleanupPanelWatch?.();
    cleanupPanelWatch = null;
    unsubZoomState?.();
    unsubZoomState = null;
    cameraView.setLensSelectHandler?.(null);
    cameraView.setLensBusy?.(false);
    cameraView.setLensState?.(null);
    viewportSync?.setCameraActive(false);
    viewportSync?.detach();
    capture.deactivate();
    streamActions.resetSession();
    if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = 0;
    setSpeechPaused(true);
    cameraView.setCameraAdapter?.(null);
    adapter.stop();
    frameProcessor.resetForSession();
    frameProcessor.clearOverlay();
    if (getActiveCameraAdapter() === adapter) setActiveCameraAdapter(null);
    if (!(
      getState().currentScreen === "calibration" &&
      deps.mistLoader?.isActive?.() &&
      deps.mistLoader?.getState?.()?.mode === "photo"
    )) {
      deps.mistLoader?.hideImmediate?.();
    }
    deps.onCancelToasts?.();
    cameraView.updateHud(0, t("cam.paused", getState().settings.lang), 0);
    resetCameraRuntime();
  }

  function onSeriesPoseStep() {
    capture.onSeriesPoseStep();
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = 0;
    frameProcessor.resetSmoothing();
    frameProcessor.clearDetectionState(false);
    const nextHint = st.activeReference ? t("cam.hud.enterFrame", st.settings.lang) : "";
    cameraView.updateHud(0, nextHint, 0, st.activeReference ? "waiting" : "free");
  }

  /** @param {import("../core/types.js").AppSettings} settings */
  function syncSettings(settings) {
    capture.syncTimerSetting(settings.timer);
    if (settings.shootingRole !== lastShootingRole) {
      lastShootingRole = settings.shootingRole;
      capture.cancelTimer();
      capture.cancelBurst();
      getState().runtime.holdMs = 0;
    }
    if (settings.engineProfile !== lastEngineProfile) {
      lastEngineProfile = settings.engineProfile;
      void adapter.setEngineProfile(settings.engineProfile);
      frameProcessor.clearDetectionState(true);
    }
    if (settings.defaultCamera !== lastDefaultCamera) {
      lastDefaultCamera = settings.defaultCamera;
      void streamActions.syncDefaultCamera(settings.defaultCamera);
    }
    if (settings.mirrorFrontCamera !== lastMirrorFrontCamera) {
      lastMirrorFrontCamera = settings.mirrorFrontCamera;
      if (isActive) {
        const eff = streamActions.getEffectiveMirrorCamera();
        cameraView.setCameraMirrored(eff);
        adapter.setPreviewMirror?.(eff);
      }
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
    resetSmoothing: frameProcessor.resetSmoothing,
    initPoseEngine,
    deferPoseEngineInit,
    ensurePoseEngineInit,
    noteResumeWhilePending: () => streamActions.noteResumeWhilePending(),
    getCameraAdapter: () => adapter
  };
}
