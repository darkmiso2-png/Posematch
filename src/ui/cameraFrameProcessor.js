import { createCameraFramePipeline } from "../core/cameraFramePipeline.js";
import { AUTO_SHUTTER_HOLD_MS, VOICE_COOLDOWN_MS } from "../core/constants.js";
import { normalizeEngineProfile } from "../core/engineProfileLogic.js";
import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { resolveEffectiveMirrorRef } from "../core/overlayTransformLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import { resolvePoseTrackingMode } from "../core/trackingModeLogic.js";
import { speakRussianHint } from "../services/audioVoiceService.js";
import { createVideoPreRotateService } from "../services/videoPreRotateService.js";
import { getState } from "../state/store.js";
import { createCameraFrameDetector } from "./cameraFrameDetector.js";
import { createCameraFrameFeedback } from "./cameraFrameFeedback.js";
import { createCameraFrameGates } from "./cameraFrameGates.js";
import { applyNonTrackingCameraFrame } from "./cameraFrameHudRunner.js";
import {
  buildShotBreakdownContext,
  clearCameraOverlayCanvas,
  createCoatingPaletteCache,
  evaluateCameraFrameDecision,
  renderCameraFrameOverlay,
  syncOverlayCanvasSize
} from "./cameraFrameOverlayDraw.js";
import {
  applyStaleTelemetryReset,
  createOverlayRedrawGuard,
  prepareCameraFrameFeedbackSpeech,
  resolveNativeTelemetryFlags,
  syncFrameProcessorEngineProfile
} from "./cameraFrameStateHelpers.js";
import { isCameraPanelOpen, watchCameraPanels } from "./cameraPanelWatch.js";
import { createCameraShotCapture } from "./cameraShotCapture.js";
import { clearGhostSilhouetteCache } from "./ghostSilhouetteRenderer.js";

export { isCameraPanelOpen, watchCameraPanels };

