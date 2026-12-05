import { createCameraFramePipeline } from "../core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import {
  INVALID_FACE_RESULT,
  createFaceExpressionAnalyzer,
  resolveFaceFrameHint
} from "../core/faceExpressionAnalyzer.js";
import { resolveEffectiveFrameHint } from "../core/frameLightAnalyzer.js";
import { createPhotobomberGate } from "../core/photobomberGateLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import { unrotateVideoPoses } from "../core/videoPreRotateLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { speakRussianHint } from "../services/audioVoiceService.js";
import { createFaceLandmarkerService } from "../services/faceLandmarkerService.js";
import { createFrameLightSamplerService } from "../services/frameLightSamplerService.js";
import { detectPosesOnVideo, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { createShutterQualityGateService } from "../services/shutterQualityGateService.js";
import { createVideoPreRotateService } from "../services/videoPreRotateService.js";
import { getState } from "../state/store.js";
import { createCameraShotCapture } from "./cameraShotCapture.js";
import { drawStageOverlay } from "./overlayRenderer.js";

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
 *   shutterQualityGateService?: ReturnType<typeof createShutterQualityGateService>
 * }} [options]
 */
export function createCameraFrameProcessor(cameraView, options = {}) {
  const smoothing = createSmoothingState();
  const pipeline = createCameraFramePipeline();
  const photobomberGate = createPhotobomberGate(options.photobomberGateOptions);
  const qualityGate = options.shutterQualityGateService || createShutterQualityGateService();
  const preRotator = options.preRotateService || createVideoPreRotateService();
  const lightSampler = options.lightSamplerService || createFrameLightSamplerService();
  const faceLandmarker = options.faceLandmarkerService || createFaceLandmarkerService();
  const faceAnalyzer = createFaceExpressionAnalyzer(options.faceExpressionOptions);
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
    photobomberGate.reset();
    qualityGate.reset();
    faceAnalyzer.reset();
    if (resetLock) {
      preRotator.reset();
      lightSampler.reset();
    }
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
    photobomberGate.reset();
    qualityGate.dispose();
    faceAnalyzer.reset();
    faceLandmarker.dispose();
    preRotator.dispose();
    lightSampler.dispose();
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
        resolveWorldLandmarks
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
      qualityGate.reset();
      faceAnalyzer.resetHysteresis();
      AudioFX.resetProximityGate();
      clearOverlay();
      cameraView.updateHud(0, "", 0, "free");
      return;
    }

    const styleOpts = {
      overlayStyle: st.settings.overlayStyle,
      overlayOpacity: st.settings.overlayOpacity,
      hasPhotoLayer: Boolean(cameraView.hasActivePhotoOverlay?.()),
      overlayTransform: st.overlayTransform,
      effectiveCameraMirror: mirrorCamera,
      stageWidth: c.clientWidth || c.width,
      stageHeight: c.clientHeight || c.height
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
      photobomberGate.reset();
      qualityGate.reset();
      faceAnalyzer.resetHysteresis();
      AudioFX.resetProximityGate();
      cameraView.updateHud(0, decision.hint, 0, "waiting");
      return;
    }

    const isBlockedByState =
      st.runtime.isRecordingPose ||
      isTimerRunning ||
      (decision.cooldownMs > 0 && !decision.shouldShoot);
    const gateCtx = {
      score: decision.score,
      threshold: st.settings.threshold,
      autoEnabled: st.settings.captureMode !== "manual",
      isBlockedByState,
      dtMs
    };
    const gate = photobomberGate.evaluate({
      ...gateCtx,
      candidates: lastCandidates,
      primaryLandmarks: userLandmarks
    });
    const faceBlocked = gate.blocked || isBlockedByState;
    /** @type {import("../core/engineTypes.js").FaceBlendshapesInput | null | undefined} */
    let faceBlendshapes;
    let faceResult = INVALID_FACE_RESULT;
    if (decision.score < faceAnalyzer.getReadyScoreThreshold() || faceBlocked) {
      faceAnalyzer.resetHysteresis();
      faceBlendshapes = null;
    } else if (faceAnalyzer.shouldRunInference({ score: decision.score, now, isBlocked: false })) {
      const detectedFace = faceLandmarker.detectForVideo(lastPreparedSource || v, lastTimestamp);
      faceAnalyzer.markInferenceRun(now);
      faceBlendshapes = detectedFace.blendshapes;
      const rFace = /** @type {import("../core/engineTypes.js").PoseReferenceWithFace} */ (ref);
      faceResult = faceAnalyzer.analyze({
        blendshapes: detectedFace.blendshapes,
        refBlendshapes: rFace.faceBlendshapes ?? null,
        refMood: rFace.expressionMood ?? null,
        now
      });
    } else {
      faceResult = faceAnalyzer.getLastResult();
    }
    const qGate = qualityGate.evaluate({
      ...gateCtx,
      video: v,
      userLandmarks,
      blendshapes: faceBlendshapes,
      isBlockedByState: faceBlocked,
      now
    });
    const gateBlocked = gate.blocked || qGate.blocked;
    if (gateBlocked && decision.shouldShoot) {
      st.runtime.holdMs = AUTO_SHUTTER_HOLD_MS;
      st.runtime.shutterCooldownMs = Math.max(0, prevCooldownMs - Math.min(100, Math.max(0, dtMs)));
    }
    if (decision.shouldShoot && !gateBlocked) {
      if (options.onAutoShutterTriggered)
        options.onAutoShutterTriggered(decision.score, mirrorCamera);
      else void shotCapture.takeShot(decision.score, mirrorCamera, false);
    }

    const lightSample = lightSampler.sample(v, userLandmarks, now);
    const cd = st.runtime.shutterCooldownMs;
    const activeGate = gate.blocked ? gate : qGate.blocked && qGate.hintId ? qGate : null;
    const resolvedHint = activeGate
      ? {
          hint: activeGate.hint,
          hintId: activeGate.hintId || "",
          isLightHint: false,
          isFaceHint: false
        }
      : resolveFaceFrameHint(
          resolveEffectiveFrameHint(
            {
              hint: decision.hint,
              hintId: decision.hintId,
              trackingState: decision.trackingState,
              cooldownMs: cd
            },
            lightSample.analysis
          ),
          faceResult,
          decision.score,
          decision.trackingState,
          cd
        );

    cameraView.updateHud(
      decision.score,
      resolvedHint.hint,
      st.runtime.holdMs,
      decision.trackingState
    );
    AudioFX.proximityPing(decision.score, st.settings.threshold, st.settings.parktronic, false);
    const shouldSpeakHint =
      (decision.shouldSpeak ||
        Boolean(activeGate) ||
        ((resolvedHint.isLightHint || resolvedHint.isFaceHint) &&
          !st.runtime.isRecordingPose &&
          !isTimerRunning)) &&
      cd <= 0;
    const voiceRes = shouldSpeakHint
      ? speakRussianHint(
          resolvedHint.hint,
          st.settings.voice,
          now,
          VOICE_COOLDOWN_MS,
          resolvedHint.hintId || undefined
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
      qualityGate.dispose();
      faceAnalyzer.reset();
      faceLandmarker.dispose();
      preRotator.dispose();
      lightSampler.dispose();
    }
  };
}
