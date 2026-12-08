import { createCameraFramePipeline } from "../core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import { normalizeEngineProfile } from "../core/engineProfileLogic.js";
import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import { unrotateVideoPoses } from "../core/videoPreRotateLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { cancelSpeech, speakRussianHint } from "../services/audioVoiceService.js";
import {
  detectPosesOnVideo,
  getWorldLandmarksForPose,
  setVideoEngineProfile
} from "../services/mediapipeService.js";
import { createVideoPreRotateService } from "../services/videoPreRotateService.js";
import { getState } from "../state/store.js";
import { createCameraFrameGates } from "./cameraFrameGates.js";
import { createCameraShotCapture } from "./cameraShotCapture.js";
import { clearGhostSilhouetteCache } from "./ghostSilhouetteRenderer.js";
import { drawStageOverlay } from "./overlayRenderer.js";

/** @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} view */
export function isCameraPanelOpen(view) {
  const vAny = /** @type {{ isDockOpen?: () => boolean }} */ (/** @type {unknown} */ (view));
  if (typeof vAny.isDockOpen === "function" && vAny.isDockOpen()) return true;
  const container =
    view.overlayCanvas?.parentElement?.parentElement || view.overlayCanvas?.parentElement || null;
  if (
    container &&
    typeof container.querySelector === "function" &&
    container.querySelector(
      "#morph-dock.is-expanded, .morph-dock.is-expanded, .morph-dock-wrap.is-dock-open"
    )
  ) {
    return true;
  }
  if (typeof document !== "undefined" && typeof document.querySelector === "function") {
    return Boolean(
      document.querySelector(
        ".app-shell.has-morph-open, #morph-dock.is-expanded, .morph-dock-wrap.is-dock-open"
      )
    );
  }
  return false;
}

/**
 * Подписывается на изменения состояния панелей Камеры («Вид», «Режим съёмки»).
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} view
 * @param {() => void} onChange
 * @returns {() => void}
 */
export function watchCameraPanels(view, onChange) {
  const box = view.overlayCanvas?.parentElement;
  if (!box || typeof box.addEventListener !== "function") return () => {};
  box.addEventListener("click", onChange);
  const observer =
    typeof MutationObserver !== "undefined" && typeof Node !== "undefined" && box instanceof Node
      ? new MutationObserver(onChange)
      : null;
  observer?.observe(box, { attributes: true, attributeFilter: ["class"], subtree: true });
  return () => {
    box.removeEventListener("click", onChange);
    observer?.disconnect();
  };
}

/**
 * Процессор покадрового анализа позы, автозатвора (800 ms) и захвата снимка.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   onAutoShutterTriggered?: (score: number, mirrorCamera: boolean) => void,
 *   isTimerRunning?: () => boolean,
 *   getFacingMode?: () => "user" | "environment" | "",
 *   preRotateService?: import("../core/engineTypes.js").VideoPreRotateService,
 *   lightSamplerService?: import("../core/engineTypes.js").FrameLightSamplerService,
 *   faceLandmarkerService?: import("../core/engineTypes.js").FaceLandmarkerService,
 *   faceExpressionOptions?: import("../core/engineTypes.js").FaceExpressionOptions,
 *   photobomberGateOptions?: import("../core/engineTypes.js").PhotobomberGateOptions,
 *   shutterQualityGateService?: ReturnType<typeof import("../services/shutterQualityGateService.js").createShutterQualityGateService>
 * }} [options]
 */
