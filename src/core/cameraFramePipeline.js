import { createAnatomyValidator } from "./anatomyValidator.js";
import { createBodyRatioRetargeter } from "./bodyRatioRetargeting.js";
import { stepAutoShutter } from "./cameraHudLogic.js";
import { transformShotLandmarksForCapture } from "./cameraMirrorLogic.js";
import { resolveEffectiveMirrorRef, transformReferenceLandmarks } from "./overlayTransformLogic.js";
import { createPose3dAnalyzer } from "./pose3dAnalyzer.js";
import { adaptLandmarksToAspect } from "./poseAutoTagger.js";
import { evaluatePose } from "./poseEvaluator.js";
import {
  apply3dAnalysisToEvaluation,
  POSE_HINT_DICTIONARY,
  resolveCameraTrackingState
} from "./poseHints.js";
import { cloneLandmarks } from "./poseMath.js";
import { createSubjectLock } from "./subjectLock.js";
import { computeVisibilityMask } from "./visibilityMasking.js";

/**
 * @typedef {"free" | "waiting" | "detected"} FramePipelineMode
 *
 * @typedef {Object} FrameEvaluationInput
 * @property {import("./types.js").PoseReference | null} ref
 * @property {import("./types.js").JointPoint[] | null} userLandmarks
 * @property {import("./types.js").JointPoint[] | null} userWorldLandmarks
 * @property {number} videoAspect
 * @property {boolean} mirrorCamera
 * @property {number} dtMs
 * @property {number} timestamp
 * @property {boolean} streamReady
 * @property {boolean} isTimerRunning
 * @property {import("./types.js").AppSettings} settings
 * @property {import("./types.js").OverlayTransform | null | undefined} overlayTransform
 * @property {import("./types.js").RuntimeStatus} runtime
 *
 * @typedef {Object} FrameEvaluationDecision
 * @property {FramePipelineMode} mode
 * @property {import("./types.js").CameraTrackingState} trackingState
 * @property {number} score
 * @property {string} hint
 * @property {import("./types.js").PoseHintId | ""} hintId
 * @property {number} holdMs
 * @property {number} cooldownMs
 * @property {boolean} shouldShoot
 * @property {boolean} shouldSpeak
 * @property {boolean} shouldPingProximity
 * @property {boolean} shouldResetProximity
 * @property {import("./types.js").JointPoint[] | null} refLms
 * @property {import("./types.js").PoseEvaluation | null} evaluation
 *
 * @typedef {Object} ShotRecordInput
 * @property {import("./types.js").PoseReference | null} activeRef
 * @property {boolean} mirrorRefSetting
 * @property {boolean | undefined} overlayFlipX
 * @property {import("./types.js").JointPoint[] | null} userLandmarks
 * @property {boolean} mirrorCamera
 * @property {number} score
 * @property {{ imageBlob: Blob | null, imageUrl: string, imageDataUrl?: string }} frame
 * @property {number} [now]
 * @property {string} [randomSuffix]
 */

/**
 * Собирает объект CapturedShot из захваченного кадра и снимка состояния позы.
 * Поддерживает свободную съёмку без активного эталона (`referenceId: ""`, `score: 0`).
 * @param {ShotRecordInput} input
 * @returns {import("./types.js").CapturedShot}
 */
export function buildCapturedShotRecord(input) {
  const {
    activeRef,
    mirrorRefSetting,
    overlayFlipX,
    userLandmarks,
    mirrorCamera,
    score,
    frame,
    now = Date.now(),
    randomSuffix = Math.random().toString(36).slice(2, 6)
  } = input;

  const mirrorRef = Boolean(
    activeRef && resolveEffectiveMirrorRef(mirrorRefSetting, Boolean(overlayFlipX))
  );
  const refLms = activeRef
    ? cloneLandmarks(transformReferenceLandmarks(activeRef.landmarks, mirrorRef))
    : null;
  const capturedUserLms = transformShotLandmarksForCapture(userLandmarks, mirrorCamera);

  return {
    id: `shot-${now}-${randomSuffix}`,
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
    createdAt: now
  };
}

