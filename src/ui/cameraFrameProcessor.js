import { createCameraFramePipeline } from "../core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import { normalizeEngineProfile } from "../core/engineProfileLogic.js";
import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { resolveEffectiveMirrorRef } from "../core/overlayTransformLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import {
  resolveEffectiveCameraOverlayStyle,
  resolvePoseTrackingMode
} from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { cancelSpeech, speakRussianHint } from "../services/audioVoiceService.js";
import { setVideoEngineProfile } from "../services/mediapipeService.js";
import { createVideoPreRotateService } from "../services/videoPreRotateService.js";
import { getState } from "../state/store.js";
import { createCameraFrameDetector } from "./cameraFrameDetector.js";
import { createCameraFrameGates } from "./cameraFrameGates.js";
import { isCameraPanelOpen, watchCameraPanels } from "./cameraPanelWatch.js";
import { createCameraShotCapture } from "./cameraShotCapture.js";
import { clearGhostSilhouetteCache } from "./ghostSilhouetteRenderer.js";
import { drawStageOverlay } from "./overlayRenderer.js";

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
  /** @type {import("../core/types.js").PoseEvaluation | null} */
  let lastPoseEval = null;
  let activeEngineProfile = normalizeEngineProfile(getState().settings.engineProfile);

  const shotCapture = createCameraShotCapture(cameraView, () => detector.getUserLandmarks(), {
    getBreakdownContext: () => {
      const fe = detector.getLastFaceEvaluation();
      return {
        evaluation: lastPoseEval,
        videoAspect: lastVideoAspect,
        faceBreakdownFactors: fe?.breakdownFactors || null,
        faceMetrics: fe
          ? {
              yawDiffDeg: fe.yawDiffDeg,
              pitchDiffDeg: fe.pitchDiffDeg,
              rollDiffDeg: fe.rollDiffDeg,
              scaleDiffRatio: fe.scaleDiffRatio
            }
          : null
      };
    }
  });

  function clearOverlay() {
    const c = cameraView.overlayCanvas;
    const ctx = c.getContext("2d");
    if (ctx && c.width && c.height) ctx.clearRect(0, 0, c.width, c.height);
  }

  /** @param {boolean} [resetLock] */
  function clearDetectionState(resetLock = true) {
    lastPoseEval = null;
    detector.reset();
    pipeline.resetDetection(resetLock);
    gates.clearDetection(resetLock);
    if (resetLock) preRotator.reset();
    AudioFX.resetProximityGate();
    clearOverlay();
  }

  function resetForSession() {
    lastPoseEval = null;
    detector.reset();
    lastScore = 0;
    smoothing.initialized = false;
    pipeline.resetAll();
    gates.resetForSession();
    preRotator.dispose();
    clearGhostSilhouetteCache();
    AudioFX.resetProximityGate();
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
    if (v.videoWidth && v.videoHeight && (c.width !== v.videoWidth || c.height !== v.videoHeight)) {
      [c.width, c.height] = [v.videoWidth, v.videoHeight];
    }

    const ref = st.activeReference;
    const videoAspect = v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 1;
    lastVideoAspect = videoAspect;
    const det = detector.detectFrame({
      video: v,
      ref,
      isRecordingPose: st.runtime.isRecordingPose,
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
    const faceDecision = isFaceFrame
      ? detector.evaluateFace({
          ref,
          mirrorCamera,
          mirrorRef: effectiveMirrorRef,
          dtMs,
          timestamp: det.lastTimestamp,
          threshold: st.settings.threshold,
          captureMode: st.settings.captureMode,
          streamReady,
          isTimerRunning,
          isRecordingPose: st.runtime.isRecordingPose,
          prevHoldMs: st.runtime.holdMs,
          prevCooldownMs: st.runtime.shutterCooldownMs
        })
      : null;
    const decision = faceDecision
      ? { ...faceDecision, refLms: null, evaluation: null }
      : pipeline.evaluateFrame({
          ref,
          userLandmarks: det.userLandmarks,
          userWorldLandmarks: det.userWorldLandmarks,
          videoAspect,
          mirrorCamera,
          dtMs,
          timestamp: det.lastTimestamp,
          streamReady,
          isTimerRunning,
          settings: st.settings,
          overlayTransform: st.overlayTransform,
          runtime: st.runtime
        });

    lastScore = decision.score;
    lastPoseEval = decision.evaluation || null;
    st.runtime.holdMs = decision.holdMs;
    st.runtime.shutterCooldownMs = decision.cooldownMs;

    if (decision.mode === "free" || !ref) {
      gates.resetForFree();
      AudioFX.resetProximityGate();
      clearOverlay();
      cameraView.updateHud(0, "", 0, "free");
      return;
    }

    const photoEl = c.parentElement?.querySelector?.("#cam-photo-overlay") || null;
    const hasPhotoLayer = Boolean(cameraView.hasActivePhotoOverlay?.());
    const rawOverlayStyle = resolveEffectiveCameraOverlayStyle(ref, st.settings.overlayStyle);
    drawStageOverlay(
      ctx,
      c.width,
      c.height,
      decision.mode === "detected" ? det.userLandmarks : null,
      decision.refLms,
      ref.aspect,
      st.settings.attachToBody,
      smoothing,
      decision.evaluation,
      st.settings.threshold,
      {
        trackingMode: isFaceFrame ? "face" : trackingMode,
        faceData: ref.faceData || null,
        faceGuideStyle: ref.faceGuideStyle || "oval",
        faceEvaluation: faceDecision?.faceEvaluation || null,
        effectiveMirrorRef,
        overlayStyle: decision.mode === "silhouette" && !hasPhotoLayer ? "ghost" : rawOverlayStyle,
        overlayOpacity: st.settings.overlayOpacity,
        hasPhotoLayer,
        hasGhostCutout: Boolean(photoEl?.classList?.contains("is-ghost-cutout")),
        overlayTransform: st.overlayTransform,
        effectiveCameraMirror: mirrorCamera,
        stageWidth: c.clientWidth || c.width,
        stageHeight: c.clientHeight || c.height,
        aspectRatio: st.settings.aspectRatio
      }
    );

    if (decision.mode === "silhouette" || decision.mode === "waiting") {
      if (decision.mode === "silhouette") gates.resetForFree();
      else {
        gates.resetForWaiting();
        cameraView.evaluateSpotAnchorFrame?.({ userLandmarks: null, mirrorCamera });
      }
      if (decision.shouldResetProximity) AudioFX.resetProximityGate();
      cameraView.updateHud(
        0,
        decision.mode === "waiting" ? decision.hint : "",
        0,
        decision.mode === "waiting" ? "waiting" : "free"
      );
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
      isRecordingPose: st.runtime.isRecordingPose,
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
      isRecordingPose: st.runtime.isRecordingPose,
      isTimerRunning,
      engineProfile: activeEngineProfile,
      gazeResult,
      pitchSnapshot
    });
    const displayHint =
      anchorDrift?.drifted &&
      !gateBlocked &&
      !resolvedHint.isPitchHint &&
      resolvedHint.hintId !== "enter_frame"
        ? anchorDrift.hint || resolvedHint.hint
        : resolvedHint.hint;

    cameraView.updateHud(decision.score, displayHint, st.runtime.holdMs, decision.trackingState);
    if (decision.shouldPingProximity) {
      AudioFX.proximityPing(decision.score, st.settings.threshold, st.settings.parktronic, false);
    }
    const speechBlocked = st.currentScreen !== "camera" || isCameraPanelOpen(cameraView);
    if (speechBlocked) cancelSpeech();

    const activeSpeech = shouldSpeakHint
      ? { text: resolvedHint.hint, id: resolvedHint.hintId || undefined, isGaze: false }
      : gazeVoiceHint
        ? { text: gazeVoiceHint.hint, id: gazeVoiceHint.hintId, isGaze: true }
        : null;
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
      detector.dispose();
      gates.dispose();
      preRotator.dispose();
      clearGhostSilhouetteCache();
    }
  };
}
