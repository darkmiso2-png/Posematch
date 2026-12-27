import { createCameraFramePipeline } from "../core/cameraFramePipeline.js";
import { formatRoleCameraHint } from "../core/cameraRoleLogic.js";
import { AUTO_SHUTTER_HOLD_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import { normalizeEngineProfile } from "../core/engineProfileLogic.js";
import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { resolveEffectiveMirrorRef } from "../core/overlayTransformLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import { resolvePoseTrackingMode } from "../core/trackingModeLogic.js";
import { cancelSpeech, speakRussianHint } from "../services/audioVoiceService.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { createVideoPreRotateService } from "../services/videoPreRotateService.js";
import { getState } from "../state/store.js";
import { createCameraFrameDetector } from "./cameraFrameDetector.js";
import { createCameraFrameFeedback } from "./cameraFrameFeedback.js";
import { createCameraFrameGates } from "./cameraFrameGates.js";
import {
  buildShotBreakdownContext,
  clearCameraOverlayCanvas,
  createCoatingPaletteCache,
  evaluateCameraFrameDecision,
  renderCameraFrameOverlay,
  resolveFrameHudAndSpeech,
  syncOverlayCanvasSize
} from "./cameraFrameOverlayDraw.js";
import { isCameraPanelOpen, watchCameraPanels } from "./cameraPanelWatch.js";
import { createCameraShotCapture } from "./cameraShotCapture.js";
import { clearGhostSilhouetteCache } from "./ghostSilhouetteRenderer.js";

export { isCameraPanelOpen, watchCameraPanels };

/**
 * Процессор покадрового анализа позы/лица, автозатвора (800 ms) и захвата снимка.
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
  const detector = createCameraFrameDetector({
    pipeline,
    preRotator,
    getFacingMode: options.getFacingMode,
    faceLandmarkerService: options.faceLandmarkerService
  });
  const gates = createCameraFrameGates({
    ...options,
    faceLandmarkerService: detector.getFaceLandmarkerService()
  });

  let lastScore = 0;
  let lastVideoAspect = 0.75;
  const feedback = createCameraFrameFeedback();
  /** @type {import("../core/types.js").PoseEvaluation | null} */
  let lastPoseEval = null;
  let activeEngineProfile = normalizeEngineProfile(getState().settings.engineProfile);
  const paletteCache = createCoatingPaletteCache();

  const shotCapture = createCameraShotCapture(cameraView, () => detector.getUserLandmarks(), {
    getBreakdownContext: () =>
      buildShotBreakdownContext({
        evaluation: lastPoseEval,
        videoAspect: lastVideoAspect,
        faceEvaluation: detector.getLastFaceEvaluation()
      })
  });

  function clearOverlay() {
    clearCameraOverlayCanvas(cameraView.overlayCanvas);
  }

  /** @param {boolean} [resetLock] */
  function clearDetectionState(resetLock = true) {
    lastPoseEval = null;
    feedback.reset(true);
    detector.reset();
    pipeline.resetDetection(resetLock);
    gates.clearDetection(resetLock);
    if (resetLock) preRotator.reset();
    clearOverlay();
  }

  function resetForSession() {
    lastPoseEval = null;
    feedback.reset(true);
    paletteCache.reset();
    detector.reset();
    lastScore = 0;
    smoothing.initialized = false;
    pipeline.resetAll();
    gates.resetForSession();
    preRotator.dispose();
    clearGhostSilhouetteCache();
  }

  /** @param {number} dtMs @param {number} now @param {boolean} streamReady @param {boolean} mirrorCamera */
  function processFrame(dtMs, now, streamReady, mirrorCamera) {
    const st = getState();
    const nextProfile = normalizeEngineProfile(st.settings.engineProfile);
    if (nextProfile !== activeEngineProfile) {
      activeEngineProfile = nextProfile;
      pipeline.resetDetection(true);
      gates.resetForSession();
      void setVideoEngineProfile(nextProfile);
    }
    const [v, c] = [cameraView.video, cameraView.overlayCanvas];
    syncOverlayCanvasSize(v, c);

    const ref = st.activeReference;
    const videoAspect = v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 1;
    lastVideoAspect = videoAspect;
    const det = detector.detectFrame({
      video: v,
      ref,
      now,
      videoAspect,
      engineProfile: activeEngineProfile
    });

    const ctx = c.getContext("2d");
    if (!ctx || !streamReady) return;

    const isTimerRunning = Boolean(options.isTimerRunning?.());
    const prevCooldownMs = st.runtime.shutterCooldownMs;
    const trackingMode = resolvePoseTrackingMode(ref);
    const effectiveMirrorRef = Boolean(
      ref && resolveEffectiveMirrorRef(st.settings.mirrorRef, Boolean(st.overlayTransform?.flipX))
    );
    const isFaceFrame = Boolean(ref && det.activeModel === "face");
    const { faceDecision, decision } = evaluateCameraFrameDecision({
      detector,
      pipeline,
      det,
      ref,
      isFaceFrame,
      mirrorCamera,
      effectiveMirrorRef,
      videoAspect,
      dtMs,
      streamReady,
      isTimerRunning,
      state: st
    });

    lastScore = decision.score;
    lastPoseEval = decision.evaluation || null;
    st.runtime.holdMs = decision.holdMs;
    st.runtime.shutterCooldownMs = decision.cooldownMs;

    if (decision.mode === "free" || !ref) {
      feedback.reset(true);
      gates.resetForFree();
      clearOverlay();
      cameraView.updateHud(0, "", 0, "free");
      return;
    }

    renderCameraFrameOverlay({
      ctx,
      canvas: c,
      cameraView,
      ref,
      userLandmarks: det.userLandmarks,
      refLms: decision.refLms,
      evaluation: decision.evaluation,
      decisionMode: decision.mode,
      isFaceFrame,
      trackingMode,
      faceEvaluation: faceDecision?.faceEvaluation || null,
      effectiveMirrorRef,
      mirrorCamera,
      smoothing,
      settings: st.settings,
      overlayTransform: st.overlayTransform,
      palette:
        isFaceFrame || trackingMode === "face"
          ? paletteCache.get(c, st.settings.coating)
          : undefined
    });

    if (decision.mode === "silhouette" || decision.mode === "waiting") {
      feedback.reset(Boolean(decision.shouldResetProximity));
      if (decision.mode === "silhouette") gates.resetForFree();
      else {
        gates.resetForWaiting();
        cameraView.evaluateSpotAnchorFrame?.({ userLandmarks: null, mirrorCamera });
      }
      const waitingHint =
        decision.mode === "waiting"
          ? formatRoleCameraHint(decision.hint, st.settings.shootingRole, "waiting")
          : "";
      cameraView.updateHud(0, waitingHint, 0, decision.mode === "waiting" ? "waiting" : "free");
      return;
    }

    const pitchSnapshot = cameraView.getPitchSnapshot?.() ?? null;
    const { gate, qGate, gateBlocked, faceResult, gazeResult } = gates.evaluateGates({
      decision: /** @type {any} */ (decision),
      ref,
      video: v,
      preparedSource: det.preparedSource,
      candidates: det.candidates,
      userLandmarks: det.userLandmarks,
      threshold: st.settings.threshold,
      captureMode: st.settings.captureMode,
      shootingRole: st.settings.shootingRole,
      isTimerRunning,
      dtMs,
      now,
      lastTimestamp: det.lastTimestamp,
      engineProfile: activeEngineProfile,
      facingMode: options.getFacingMode?.() || "",
      trackingMode,
      preDetectedFace: det.faceDetection?.result ?? null,
      preDetectedFaceTimestampMs: det.faceDetection?.timestampMs ?? null,
      headYawDeg: faceDecision?.faceEvaluation?.liveFace?.yawDeg ?? null,
      pitchSnapshot
    });
    if (gateBlocked && decision.shouldShoot) {
      st.runtime.holdMs = AUTO_SHUTTER_HOLD_MS;
      st.runtime.shutterCooldownMs = Math.max(0, prevCooldownMs - Math.min(100, Math.max(0, dtMs)));
    }
    if (decision.shouldShoot && !gateBlocked) {
      feedback.reset(true);
      if (options.onAutoShutterTriggered)
        options.onAutoShutterTriggered(decision.score, mirrorCamera);
      else void shotCapture.takeShot(decision.score, mirrorCamera, false);
    }

    const anchorDrift =
      det.activeModel === "pose"
        ? cameraView.evaluateSpotAnchorFrame?.({ userLandmarks: det.userLandmarks, mirrorCamera })
        : null;
    const { resolvedHint, shouldSpeakHint, gazeVoiceHint } = gates.resolveHintAndSpeech({
      decision: /** @type {any} */ (decision),
      gate,
      qGate,
      faceResult,
      video: v,
      userLandmarks: det.userLandmarks,
      now,
      cooldownMs: st.runtime.shutterCooldownMs,
      isTimerRunning,
      engineProfile: activeEngineProfile,
      gazeResult,
      pitchSnapshot
    });
    const suppressFeedback = st.runtime.shutterCooldownMs > 0 || isTimerRunning;
    const { displayHint, activeSpeech } = resolveFrameHudAndSpeech({
      anchorDrift,
      gateBlocked,
      resolvedHint,
      shouldSpeakHint,
      gazeVoiceHint,
      hasVoicePresence: Boolean(decision.hasVoicePresence),
      suppressFeedback
    });

    const roleHint = resolvedHint.isPitchHint
      ? displayHint
      : formatRoleCameraHint(displayHint, st.settings.shootingRole, decision.trackingState);
    cameraView.updateHud(decision.score, roleHint, st.runtime.holdMs, decision.trackingState);
    feedback.applyFrameFeedback({
      suppressFeedback,
      score: decision.score,
      threshold: st.settings.threshold,
      parktronic: st.settings.parktronic,
      shouldPingProximity: decision.shouldPingProximity
    });
    const speechBlocked = st.currentScreen !== "camera" || isCameraPanelOpen(cameraView);
    if (speechBlocked) cancelSpeech();
    const voiceRes =
      !speechBlocked && activeSpeech
        ? speakRussianHint(
            activeSpeech.text,
            st.settings.voice,
            now,
            VOICE_COOLDOWN_MS,
            activeSpeech.id,
            false,
            resolveEffectiveVoiceLang({ lang: st.settings.lang, hintLang: st.settings.hintLang })
          )
        : null;
    if (activeSpeech?.isGaze && voiceRes?.ok) gates.markGazeHintSpoken(now);
    if (voiceRes?.reason === "no_russian_voice") cameraView.notifyMissingRuVoice();
  }

  return {
    processFrame,
    takeShot: shotCapture.takeShot,
    clearOverlay,
    clearDetectionState,
    resetForSession,
    resetSmoothing: () => void (smoothing.initialized = false),
    getUserLandmarks: () => detector.getUserLandmarks(),
    getUserWorldLandmarks: () => detector.getUserWorldLandmarks(),
    getLastFaceBlendshapes: (/** @type {number | undefined} */ now) =>
      gates.getLastFaceBlendshapes(now),
    getLastFaceRoi: () => detector.getLastFaceRoi(),
    getLastScore: () => lastScore,
    dispose: () => {
      lastPoseEval = null;
      feedback.reset(false);
      paletteCache.reset();
      detector.dispose();
      gates.dispose();
      preRotator.dispose();
      clearGhostSilhouetteCache();
    }
  };
}
