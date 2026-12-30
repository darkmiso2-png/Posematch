import { SHUTTER_COOLDOWN_MS } from "../core/constants.js";
import { t } from "../core/i18n.js";
import { syncFlashDiagnostics, turnOffTorchSafe } from "../services/cameraFlashService.js";
import { getActiveVideoTrack } from "../services/cameraService.js";
import { getState } from "../state/store.js";
import {
  createBurstFrameCapture,
  createCameraBurstPlaylistFlow
} from "./cameraBurstPlaylistFlow.js";
import { createCameraBurstRunner } from "./cameraBurstRunner.js";
import { createCameraTimerRunner } from "./cameraTimerRunner.js";

/**
 * Координатор захвата снимков: вспышка, burst-серия (3 кадра), таймер и автопереход плейлиста.
 * Выделено из `cameraController.js` для соблюдения бюджета строк.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   lightSampler?: import("../core/engineTypes.js").FrameLightSamplerService | null,
 *   isCameraViewActive: () => boolean,
 *   isVideoStreamReady: () => boolean,
 *   getSessionToken?: () => number,
 *   getActiveFacingMode: () => "user" | "environment" | "",
 *   getEffectiveMirrorCamera: () => boolean,
 *   getLastScore: () => number,
 *   getUserLandmarks: () => import("../core/types.js").JointPoint[] | null,
 *   getLastFaceBlendshapes: (now?: number) => { blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null, timestampMs: number } | null,
 *   takeShot: ReturnType<import("./cameraFrameProcessor.js").createCameraFrameProcessor>["takeShot"],
 *   onSeriesPoseStep: () => void,
 *   onShotSaved?: (info: { mode: import("../core/types.js").CaptureMode, score: number, burstCount?: number }) => void,
 *   onCancelToasts?: () => void,
 *   onCaptureBusyChange?: (busy: boolean) => void
 * }} deps
 */