/**
 * Процессор покадрового анализа позы/лица, автозатвора (800 ms) и захвата снимка.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   onAutoShutterTriggered?: (score: number, mirrorCamera: boolean) => void,
 *   isTimerRunning?: () => boolean,
 *   getSessionToken?: () => number,
 *   getConnectGen?: () => number,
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
  const adapter = options.cameraAdapter || null;
  const smoothing = createSmoothingState();
  const pipeline = createCameraFramePipeline();
  const preRotator = options.preRotateService || (adapter ? null : createVideoPreRotateService());
  const detector = createCameraFrameDetector({
    pipeline,
    preRotator,
    cameraAdapter: adapter,
    getFacingMode: options.getFacingMode,
    faceLandmarkerService: options.faceLandmarkerService
  });
  const gates = createCameraFrameGates({
    ...options,
    cameraAdapter: adapter,
    faceLandmarkerService: detector.getFaceLandmarkerService() || undefined
  });

  let lastScore = 0;
  let lastVideoAspect = 0.75;
  const feedback = createCameraFrameFeedback();
  /** @type {import("../core/types.js").PoseEvaluation | null} */
  let lastPoseEval = null;
  let activeEngineProfile = normalizeEngineProfile(getState().settings.engineProfile);
  const paletteCache = createCoatingPaletteCache();
  const overlayGuard = createOverlayRedrawGuard();

  const shotCaptureOptions = {
    cameraAdapter: adapter,
    getSessionToken: options.getSessionToken,
    getConnectGen: options.getConnectGen,
    getBreakdownContext: () =>
      buildShotBreakdownContext({
        evaluation: lastPoseEval,
        videoAspect: lastVideoAspect,
        faceEvaluation: detector.getLastFaceEvaluation()
      })
  };
  const shotCapture = createCameraShotCapture(
    cameraView,
    () => detector.getUserLandmarks(),
    shotCaptureOptions
  );

  const clearOverlay = () => {
    overlayGuard.reset();
    clearCameraOverlayCanvas(cameraView.overlayCanvas);
  };

  /** @param {boolean} [resetLock] */
  function clearDetectionState(resetLock = true) {
    [lastPoseEval, lastScore] = [null, 0];
    feedback.reset(true);
    detector.reset();
    pipeline.resetDetection(resetLock);
    gates.clearDetection(resetLock);
    if (resetLock) preRotator?.reset();
    adapter?.resetDetection(resetLock);
    clearOverlay();
  }

  function resetForSession() {
    lastPoseEval = null;
    feedback.reset(true);
    paletteCache.reset();
    overlayGuard.reset();
    detector.reset();
    lastScore = 0;
    smoothing.initialized = false;
    pipeline.resetAll();
    gates.resetForSession();
    preRotator?.dispose();
    adapter?.resetDetection(true);
    clearGhostSilhouetteCache();
  }

  /** @param {number} dtMs @param {number} now @param {boolean} streamReady @param {boolean} mirrorCamera */
  function processFrame(dtMs, now, streamReady, mirrorCamera) {
    const st = getState();
    activeEngineProfile = syncFrameProcessorEngineProfile({
      nextProfile: normalizeEngineProfile(st.settings.engineProfile),
      activeEngineProfile,
      pipeline,
      gates,
      adapter
    });
    const [v, c] = [cameraView.video, cameraView.overlayCanvas];
    const dims = adapter
      ? adapter.getFrameDims()
      : { width: v.videoWidth, height: v.videoHeight, aspect: 0 };
    if (syncOverlayCanvasSize(dims, c)) overlayGuard.reset();

    const ref = st.activeReference;
    const isTimerRunning = Boolean(options.isTimerRunning?.());
    const trackingMode = resolvePoseTrackingMode(ref);
    const videoAspect =
      dims.aspect > 0 ? dims.aspect : dims.height > 0 ? dims.width / dims.height : 1;
    lastVideoAspect = videoAspect;
    const telemetryFlags = resolveNativeTelemetryFlags({
      engineProfile: activeEngineProfile,
      trackingMode,
      ref,
      lastScore,
      threshold: st.settings.threshold,
      captureMode: st.settings.captureMode,
      shootingRole: st.settings.shootingRole,
      isTimerRunning,
      cooldownMs: st.runtime.shutterCooldownMs
    });
    const detectInput = {
      video: v,
      ref,
      now,
      videoAspect,
      engineProfile: activeEngineProfile,
      wantAuxFace: telemetryFlags.wantAuxFace,
      wantSharpness: telemetryFlags.wantSharpness
    };
    const det = detector.detectFrame(detectInput);
    if (Boolean(/** @type {{ stale?: boolean }} */ (det).stale)) {
      applyStaleTelemetryReset({ stale: true, runtime: st.runtime, pipeline, gates, feedback });
      lastScore = 0;
      lastPoseEval = null;
    }

    const ctx = c.getContext("2d");
    if (!ctx || !streamReady) return;

    const prevCooldownMs = st.runtime.shutterCooldownMs;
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

    const overlayInput = {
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
    };
    if (
      adapter?.kind !== "native" ||
      !overlayGuard.shouldSkip({ ...overlayInput, fresh: det.fresh })
    ) {
      renderCameraFrameOverlay(overlayInput);
    }

    if (decision.mode === "silhouette" || decision.mode === "waiting") {
      applyNonTrackingCameraFrame({
        cameraView,
        feedback,
        gates,
        state: st,
        decision,
        mirrorCamera
      });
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

    const { speechBlocked, activeSpeech } = prepareCameraFrameFeedbackSpeech({
      cameraView,
      feedback,
      gates,
      state: st,
      decision,
      det,
      gate,
      qGate,
      faceResult,
      gazeResult,
      gateBlocked,
      pitchSnapshot,
      video: v,
      now,
      isTimerRunning,
      engineProfile: activeEngineProfile,
      mirrorCamera
    });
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
      overlayGuard.reset();
      detector.dispose();
      gates.dispose();
      preRotator?.dispose();
      clearGhostSilhouetteCache();
    }
  };
}
