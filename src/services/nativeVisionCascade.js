/**
 * Нативный асинхронный драйвер статичного IMAGE-каскада поз (`PozyNativeVision`, Шаг 4 v1.5).
 * Переиспользует `src/core/*` (`AI-35`/`BUG-69`/`AI-43`/`orientationSweepLogic`) и `attachWorldLandmarks`.
 */
import {
  HEAVY_MODEL_LOAD_TIMEOUT_MS,
  IMAGE_PREPROCESS_PAD_RATIO,
  TOTAL_LANDMARKS
} from "../core/constants.js";
import {
  mergeFlipTtaLandmarks,
  mergeFlipTtaWorldLandmarks,
  shouldRunFlipTta,
  unflipLandmarks,
  unflipWorldLandmarks
} from "../core/flipTtaLogic.js";
import { remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import {
  SWEEP_FALLBACK_ANGLES,
  isForeshortenedStaticPose,
  isPoseValidForStaticImage,
  scoreSweepCandidate,
  selectBestSweepCandidate,
  unrotateLandmarks,
  unrotateWorldLandmarks
} from "../core/orientationSweepLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";
import { attachWorldLandmarks, getWorldLandmarksForPose } from "./mediapipeService.js";
import {
  closeNativeVisionSession,
  decodeVisionFlatLandmarks,
  openNativeVisionSession,
  probeNativeBorderCrop
} from "./nativeVisionBridge.js";

const EARLY_ACCEPT_MIN_VISIBILITY = 0.65;
const EARLY_ACCEPT_MIN_JOINTS = 7;

/**
 * Каскад статичной детекции позы через `PozyNativeVision` (`Lite -> Heavy + Flip TTA -> Padded -> Sweep`).
 * `heavyMissing: true` не вызывает `onTimeout`, тогда как реальный локальный `timedOut: true` вызывает `onTimeout`.
 * @param {HTMLImageElement} img
 * @param {import("./mediapipeImageService.js").DetectPoseOnImageOptions} [options]
 * @returns {Promise<import("../core/types.js").JointPoint[] | null>}
 */
export async function detectPoseOnImageNative(img, options = {}) {
  const forceHeavy = Boolean(options?.forceHeavy);
  const enableFlipTta = options?.enableFlipTta !== false;
  const borderCrop = probeNativeBorderCrop(img);
  const cropRect = borderCrop
    ? { sx: borderCrop.normX, sy: borderCrop.normY, sw: borderCrop.normW, sh: borderCrop.normH }
    : null;
  const session = await openNativeVisionSession(img);
  if (!session) return null;

  const aspect = borderCrop
    ? (borderCrop.normW * session.width) / Math.max(1, borderCrop.normH * session.height)
    : session.width / Math.max(1, session.height);
  const ttaOpts = { force: forceHeavy, aspect };
  let [heavyAvailable, heavyTimedOut] = [true, false];
  /** @type {{ candidate: import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate | null }} */
  const base = { candidate: null };

  /** @param {import("../core/types.js").JointPoint[] | null} pose */
  const finalize = (pose) =>
    pose && borderCrop
      ? attachWorldLandmarks(
          remapCroppedLandmarks(pose, borderCrop),
          getWorldLandmarksForPose(pose)
        )
      : pose;

  /** @param {{ anatomyValid?: boolean, landmarks?: import("../core/types.js").JointPoint[] } | null} c */
  const okFb = (c) =>
    Boolean(c && (c.anatomyValid || isForeshortenedStaticPose(c.landmarks, aspect)));

  const pickBestBase = () => {
    const best = base.candidate ? selectBestSweepCandidate([base.candidate], aspect) : null;
    return best && okFb(best) ? finalize(best.landmarks) : null;
  };

  /** @param {import("../core/types.js").JointPoint[] | null} pose */
  const acceptOrKeep = (pose) => {
    if (!pose) return null;
    if (isPoseValidForStaticImage(pose, aspect)) return pose;
    const next = {
      angleDeg: /** @type {const} */ (0),
      shadowBoosted: false,
      landmarks: pose,
      worldLandmarks: getWorldLandmarksForPose(pose)
    };
    base.candidate = base.candidate
      ? selectBestSweepCandidate([base.candidate, next], aspect)
      : next;
    return null;
  };

  /** @param {{ model: "lite" | "heavy", rotationDeg?: 0 | 90 | 180 | 270, flipHorizontal?: boolean, padRatio?: number, shadowBoost?: boolean, triggerBackgroundHeavyDownload?: boolean, timeoutMs?: number }} stepOpts */
  const callStep = async (stepOpts) => {
    const res = await session.plugin.detectPoseStep?.({
      sessionId: session.sessionId,
      ...(cropRect ? { cropRect } : {}),
      ...stepOpts
    });
    if (stepOpts.model === "heavy") {
      if (res?.heavyMissing) heavyAvailable = false;
      else if (res?.timedOut) {
        heavyAvailable = false;
        if (!heavyTimedOut) {
          heavyTimedOut = true;
          options?.onTimeout?.();
        }
      }
    }
    return res || null;
  };

  /** @param {Awaited<ReturnType<typeof callStep>>} res @param {number} [padRatio] */
  const decodePose = (res, padRatio = 0) => {
    if (!res?.ok) return null;
    const raw2d = decodeVisionFlatLandmarks(res.landmarksFlat, TOTAL_LANDMARKS);
    if (!raw2d) return null;
    const mapped = padRatio > 0 ? remapPaddedLandmarks(raw2d, padRatio, null) : raw2d;
    return attachWorldLandmarks(
      mapped,
      decodeVisionFlatLandmarks(res.worldLandmarksFlat, TOTAL_LANDMARKS)
    );
  };

  /** @param {"lite" | "heavy"} model @param {import("../core/types.js").JointPoint[] | null} origPose @param {{ rotationDeg?: 0 | 90 | 180 | 270, padRatio?: number, shadowBoost?: boolean }} params */
  const runFlipTtaPass = async (model, origPose, params) => {
    const res = await callStep({ ...params, model, flipHorizontal: true });
    const raw2d = res?.ok ? decodeVisionFlatLandmarks(res.landmarksFlat, TOTAL_LANDMARKS) : null;
    if (!raw2d) return origPose;
    let u2d = unflipLandmarks(raw2d);
    if (params.padRatio) u2d = remapPaddedLandmarks(u2d, params.padRatio, null);
    const angle = params.rotationDeg || 0;
    if (angle !== 0) u2d = unrotateLandmarks(u2d, angle);
    let u3d = unflipWorldLandmarks(
      decodeVisionFlatLandmarks(res?.worldLandmarksFlat, TOTAL_LANDMARKS)
    );
    if (angle !== 0 && u3d) u3d = unrotateWorldLandmarks(u3d, angle);
    const merged = mergeFlipTtaLandmarks(origPose, u2d, aspect);
    if (!merged.landmarks) return origPose;
    const origW = getWorldLandmarksForPose(origPose);
    const nextW =
      merged.source === "orig"
        ? origW
        : merged.source === "flipped"
          ? u3d
          : mergeFlipTtaWorldLandmarks(origW, u3d, merged.outlierJoints);
    return attachWorldLandmarks(merged.landmarks, nextW);
  };

  /** @param {{ rotationDeg?: 0 | 90 | 180 | 270, padRatio?: number }} params @param {boolean} reqOrig */
  const runHeavyPass = async (params, reqOrig) => {
    if (!heavyAvailable) return null;
    const res = await callStep({
      ...params,
      model: "heavy",
      triggerBackgroundHeavyDownload: true,
      timeoutMs: HEAVY_MODEL_LOAD_TIMEOUT_MS
    });
    if (!heavyAvailable) return null;
    let pose = decodePose(res, params.padRatio || 0);
    if (enableFlipTta && (!reqOrig || pose) && shouldRunFlipTta(pose, ttaOpts)) {
      pose = await runFlipTtaPass("heavy", pose, params);
    }
    return acceptOrKeep(pose);
  };

  /** @param {"lite" | "heavy"} model */
  const runOrientationSweep = async (model) => {
    /** @type {(import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate)[]} */
    const candidates = base.candidate ? [base.candidate] : [];
    /** @param {0 | 90 | 180 | 270} angleDeg @param {boolean} shadowBoost */
    const tryStep = async (angleDeg, shadowBoost) => {
      if (model === "heavy" && !heavyAvailable) return null;
      const res = await callStep({ model, rotationDeg: angleDeg, shadowBoost });
      const lms = res?.ok ? decodeVisionFlatLandmarks(res.landmarksFlat, TOTAL_LANDMARKS) : null;
      if (!lms) return null;
      const scored = scoreSweepCandidate(
        {
          angleDeg,
          shadowBoosted: shadowBoost,
          landmarks: lms,
          worldLandmarks: decodeVisionFlatLandmarks(res?.worldLandmarksFlat, TOTAL_LANDMARKS)
        },
        aspect
      );
      if (scored) candidates.push(scored);
      return scored;
    };

    const b0 = await tryStep(0, true);
    if (
      b0?.anatomyValid &&
      b0.meanVisibility >= EARLY_ACCEPT_MIN_VISIBILITY &&
      b0.activeJoints >= EARLY_ACCEPT_MIN_JOINTS
    ) {
      return b0;
    }
    for (const angle of SWEEP_FALLBACK_ANGLES) await tryStep(angle, false);
    const validUnboosted = selectBestSweepCandidate(candidates, aspect);
    if (validUnboosted?.anatomyValid) return validUnboosted;
    for (const angle of SWEEP_FALLBACK_ANGLES) await tryStep(angle, true);
    const best = selectBestSweepCandidate(candidates, aspect);
    return best && okFb(best) ? best : null;
  };

  try {
    if (!forceHeavy) {
      const validLite = acceptOrKeep(decodePose(await callStep({ model: "lite", rotationDeg: 0 })));
      if (validLite) return finalize(validLite);
    }
    const validHeavy = await runHeavyPass({ rotationDeg: 0 }, false);
    if (validHeavy) return finalize(validHeavy);
    if (heavyTimedOut) return pickBestBase();

    const paddedPose = heavyAvailable
      ? await runHeavyPass({ rotationDeg: 0, padRatio: IMAGE_PREPROCESS_PAD_RATIO }, true)
      : acceptOrKeep(
          decodePose(
            await callStep({ model: "lite", rotationDeg: 0, padRatio: IMAGE_PREPROCESS_PAD_RATIO }),
            IMAGE_PREPROCESS_PAD_RATIO
          )
        );
    if (paddedPose) return finalize(paddedPose);
    if (heavyTimedOut) return pickBestBase();

    const swept = await runOrientationSweep(heavyAvailable ? "heavy" : "lite");
    if (!swept || !okFb(swept)) return null;
    let pose = attachWorldLandmarks(cloneLandmarks(swept.landmarks), swept.worldLandmarks);
    if (enableFlipTta && heavyAvailable && shouldRunFlipTta(pose, ttaOpts)) {
      pose =
        (await runFlipTtaPass("heavy", pose, {
          rotationDeg: swept.angleDeg,
          shadowBoost: swept.shadowBoosted
        })) || pose;
    }
    return finalize(pose);
  } catch (err) {
    console.warn("Native image pose cascade error:", err);
    return null;
  } finally {
    await closeNativeVisionSession(session.plugin, session.sessionId, session.attemptId);
  }
}
