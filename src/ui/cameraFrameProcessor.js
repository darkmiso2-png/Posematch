import { createAnatomyValidator } from "../core/anatomyValidator.js";
import { stepAutoShutter } from "../core/cameraHudLogic.js";
import { transformShotLandmarksForCapture } from "../core/cameraMirrorLogic.js";
import { VOICE_COOLDOWN_MS } from "../core/constants.js";
import {
  resolveEffectiveMirrorRef,
  transformReferenceLandmarks
} from "../core/overlayTransformLogic.js";
import { createSmoothingState } from "../core/poseAlignment.js";
import { createPose3dAnalyzer } from "../core/pose3dAnalyzer.js";
import { evaluatePose } from "../core/poseEvaluator.js";
import {
  apply3dAnalysisToEvaluation,
  POSE_HINT_DICTIONARY,
  resolveCameraTrackingState
} from "../core/poseHints.js";
import { cloneLandmarks } from "../core/poseMath.js";
import { createSubjectLock } from "../core/subjectLock.js";
import { AudioFX } from "../services/audioFx.js";
import { speakRussianHint } from "../services/audioVoiceService.js";
import { detectPosesOnVideo, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { captureVideoFrameBlob } from "../services/shotMediaService.js";
import { addCapturedShot, getState } from "../state/store.js";
import { drawStageOverlay } from "./overlayRenderer.js";

/**
 * Процессор покадрового анализа позы, автозатвора (800 ms) и захвата снимка.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {{
 *   onAutoShutterTriggered?: (score: number, mirrorCamera: boolean) => void,
 *   isTimerRunning?: () => boolean
 * }} [options]
 */
export function createCameraFrameProcessor(cameraView, options = {}) {
  const smoothing = createSmoothingState();
  const subjectLock = createSubjectLock();
  const anatomyValidator = createAnatomyValidator();
  const pose3dAnalyzer = createPose3dAnalyzer();
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userLandmarks = null;
  /** @type {import("../core/types.js").JointPoint[] | null} */
  let userWorldLandmarks = null;
  let lastVideoTime = -1;
  let lastTimestamp = 0;
  let lastScore = 0;
  let isCapturing = false;

  function clearOverlay() {
    const c = cameraView.overlayCanvas;
    const ctx = c.getContext("2d");
    if (ctx && c.width && c.height) {
      ctx.clearRect(0, 0, c.width, c.height);
    }
  }

  /**
   * Сбрасывает текущий кадр детекции; по умолчанию также освобождает Subject Lock.
   * При смене позы в серии (`resetLock = false`) удержание субъекта сохраняется.
   * @param {boolean} [resetLock]
   */
  function clearDetectionState(resetLock = true) {
    userLandmarks = null;
    userWorldLandmarks = null;
    lastVideoTime = -1;
    pose3dAnalyzer.reset();
    if (resetLock) {
      subjectLock.reset();
      anatomyValidator.reset();
    }
    AudioFX.resetProximityGate();
    clearOverlay();
  }

  function resetForSession() {
    userLandmarks = null;
    userWorldLandmarks = null;
    lastVideoTime = -1;
    lastScore = 0;
    smoothing.initialized = false;
    subjectLock.reset();
    anatomyValidator.reset();
    pose3dAnalyzer.reset();
    AudioFX.resetProximityGate();
  }

  /**
   * Асинхронно захватывает текущий кадр видео в Blob + ObjectURL и сохраняет снимок в Store.
   * Поддерживает свободную съёмку без активного эталона (`referenceId: ""`, `score: 0`).
   * @param {number} score
   * @param {boolean} mirrorCamera
   * @param {boolean} [fromGesture]
   * @returns {Promise<boolean>}
   */
  async function takeShot(score, mirrorCamera, fromGesture = true) {
    const st = getState();
    const activeRef = st.activeReference;
    if (isCapturing) return false;

    isCapturing = true;
    try {
      const mirrorRef = Boolean(
        activeRef && resolveEffectiveMirrorRef(st.settings.mirrorRef, st.overlayTransform?.flipX)
      );
      const refLms = activeRef
        ? cloneLandmarks(transformReferenceLandmarks(activeRef.landmarks, mirrorRef))
        : null;
      const capturedUserLms = transformShotLandmarksForCapture(userLandmarks, mirrorCamera);

      const frame = await captureVideoFrameBlob(
        cameraView.video,
        mirrorCamera,
        "image/jpeg",
        0.92,
        st.settings.aspectRatio
      );
      if (!frame) return false;

      AudioFX.shutter(fromGesture);
      cameraView.triggerFlash();

      /** @type {import("../core/types.js").CapturedShot} */
      const shot = {
        id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        referenceId: activeRef ? activeRef.id : "",
        referenceName: activeRef ? activeRef.name : "Свободный кадр",
        referenceImageDataUrl: activeRef ? activeRef.imageDataUrl : "",
        refMirrored: mirrorRef,
        cameraMirrored: mirrorCamera,
        imageBlob: frame.imageBlob,
        imageUrl: frame.imageUrl,
        ...(frame.imageDataUrl ? { imageDataUrl: frame.imageDataUrl } : {}),
        score: activeRef ? score : 0,
        userLandmarks: capturedUserLms,
        refLandmarks: refLms,
        createdAt: Date.now()
      };
      addCapturedShot(shot);
      cameraView.onShotCaptured?.(shot, getState().shots);
      return true;
    } catch (err) {
      console.warn("Failed to capture video frame:", err);
      return false;
    } finally {
      isCapturing = false;
    }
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

    if (v.videoWidth > 0 && v.readyState >= 2 && v.currentTime !== lastVideoTime) {
      lastVideoTime = v.currentTime;
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
      const candidates = detectPosesOnVideo(v, lastTimestamp);
      const locked = subjectLock.select(candidates, lastTimestamp);
      const videoAspect = v.videoHeight > 0 ? v.videoWidth / v.videoHeight : 1;
      userLandmarks = anatomyValidator.filter(locked, lastTimestamp, videoAspect);
      userWorldLandmarks = userLandmarks ? getWorldLandmarksForPose(locked) : null;
      if (!subjectLock.isLocked()) pose3dAnalyzer.reset();
    }

    const ref = st.activeReference;
    const ctx = c.getContext("2d");
    if (!ctx || !streamReady) return;

    // Свободная съёмка (поза не выбрана): без контура, без «Встань в кадр», без парктроника и голоса
    if (!ref) {
      lastScore = 0;
      st.runtime.holdMs = 0;
      st.runtime.shutterCooldownMs = Math.max(0, st.runtime.shutterCooldownMs - dtMs);
      AudioFX.resetProximityGate();
      clearOverlay();
      cameraView.updateHud(0, "", 0, "free");
      return;
    }

    const effectiveMirrorRef = resolveEffectiveMirrorRef(
      st.settings.mirrorRef,
      st.overlayTransform?.flipX
    );
    const refLms = transformReferenceLandmarks(ref.landmarks, effectiveMirrorRef);
    const autoEnabled = st.settings.captureMode !== "manual";
    const styleOpts = {
      overlayStyle: st.settings.overlayStyle,
      overlayOpacity: st.settings.overlayOpacity,
      hasPhotoLayer: Boolean(cameraView.hasActivePhotoOverlay?.()),
      overlayTransform: st.overlayTransform,
      effectiveCameraMirror: mirrorCamera,
      stageWidth: c.clientWidth || c.width,
      stageHeight: c.clientHeight || c.height
    };

    if (userLandmarks) {
      const va = v.videoWidth / v.videoHeight;
      const framing = ref.framing || "full";
      const baseEv = evaluatePose(
        userLandmarks,
        refLms,
        va,
        ref.aspect,
        framing,
        st.settings.threshold
      );
      const analysis3d = pose3dAnalyzer.analyze({
        userLandmarks,
        userWorldLandmarks,
        refWorldLandmarks: ref.worldLandmarks || null,
        refId: ref.id,
        effectiveMirrorRef,
        mirrorCamera,
        framing,
        now: lastTimestamp
      });
      const ev = apply3dAnalysisToEvaluation(baseEv, analysis3d, framing, st.settings.threshold);
      lastScore = ev.totalScore;
      drawStageOverlay(
        ctx,
        c.width,
        c.height,
        userLandmarks,
        refLms,
        ref.aspect,
        st.settings.attachToBody,
        smoothing,
        ev,
        st.settings.threshold,
        styleOpts
      );

      const shutterStep = stepAutoShutter(
        { holdMs: st.runtime.holdMs, cooldownMs: st.runtime.shutterCooldownMs },
        {
          dtMs,
          hasPose: autoEnabled,
          score: ev.totalScore,
          threshold: st.settings.threshold,
          isRecording: st.runtime.isRecordingPose || Boolean(options.isTimerRunning?.()),
          cameraReady: streamReady
        }
      );
      st.runtime.holdMs = autoEnabled ? shutterStep.holdMs : 0;
      st.runtime.shutterCooldownMs = shutterStep.cooldownMs;

      if (autoEnabled && shutterStep.shouldShoot) {
        if (options.onAutoShutterTriggered) {
          options.onAutoShutterTriggered(ev.totalScore, mirrorCamera);
        } else {
          void takeShot(ev.totalScore, mirrorCamera, false);
        }
      }

      const trackingState = resolveCameraTrackingState({
        hasPose: true,
        hasPerson: true,
        score: ev.totalScore,
        threshold: st.settings.threshold
      });
      const locked = trackingState === "locked";
      const hint = locked
        ? st.runtime.shutterCooldownMs > 0
          ? "Снимок сохранён!"
          : POSE_HINT_DICTIONARY.hold.text
        : ev.worstHint;
      cameraView.updateHud(ev.totalScore, hint, st.runtime.holdMs, trackingState);
      AudioFX.proximityPing(ev.totalScore, st.settings.threshold, st.settings.parktronic, false);
      if (
        !locked &&
        !st.runtime.isRecordingPose &&
        !options.isTimerRunning?.() &&
        st.runtime.shutterCooldownMs <= 0
      ) {
        const voiceRes = speakRussianHint(
          ev.worstHint,
          st.settings.voice,
          now,
          VOICE_COOLDOWN_MS,
          ev.hintId
        );
        if (voiceRes.reason === "no_russian_voice") {
          cameraView.notifyMissingRuVoice();
        }
      }
      return;
    }

    // Состояние waiting: поза выбрана, человека нет в кадре
    lastScore = 0;
    const resetStep = stepAutoShutter(
      { holdMs: st.runtime.holdMs, cooldownMs: st.runtime.shutterCooldownMs },
      {
        dtMs,
        hasPose: false,
        score: 0,
        threshold: st.settings.threshold,
        isRecording: st.runtime.isRecordingPose,
        cameraReady: streamReady
      }
    );
    st.runtime.holdMs = resetStep.holdMs;
    st.runtime.shutterCooldownMs = resetStep.cooldownMs;
    AudioFX.resetProximityGate();

    drawStageOverlay(
      ctx,
      c.width,
      c.height,
      null,
      refLms,
      ref.aspect,
      st.settings.attachToBody,
      smoothing,
      null,
      st.settings.threshold,
      styleOpts
    );
    cameraView.updateHud(0, POSE_HINT_DICTIONARY.enter_frame.text, 0, "waiting");
  }

  return {
    processFrame,
    takeShot,
    clearOverlay,
    clearDetectionState,
    resetForSession,
    resetSmoothing: () => {
      smoothing.initialized = false;
    },
    getUserLandmarks: () => userLandmarks,
    getUserWorldLandmarks: () => userWorldLandmarks,
    getLastScore: () => lastScore
  };
}
