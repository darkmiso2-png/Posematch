import {
  HEAVY_MODEL_URL,
  IMAGE_POSE_CONFIDENCE,
  IMAGE_PREPROCESS_PAD_RATIO,
  MODEL_URL
} from "../core/constants.js";
import { CUTOUT_MIN_COVERAGE, computeMaskCoverage } from "../core/cutoutMaskLogic.js";
import {
  mergeFlipTtaLandmarks,
  mergeFlipTtaWorldLandmarks,
  shouldRunFlipTta,
  unflipLandmarks,
  unflipWorldLandmarks
} from "../core/flipTtaLogic.js";
import { remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import {
  isForeshortenedStaticPose,
  isPoseValidForStaticImage,
  selectBestSweepCandidate,
  unrotateLandmarks,
  unrotateWorldLandmarks
} from "../core/orientationSweepLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";
import {
  buildHorizontallyFlippedCanvas,
  buildPreprocessedPaddedCanvas,
  buildRotatedPreprocessedCanvas,
  prepareBorderCroppedSource,
  releaseCanvas,
  runOrientationSweepFallback
} from "./imagePreprocessService.js";
import { closeLandmarkerSafe, withLoadTimeout } from "./mediapipeLoadTimeout.js";
import { getImagePoseOptions } from "./mediapipeOpQueue.js";

/**
 * @typedef {import("@mediapipe/tasks-vision").PoseLandmarker} PoseLandmarker
 * @typedef {Awaited<ReturnType<typeof import("@mediapipe/tasks-vision").FilesetResolver.forVisionTasks>>} VisionFileset
 * @typedef {Omit<Parameters<typeof import("@mediapipe/tasks-vision").PoseLandmarker.createFromOptions>[1], "baseOptions">} CreateOpts
 * @typedef {import("../core/types.js").JointPoint} JointPoint
 * @typedef {{ forceHeavy?: boolean, enableFlipTta?: boolean }} DetectPoseOnImageOptions
 * @typedef {{ inst: PoseLandmarker | null, promise: Promise<PoseLandmarker | null> | null, url: string, seg: boolean }} ImageSlot
 * @typedef {{ videoState: ReturnType<import("./mediapipeOpQueue.js").createMediapipeVideoState>, getVideoLandmarker: () => PoseLandmarker | null, getVisionFileset: () => Promise<VisionFileset>, createLandmarkerWithDelegateFallback: (v: VisionFileset, o: CreateOpts, u: string, w: string) => Promise<{ instance: PoseLandmarker, delegate: "gpu" | "cpu" }>, attachWorldLandmarks: (p: JointPoint[], r: JointPoint[] | null | undefined) => JointPoint[], getWorldLandmarksForPose: (p: JointPoint[] | null | undefined) => JointPoint[] | null }} MediapipeImageServiceDeps
 */

/** @param {{ close?: () => void } | null | undefined} x */
const safeClose = (x) => {
  void closeLandmarkerSafe(x);
};

/**
 * Создаёт сервис статичной IMAGE-детекции и сегментации поз (AI-33, AI-35, BUG-69, AI-44, AI-43).
 * @param {MediapipeImageServiceDeps} deps
 */
export function createMediapipeImageService(deps) {
  const { videoState, attachWorldLandmarks, getWorldLandmarksForPose } = deps;
  /** @type {{ heavy: ImageSlot, cutout: ImageSlot }} */
  const slots = {
    heavy: { inst: null, promise: null, url: HEAVY_MODEL_URL, seg: false },
    cutout: { inst: null, promise: null, url: MODEL_URL, seg: true }
  };

  /** @param {"heavy" | "cutout"} key @returns {Promise<PoseLandmarker | null>} */
  function getImageSlotLandmarker(key) {
    const s = slots[key];
    if (s.inst) return Promise.resolve(s.inst);
    if (!s.promise) {
      s.promise = deps
        .getVisionFileset()
        .then((v) =>
          deps.createLandmarkerWithDelegateFallback(
            v,
            getImagePoseOptions(IMAGE_POSE_CONFIDENCE, s.seg),
            s.url,
            "Image GPU delegate fallback to CPU:"
          )
        )
        .then(({ instance }) => (s.inst = instance))
        .catch((err) => {
          console.warn(`${key} PoseLandmarker load error:`, err);
          s.promise = null;
          return (s.inst = null);
        });
    }
    return withLoadTimeout(s.promise, 0);
  }

  /** @param {HTMLImageElement | HTMLCanvasElement} imageSource */
  async function segmentPersonMaskOnImage(imageSource) {
    if (!imageSource) return null;
    try {
      const seg = await getImageSlotLandmarker("cutout");
      if (!seg) return null;
      const res = seg.detect(imageSource);
      const masks = res?.segmentationMasks;
      try {
        const p = Array.isArray(masks) ? masks[0] : null;
        if (!p || typeof p.getAsFloat32Array !== "function" || !p.width || !p.height) return null;
        const raw = p.getAsFloat32Array();
        if (!raw || raw.length < p.width * p.height) return null;
        const data = new Float32Array(raw);
        const coverage = computeMaskCoverage(data);
        return coverage >= CUTOUT_MIN_COVERAGE
          ? { width: p.width, height: p.height, data, coverage }
          : null;
      } finally {
        if (Array.isArray(masks)) masks.forEach(safeClose);
        safeClose(res);
      }
    } catch (err) {
      console.warn("Cutout segmentation error:", err);
      return null;
    }
  }

  /** @param {HTMLImageElement | HTMLCanvasElement} img */
  async function detectWithLiteImage(img) {
    if (!deps.getVideoLandmarker()) return null;
    return videoState.enqueueOp(async () => {
      const active = deps.getVideoLandmarker();
      if (!active) return null;
      try {
        await active.setOptions(getImagePoseOptions(IMAGE_POSE_CONFIDENCE));
        const res = active.detect(img);
        return res?.landmarks?.length
          ? attachWorldLandmarks(cloneLandmarks(res.landmarks[0]), res.worldLandmarks?.[0])
          : null;
      } catch (err) {
        console.warn("Lite image pose detection error:", err);
        return null;
      } finally {
        await videoState.restoreVideoMode(active);
      }
    });
  }

  /** @param {PoseLandmarker} heavy @param {HTMLImageElement | HTMLCanvasElement} source */
  const detectHeavyQueued = (heavy, source) =>
    videoState.enqueueOp(async () => heavy.detect(source));

  /** @param {{ landmarks?: JointPoint[][], worldLandmarks?: JointPoint[][] } | null | undefined} res @param {import("../core/poseMath.js").PaddedCanvasLayout | null} [layout] */
  function extractPose(res, layout = null) {
    if (!res?.landmarks?.length) return null;
    const cloned = cloneLandmarks(res.landmarks[0]);
    const mapped = layout
      ? remapPaddedLandmarks(cloned, IMAGE_PREPROCESS_PAD_RATIO, layout)
      : cloned;
    return attachWorldLandmarks(mapped, res.worldLandmarks?.[0]);
  }

  /** @param {PoseLandmarker} heavy @param {HTMLImageElement | HTMLCanvasElement} source @param {JointPoint[] | null} origPose @param {number} aspect @param {import("../core/poseMath.js").PaddedCanvasLayout | null} layout @param {import("../core/engineTypes.js").SweepAngleDeg} [angleDeg] */
  async function runFlipTtaPass(heavy, source, origPose, aspect, layout, angleDeg = 0) {
    const flipped = buildHorizontallyFlippedCanvas(source);
    if (!flipped) return origPose;
    try {
      const res = await detectHeavyQueued(heavy, flipped);
      if (!res?.landmarks?.length) return origPose;
      let u2d = unflipLandmarks(res.landmarks[0]);
      if (layout) u2d = remapPaddedLandmarks(u2d, IMAGE_PREPROCESS_PAD_RATIO, layout);
      if (angleDeg !== 0) u2d = unrotateLandmarks(u2d, angleDeg);
      let u3d = unflipWorldLandmarks(res.worldLandmarks?.[0]);
      if (angleDeg !== 0) u3d = unrotateWorldLandmarks(u3d, angleDeg);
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
    } finally {
      releaseCanvas(flipped);
    }
  }

  /**
   * Каскад статичной детекции: AI-44 + AI-35 -> Lite fast-path -> Heavy (+ Flip TTA) -> Padded -> AI-33/BUG-69.
   * @param {HTMLImageElement} img
   * @param {DetectPoseOnImageOptions} [options]
   * @returns {Promise<JointPoint[] | null>}
   */
  async function detectPoseOnImage(img, options = {}) {
    const forceHeavy = Boolean(options?.forceHeavy);
    const enableFlipTta = options?.enableFlipTta !== false;
    const prepared = prepareBorderCroppedSource(img);
    /** @param {JointPoint[] | null} pose */
    const finalize = (pose) =>
      pose && prepared.crop
        ? attachWorldLandmarks(
            remapCroppedLandmarks(pose, prepared.crop),
            getWorldLandmarksForPose(pose)
          )
        : pose;
    try {
      const { source: src, aspect } = prepared;
      /** @type {{ candidate: import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate | null }} */
      const base = { candidate: null };
      /** @param {JointPoint[] | null} pose */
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
      /** @param {PoseLandmarker} heavy @param {HTMLImageElement | HTMLCanvasElement} s @param {import("../core/poseMath.js").PaddedCanvasLayout | null} layout @param {boolean} reqOrig */
      const runHeavy = async (heavy, s, layout, reqOrig) => {
        let p = extractPose(await detectHeavyQueued(heavy, s), layout);
        if (
          enableFlipTta &&
          (!reqOrig || p) &&
          shouldRunFlipTta(p, { force: forceHeavy, aspect })
        ) {
          p = await runFlipTtaPass(heavy, s, p, aspect, layout);
        }
        return acceptOrKeep(p);
      };

      if (!forceHeavy) {
        const validLite = acceptOrKeep(await detectWithLiteImage(src));
        if (validLite) return finalize(validLite);
      }
      const okFb = (/** @type {{ anatomyValid?: boolean, landmarks?: any } | null} */ c) =>
        Boolean(c && (c.anatomyValid || isForeshortenedStaticPose(c.landmarks, aspect)));
      // Загрузка Heavy выполняется ВНЕ videoState.enqueueOp (не блокирует VIDEO-цикл)
      const heavy = await getImageSlotLandmarker("heavy");
      if (!heavy) {
        const bestBase = base.candidate ? selectBestSweepCandidate([base.candidate], aspect) : null;
        return bestBase && okFb(bestBase) ? finalize(bestBase.landmarks) : null;
      }
      const validHeavy = await runHeavy(heavy, src, null, false);
      if (validHeavy) return finalize(validHeavy);

      const prep = buildPreprocessedPaddedCanvas(src);
      if (prep) {
        try {
          const validPadded = await runHeavy(heavy, prep.canvas, prep.layout, true);
          if (validPadded) return finalize(validPadded);
        } finally {
          releaseCanvas(prep.canvas);
        }
      }

      const swept = await videoState.enqueueOp(async () =>
        runOrientationSweepFallback(src, (c) => heavy.detect(c), base.candidate)
      );
      if (!swept || !okFb(swept)) return null;
      let pose = attachWorldLandmarks(cloneLandmarks(swept.landmarks), swept.worldLandmarks);
      if (enableFlipTta && shouldRunFlipTta(pose, { force: forceHeavy, aspect })) {
        const rot = buildRotatedPreprocessedCanvas(src, swept.angleDeg, {
          shadowBoost: swept.shadowBoosted
        });
        if (rot) {
          try {
            pose = (await runFlipTtaPass(heavy, rot, pose, aspect, null, swept.angleDeg)) || pose;
          } finally {
            releaseCanvas(rot);
          }
        }
      }
      return finalize(pose);
    } catch (err) {
      console.warn("Image pose cascade error:", err);
      return null;
    } finally {
      prepared.cleanup();
    }
  }

  return { segmentPersonMaskOnImage, detectPoseOnImage };
}