export function createCameraCaptureCoordinator(deps) {
  const { cameraView, lightSampler } = deps;
  const adapter = deps.cameraAdapter || null;
  /** @type {import("../core/types.js").FlashMode} */
  let flashMode = "off";
  let activeShotCount = 0;
  let lastBusy = false;

  const isCaptureOrBurstBusy = () => activeShotCount > 0 || burstRunner.isBursting();
  const syncCaptureBusy = () => {
    const next = isCaptureOrBurstBusy();
    if (next === lastBusy) return;
    lastBusy = next;
    deps.onCaptureBusyChange?.(next);
  };

  /** @type {typeof deps.takeShot} */
  async function trackedTakeShot(score, mirrorCamera, fromGesture, flashCtx, captureMeta) {
    activeShotCount += 1;
    syncCaptureBusy();
    try {
      return await deps.takeShot(score, mirrorCamera, fromGesture, flashCtx, captureMeta);
    } finally {
      activeShotCount = Math.max(0, activeShotCount - 1);
      syncCaptureBusy();
    }
  }

  function resetFlashHardware() {
    cameraView.setScreenFlash?.(false);
    if (adapter) void adapter.turnOffTorch(true);
    else void turnOffTorchSafe(getActiveVideoTrack(), true);
  }

  /** @param {boolean} [skipFlash] @param {number | undefined} [capturedToken] */
  function buildFlashContext(skipFlash = false, capturedToken = deps.getSessionToken?.()) {
    return {
      flashMode,
      facingMode: deps.getActiveFacingMode(),
      ...(adapter ? {} : { track: getActiveVideoTrack() }),
      lightAnalysis: adapter
        ? adapter.getLastLightAnalysis()
        : (lightSampler?.getLastAnalysis() ?? null),
      isStreamReady: () =>
        deps.isVideoStreamReady() &&
        (capturedToken === undefined || deps.getSessionToken?.() === capturedToken),
      skipFlash
    };
  }

  const burstPlaylistFlow = createCameraBurstPlaylistFlow({
    isCameraViewActive: deps.isCameraViewActive,
    setBurstStatus: (s) => cameraView.setBurstStatus?.(s),
    setBurstRingState: (mode, count) => cameraView.setBurstRingState?.(mode, count),
    setBurstThumbCount: (count) => cameraView.setBurstThumbCount?.(count),
    setPlaylistBanner: (b) => cameraView.setPlaylistBanner?.(b),
    onAutoAdvancePose: () => deps.onSeriesPoseStep()
  });

  const burstRunner = createCameraBurstRunner({
    capture: createBurstFrameCapture({
      video: cameraView.video,
      cameraAdapter: adapter,
      getUserLandmarks: deps.getUserLandmarks,
      getLastFaceBlendshapes: deps.getLastFaceBlendshapes,
      takeShot: trackedTakeShot,
      buildFlashContext
    }),
    isStreamReady: deps.isVideoStreamReady,
    isCameraViewActive: deps.isCameraViewActive,
    getLastScore: deps.getLastScore,
    getMirror: deps.getEffectiveMirrorCamera,
    onProgress: (completed, total) => burstPlaylistFlow.onBurstProgress(completed, total),
    onScoringStart: (savedCount) => burstPlaylistFlow.onBurstScoringStart(savedCount),
    onCancel: () => {
      burstPlaylistFlow.clearBurstStatus(true);
      syncCaptureBusy();
    },
    onFinish: (savedCount, lastBurstScore, frames, cancelled = false) => {
      syncCaptureBusy();
      if (!cancelled) {
        const cur = getState();
        cur.runtime.holdMs = 0;
        cur.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;
        burstPlaylistFlow.handleBurstFinished(savedCount, frames);
        if (cur.activeReference) {
          cameraView.updateHud(lastBurstScore, t("cam.shotSaved", cur.settings.lang), 0);
        }
      }
      if (!cameraView.isDockOpen?.()) {
        deps.onShotSaved?.({ mode: "burst", score: lastBurstScore, burstCount: savedCount });
      }
    }
  });

  function cancelBurst() {
    const hadBurst = Boolean(burstRunner.cancel());
    burstPlaylistFlow.clearBurstStatus(true);
    resetFlashHardware();
    syncCaptureBusy();
    if (hadBurst) deps.onCancelToasts?.();
  }

  /** @param {number} score @param {boolean} mirrorCamera @param {boolean} fromGesture @returns {Promise<boolean>} */
  async function triggerCapture(score, mirrorCamera, fromGesture) {
    if (!deps.isVideoStreamReady() || isCaptureOrBurstBusy()) return false;
    const capturedToken = deps.getSessionToken?.();
    const st = getState();
    st.runtime.holdMs = 0;
    st.runtime.shutterCooldownMs = SHUTTER_COOLDOWN_MS;

    if (st.settings.captureMode !== "burst" || !st.activeReference) {
      const saved = await trackedTakeShot(
        score,
        mirrorCamera,
        fromGesture,
        buildFlashContext(false, capturedToken)
      );
      if (saved && (capturedToken === undefined || deps.getSessionToken?.() === capturedToken)) {
        if (st.activeReference)
          cameraView.updateHud(score, t("cam.shotSaved", st.settings.lang), 0);
        if (!cameraView.isDockOpen?.()) {
          const toastMode = !st.activeReference ? "manual" : st.settings.captureMode;
          deps.onShotSaved?.({ mode: toastMode, score });
        }
        burstPlaylistFlow.handleSingleShotFinished();
      }
      return saved;
    }

    const burstPromise = burstRunner.start(score, mirrorCamera, fromGesture);
    syncCaptureBusy();
    try {
      return Boolean(await burstPromise);
    } finally {
      syncCaptureBusy();
    }
  }

  const timerRunner = createCameraTimerRunner({
    getTimerSeconds: () => getState().settings.timer,
    isVoiceEnabled: () => Boolean(getState().settings.voiceHints || getState().settings.voice),
    isReady: () => deps.isVideoStreamReady() && !burstRunner.isBursting(),
    onCountdownTick: (secondsLeft) => cameraView.setTimerCountdown?.(secondsLeft),
    onComplete: () => triggerCapture(deps.getLastScore(), deps.getEffectiveMirrorCamera(), false)
  });

  /** @param {import("../core/types.js").FlashMode} nextMode */
  function setFlashMode(nextMode) {
    flashMode = nextMode;
    if (adapter) adapter.syncFlashDiagnostics(deps.getActiveFacingMode(), flashMode);
    else syncFlashDiagnostics(getActiveVideoTrack(), deps.getActiveFacingMode(), flashMode);
  }

  /** @param {"user" | "environment" | ""} facingMode */
  function syncFlashForFacing(facingMode) {
    if (adapter) adapter.syncFlashDiagnostics(facingMode, flashMode);
    else syncFlashDiagnostics(getActiveVideoTrack(), facingMode, flashMode);
  }

  async function takeManualShot() {
    if (timerRunner.isRunning()) {
      timerRunner.cancel();
      return;
    }
    if (!deps.isVideoStreamReady() || burstRunner.isBursting()) return;
    if (getState().settings.timer > 0) {
      timerRunner.trigger();
      return;
    }
    await triggerCapture(deps.getLastScore(), deps.getEffectiveMirrorCamera(), true);
  }

  function cancelTimer() {
    timerRunner.cancel();
    resetFlashHardware();
  }

  function deactivate() {
    timerRunner.cancel();
    cancelBurst();
    burstPlaylistFlow.deactivate();
    resetFlashHardware();
  }

  function onSeriesPoseStep() {
    timerRunner.cancel();
    cancelBurst();
    burstPlaylistFlow.onManualPoseStep();
  }

  return {
    triggerCapture,
    takeManualShot,
    cancelBurst,
    cancelTimer,
    deactivate,
    onSeriesPoseStep,
    setFlashMode,
    syncFlashForFacing,
    /** @param {import("../core/types.js").TimerSeconds} timerSec */
    syncTimerSetting: (timerSec) => timerRunner.syncTimerSetting(timerSec),
    isTimerRunning: () => timerRunner.isRunning(),
    isCaptureOrBurstBusy
  };
}