export function createCameraFrameProcessor(cameraView, options = {}) {
  const smoothing = createSmoothingState();
  const pipeline = createCameraFramePipeline();
  const preRotator = options.preRotateService || createVideoPreRotateService();
  const gates = createCameraFrameGates(options);
  /** @type {HTMLVideoElement | HTMLCanvasElement | null} */
  let lastPreparedSource = null;
  /** @type {import("../core/types.js").JointPoint[][]} */
  let lastCandidates = [];
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userLandmarks = null;
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userWorldLandmarks = null;
  let lastVideoTime = -1;
  let lastTimestamp = 0;
  let lastScore = 0;
  let activeEngineProfile = normalizeEngineProfile(getState().settings.engineProfile);

  const shotCapture = createCameraShotCapture(cameraView, () => userLandmarks);

  function clearOverlay() {
    const c = cameraView.overlayCanvas;
    const ctx = c.getContext("2d");
    if (ctx && c.width && c.height) ctx.clearRect(0, 0, c.width, c.height);
  }

  /**
   * Сбрасывает текущий кадр детекции; по умолчанию также освобождает Subject Lock.
   * При смене позы в серии (`resetLock = false`) удержание субъекта сохраняется.
   * @param {boolean} [resetLock]
   */
  function clearDetectionState(resetLock = true) {
    lastCandidates = [];
    userLandmarks = null;
    userWorldLandmarks = null;
    lastPreparedSource = null;
    lastVideoTime = -1;
    pipeline.resetDetection(resetLock);
    gates.clearDetection(resetLock);
    if (resetLock) preRotator.reset();
    AudioFX.resetProximityGate();
    clearOverlay();
  }

  function resetForSession() {
    lastCandidates = [];
    userLandmarks = null;
    userWorldLandmarks = null;
    lastPreparedSource = null;
    lastVideoTime = -1;
    lastScore = 0;
    smoothing.initialized = false;
    pipeline.resetAll();
    gates.resetForSession();
    preRotator.dispose();
    clearGhostSilhouetteCache();
    AudioFX.resetProximityGate();
  }

  /**
   * Выполняет один шаг детекции позы, отрисовки оверлея, автозатвора и аудио-обратной связи.
   * @param {number} dtMs
   * @param {number} now
   * @param {boolean} streamReady
   * @param {boolean} mirrorCamera
   */
  function processFrame(dtMs, now, streamReady, mirrorCamera) {
    const st = getState();
    const nextProfile = normalizeEngineProfile(st.settings.engineProfile);
    if (nextProfile !== activeEngineProfile) {
      activeEngineProfile = nextProfile;
      pipeline.resetDetection(true);
      gates.resetForSession();
      void setVideoEngineProfile(nextProfile);
    }
    const v = cameraView.video;
    const c = cameraView.overlayCanvas;

    if (v.videoWidth && v.videoHeight && (c.width !== v.videoWidth || c.height !== v.videoHeight)) {
      c.width = v.videoWidth;
      c.height = v.videoHeight;
    }

    const videoAspect = v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 1;
    if (v.videoWidth > 0 && v.readyState >= 2 && v.currentTime !== lastVideoTime) {
      lastVideoTime = v.currentTime;
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
      const prepared = preRotator.prepareFrame(v, {
        facingMode: options.getFacingMode?.() || ""
      });
      lastPreparedSource = prepared.source;
      const rawCandidates = detectPosesOnVideo(
        /** @type {HTMLVideoElement} */ (prepared.source),
        lastTimestamp
      );
      const { poses: candidates, resolveWorldLandmarks } = unrotateVideoPoses(
        rawCandidates,
        prepared.angleDeg,
        getWorldLandmarksForPose
      );
      const selected = pipeline.selectValidatedPose(
        candidates,
        lastTimestamp,
        videoAspect,
        resolveWorldLandmarks,
        activeEngineProfile
      );
      lastCandidates = candidates;
      userLandmarks = selected.userLandmarks;
      userWorldLandmarks = selected.userWorldLandmarks;
    }

    const ctx = c.getContext("2d");
    if (!ctx || !streamReady) return;

    const ref = st.activeReference;
    const isTimerRunning = Boolean(options.isTimerRunning?.());
    const prevCooldownMs = st.runtime.shutterCooldownMs;
    const decision = pipeline.evaluateFrame({
      ref,
      userLandmarks,
      userWorldLandmarks,
      videoAspect,
      mirrorCamera,
      dtMs,
      timestamp: lastTimestamp,
      streamReady,
      isTimerRunning,
      settings: st.settings,
      overlayTransform: st.overlayTransform,
      runtime: st.runtime
    });

    lastScore = decision.score;
    st.runtime.holdMs = decision.holdMs;
    st.runtime.shutterCooldownMs = decision.cooldownMs;

    // Свободная съёмка (поза не выбрана): без контура, без «Встань в кадр», без парктроника и голоса
    if (decision.mode === "free" || !ref) {
      gates.resetForFree();
      AudioFX.resetProximityGate();
      clearOverlay();
      cameraView.updateHud(0, "", 0, "free");
      return;
    }

    const photoEl = c.parentElement?.querySelector?.("#cam-photo-overlay") || null;
    const styleOpts = {
      overlayStyle: st.settings.overlayStyle,
      overlayOpacity: st.settings.overlayOpacity,
      hasPhotoLayer: Boolean(cameraView.hasActivePhotoOverlay?.()),
      hasGhostCutout: Boolean(photoEl?.classList?.contains("is-ghost-cutout")),
      overlayTransform: st.overlayTransform,
      effectiveCameraMirror: mirrorCamera,
      stageWidth: c.clientWidth || c.width,
      stageHeight: c.clientHeight || c.height,
      aspectRatio: st.settings.aspectRatio
    };

    drawStageOverlay(
      ctx,
      c.width,
      c.height,
      decision.mode === "detected" ? userLandmarks : null,
      decision.refLms,
      ref.aspect,
      st.settings.attachToBody,
      smoothing,
      decision.evaluation,
      st.settings.threshold,
      styleOpts
    );

    if (decision.mode === "waiting") {
      gates.resetForWaiting();
      if (decision.shouldResetProximity) AudioFX.resetProximityGate();
      cameraView.updateHud(0, decision.hint, 0, "waiting");
      return;
    }

    const { gate, qGate, gateBlocked, faceResult } = gates.evaluateGates({
      decision,
      ref,
      video: v,
      preparedSource: lastPreparedSource,
      candidates: lastCandidates,
      userLandmarks,
      threshold: st.settings.threshold,
      captureMode: st.settings.captureMode,
      isRecordingPose: st.runtime.isRecordingPose,
      isTimerRunning,
      dtMs,
      now,
      lastTimestamp,
      engineProfile: activeEngineProfile
    });
    if (gateBlocked && decision.shouldShoot) {
      st.runtime.holdMs = AUTO_SHUTTER_HOLD_MS;
      st.runtime.shutterCooldownMs = Math.max(0, prevCooldownMs - Math.min(100, Math.max(0, dtMs)));
    }
    if (decision.shouldShoot && !gateBlocked) {
      if (options.onAutoShutterTriggered)
        options.onAutoShutterTriggered(decision.score, mirrorCamera);
      else void shotCapture.takeShot(decision.score, mirrorCamera, false);
    }

    const { resolvedHint, shouldSpeakHint } = gates.resolveHintAndSpeech({
      decision,
      gate,
      qGate,
      faceResult,
      video: v,
      userLandmarks,
      now,
      cooldownMs: st.runtime.shutterCooldownMs,
      isRecordingPose: st.runtime.isRecordingPose,
      isTimerRunning,
      engineProfile: activeEngineProfile
    });

    cameraView.updateHud(
      decision.score,
      resolvedHint.hint,
      st.runtime.holdMs,
      decision.trackingState
    );
    if (decision.shouldPingProximity) {
      AudioFX.proximityPing(decision.score, st.settings.threshold, st.settings.parktronic, false);
    }
    const speechBlocked = st.currentScreen !== "camera" || isCameraPanelOpen(cameraView);
    if (speechBlocked) {
      cancelSpeech();
    }
    const voiceRes =
      shouldSpeakHint && !speechBlocked
        ? speakRussianHint(
            resolvedHint.hint,
            st.settings.voice,
            now,
            VOICE_COOLDOWN_MS,
            resolvedHint.hintId || undefined,
            false,
            resolveEffectiveVoiceLang({ lang: st.settings.lang, hintLang: st.settings.hintLang })
          )
        : null;
    if (voiceRes?.reason === "no_russian_voice") cameraView.notifyMissingRuVoice();
  }

  return {
    processFrame,
    takeShot: shotCapture.takeShot,
    clearOverlay,
    clearDetectionState,
    resetForSession,
    resetSmoothing: () => void (smoothing.initialized = false),
    getUserLandmarks: () => userLandmarks,
    getUserWorldLandmarks: () => userWorldLandmarks,
    getLastScore: () => lastScore,
    dispose: () => {
      lastPreparedSource = null;
      gates.dispose();
      preRotator.dispose();
      clearGhostSilhouetteCache();
    }
  };
}