const PARKTRONIC_MIN_PRESENCE_FRAMES = 4;
const PARKTRONIC_MIN_PRESENCE_MS = 240;

/**
 * Создаёт DOM-free конвейер обработки кадра камеры:
 * Subject Lock, анатомический валидатор, 3D/Back-View анализ, оценку позы и шаг автозатвора.
 */
export function createCameraFramePipeline() {
  const subjectLock = createSubjectLock();
  const anatomyValidator = createAnatomyValidator();
  const pose3dAnalyzer = createPose3dAnalyzer();
  const bodyRatioRetargeter = createBodyRatioRetargeter();
  let presenceFrames = 0;
  let presenceMs = 0;

  /**
   * Отбирает и валидирует позу основного субъекта; worldLandmarks резолвятся по сырому ключу лока.
   * @param {import("./types.js").JointPoint[][]} candidates
   * @param {number} timestamp
   * @param {number} videoAspect
   * @param {(pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null} resolveWorldLandmarks
   * @returns {{
   *   userLandmarks: import("./types.js").JointPoint[] | null,
   *   userWorldLandmarks: import("./types.js").JointPoint[] | null
   * }}
   */
  function selectValidatedPose(candidates, timestamp, videoAspect, resolveWorldLandmarks) {
    const locked = subjectLock.select(candidates, timestamp);
    const userLandmarks = anatomyValidator.filter(locked, timestamp, videoAspect);
    const userWorldLandmarks = userLandmarks ? resolveWorldLandmarks(locked) : null;
    if (!subjectLock.isLocked()) {
      pose3dAnalyzer.reset();
      bodyRatioRetargeter.reset();
    }
    return { userLandmarks, userWorldLandmarks };
  }

  /**
   * Рассчитывает итоговое решение по текущему кадру (режимы `free`, `waiting`, `detected`).
   * @param {FrameEvaluationInput} input
   * @returns {FrameEvaluationDecision}
   */
  function evaluateFrame(input) {
    const {
      ref,
      userLandmarks,
      userWorldLandmarks,
      videoAspect,
      mirrorCamera,
      dtMs,
      timestamp,
      streamReady,
      isTimerRunning,
      settings,
      overlayTransform,
      runtime
    } = input;

    if (!ref) {
      presenceFrames = 0;
      presenceMs = 0;
      bodyRatioRetargeter.reset();
      return {
        mode: "free",
        trackingState: "free",
        score: 0,
        hint: "",
        hintId: "",
        holdMs: 0,
        cooldownMs: Math.max(0, runtime.shutterCooldownMs - dtMs),
        shouldShoot: false,
        shouldSpeak: false,
        shouldPingProximity: false,
        shouldResetProximity: true,
        refLms: null,
        evaluation: null
      };
    }

    const effectiveMirrorRef = resolveEffectiveMirrorRef(
      settings.mirrorRef,
      Boolean(overlayTransform?.flipX)
    );
    const refLms = transformReferenceLandmarks(ref.landmarks, effectiveMirrorRef);

    if (!userLandmarks) {
      const hadStablePresence =
        presenceFrames >= PARKTRONIC_MIN_PRESENCE_FRAMES &&
        presenceMs >= PARKTRONIC_MIN_PRESENCE_MS;
      presenceFrames = 0;
      presenceMs = 0;
      bodyRatioRetargeter.reset();
      const resetStep = stepAutoShutter(
        { holdMs: runtime.holdMs, cooldownMs: runtime.shutterCooldownMs },
        {
          dtMs,
          hasPose: false,
          score: 0,
          threshold: settings.threshold,
          isRecording: runtime.isRecordingPose,
          cameraReady: streamReady
        }
      );
      return {
        mode: "waiting",
        trackingState: "waiting",
        score: 0,
        hint: POSE_HINT_DICTIONARY.enter_frame.text,
        hintId: "enter_frame",
        holdMs: resetStep.holdMs,
        cooldownMs: resetStep.cooldownMs,
        shouldShoot: false,
        shouldSpeak: false,
        shouldPingProximity: false,
        shouldResetProximity: hadStablePresence,
        refLms,
        evaluation: null
      };
    }

    presenceFrames += 1;
    presenceMs += Math.max(0, Math.min(200, Number.isFinite(dtMs) ? dtMs : 0));

    const aspectFit = adaptLandmarksToAspect(refLms, ref.aspect, videoAspect);
    const visibilityMask = computeVisibilityMask(aspectFit.landmarks, { framing: ref.framing });
    const framing = visibilityMask.effectiveFraming;
    const retargetedRefLms = bodyRatioRetargeter.retarget({
      refLandmarks: refLms,
      userLandmarks,
      visibilityMask,
      refAspect: ref.aspect,
      videoAspect,
      refId: ref.id
    }).landmarks;
    const baseEv = evaluatePose(
      userLandmarks,
      retargetedRefLms,
      videoAspect,
      ref.aspect,
      framing,
      settings.threshold,
      visibilityMask
    );
    const analysis3d = pose3dAnalyzer.analyze({
      userLandmarks,
      userWorldLandmarks,
      refWorldLandmarks: ref.worldLandmarks || null,
      refId: ref.id,
      effectiveMirrorRef,
      mirrorCamera,
      framing,
      now: timestamp
    });
    const ev = apply3dAnalysisToEvaluation(
      baseEv,
      analysis3d,
      framing,
      settings.threshold,
      visibilityMask
    );

    const autoEnabled = settings.captureMode !== "manual";
    const shutterStep = stepAutoShutter(
      { holdMs: runtime.holdMs, cooldownMs: runtime.shutterCooldownMs },
      {
        dtMs,
        hasPose: autoEnabled,
        score: ev.totalScore,
        threshold: settings.threshold,
        isRecording: runtime.isRecordingPose || isTimerRunning,
        cameraReady: streamReady
      }
    );
    const holdMs = autoEnabled ? shutterStep.holdMs : 0;
    const cooldownMs = shutterStep.cooldownMs;
    const shouldShoot = autoEnabled && shutterStep.shouldShoot;

    const trackingState = resolveCameraTrackingState({
      hasPose: true,
      hasPerson: true,
      score: ev.totalScore,
      threshold: settings.threshold
    });
    const locked = trackingState === "locked";
    const hint = locked
      ? cooldownMs > 0
        ? "Снимок сохранён!"
        : POSE_HINT_DICTIONARY.hold.text
      : ev.worstHint;
    const shouldSpeak = !locked && !runtime.isRecordingPose && !isTimerRunning && cooldownMs <= 0;

    const shouldPingProximity =
      presenceFrames >= PARKTRONIC_MIN_PRESENCE_FRAMES && presenceMs >= PARKTRONIC_MIN_PRESENCE_MS;

    return {
      mode: "detected",
      trackingState,
      score: ev.totalScore,
      hint,
      hintId: ev.hintId,
      holdMs,
      cooldownMs,
      shouldShoot,
      shouldSpeak,
      shouldPingProximity,
      shouldResetProximity: false,
      refLms: retargetedRefLms,
      evaluation: ev
    };
  }

  /**
   * Сбрасывает 3D-анализатор и ретаргетер; при `resetLock = true` также Subject Lock и валидатор.
   * @param {boolean} [resetLock]
   */
  function resetDetection(resetLock = true) {
    presenceFrames = 0;
    presenceMs = 0;
    pose3dAnalyzer.reset();
    bodyRatioRetargeter.reset();
    if (resetLock) {
      subjectLock.reset();
      anatomyValidator.reset();
    }
  }

  /** Полностью сбрасывает состояние конвейера (при выходе со сцены или перезапуске сессии). */
  function resetAll() {
    presenceFrames = 0;
    presenceMs = 0;
    subjectLock.reset();
    anatomyValidator.reset();
    pose3dAnalyzer.reset();
    bodyRatioRetargeter.reset();
  }

  return {
    selectValidatedPose,
    evaluateFrame,
    resetDetection,
    resetAll
  };
}
