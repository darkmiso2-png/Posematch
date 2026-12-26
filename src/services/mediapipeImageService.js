import * as C from "../core/constants.js";
import { CUTOUT_MIN_COVERAGE, computeMaskCoverage } from "../core/cutoutMaskLogic.js";
import * as flip from "../core/flipTtaLogic.js";
import { remapCroppedLandmarks } from "../core/imageBorderCropLogic.js";
import * as sweep from "../core/orientationSweepLogic.js";
import { cloneLandmarks, remapPaddedLandmarks } from "../core/poseMath.js";
import * as prepImage from "./imagePreprocessService.js";
import { closeLandmarkerSafe, withLoadTimeout } from "./mediapipeLoadTimeout.js";
import { getImagePoseOptions } from "./mediapipeOpQueue.js";

/**
 * @typedef {import("@mediapipe/tasks-vision").PoseLandmarker} PoseLandmarker
 * @typedef {Awaited<ReturnType<typeof import("@mediapipe/tasks-vision").FilesetResolver.forVisionTasks>>} VisionFileset
 * @typedef {Omit<Parameters<typeof import("@mediapipe/tasks-vision").PoseLandmarker.createFromOptions>[1], "baseOptions">} CreateOpts
 * @typedef {import("../core/types.js").JointPoint} JointPoint
 * @typedef {{ forceHeavy?: boolean, enableFlipTta?: boolean, onTimeout?: () => void }} DetectPoseOnImageOptions
 * @typedef {{ inst: PoseLandmarker | null, promise: Promise<PoseLandmarker | null> | null, gen?: { timedOut: boolean }, url: string, seg: boolean }} ImageSlot
 * @typedef {{ videoState: ReturnType<import("./mediapipeOpQueue.js").createMediapipeVideoState>, getVideoLandmarker: () => PoseLandmarker | null, getVisionFileset: () => Promise<VisionFileset>, resetVisionFilesetCache?: (expected: Promise<VisionFileset>) => void, createLandmarkerWithDelegateFallback: (v: VisionFileset, o: CreateOpts, u: string, w: string, sc?: () => boolean) => Promise<{ instance: PoseLandmarker, delegate: "gpu" | "cpu" }>, attachWorldLandmarks: (p: JointPoint[], r: JointPoint[] | null | undefined) => JointPoint[], getWorldLandmarksForPose: (p: JointPoint[] | null | undefined) => JointPoint[] | null }} MediapipeImageServiceDeps
 */

/** @param {{ close?: () => void } | null | undefined} x */
const safeClose = (x) => void closeLandmarkerSafe(x);

/**
 * Сервис статичной IMAGE-детекции и сегментации поз (AI-33, AI-35, BUG-69, AI-44, AI-43).
 * @param {MediapipeImageServiceDeps} deps
 */
export function createMediapipeImageService(deps) {
  const { videoState, attachWorldLandmarks, getWorldLandmarksForPose } = deps;
  /** @type {{ heavy: ImageSlot, cutout: ImageSlot }} */
  const slots = {
    heavy: { inst: null, promise: null, url: C.HEAVY_MODEL_URL, seg: false },
    cutout: { inst: null, promise: null, url: C.MODEL_URL, seg: true }
  };

  /** @param {"heavy" | "cutout"} key @param {number} [timeoutMs] @param {() => void} [onTimeout] @returns {Promise<PoseLandmarker | null>} */
  async function getImageSlotLandmarker(key, timeoutMs = 0, onTimeout) {
    const s = slots[key];
    if (s.inst) return s.inst;
    if (!s.promise) {
      const gen = { timedOut: false };
      s.gen = gen;
      let pending = true;
      const wasm = deps.getVisionFileset();
      const load = wasm.then(async (v) => {
        pending = false;
        if (gen.timedOut) throw new Error("Expired IMAGE load");
        const opts = getImagePoseOptions(C.IMAGE_POSE_CONFIDENCE, s.seg);
        const res = await deps.createLandmarkerWithDelegateFallback(
          v,
          opts,
          s.url,
          "Image GPU delegate fallback to CPU:",
          () => !gen.timedOut
        );
        return res.instance;
      });
      const expire = () => {
        if (s.gen !== gen) return;
        gen.timedOut = true;
        s.promise = null;
        if (pending) deps.resetVisionFilesetCache?.(wasm);
      };
      const isBusy = () => Boolean(videoState.isBusy?.());
      /** @param {PoseLandmarker | null} inst */
      const late = (inst) => {
        void closeLandmarkerSafe(inst, isBusy, (op) => videoState.enqueueOp(op));
      };
      s.promise = withLoadTimeout(load, timeoutMs, expire, late)
        .then((inst) => {
          if (s.gen === gen && !gen.timedOut && inst) return (s.inst = inst);
          if (s.gen === gen && !inst) s.promise = null;
          return null;
        })
        .catch((err) => {
          if (s.gen === gen) s.promise = null;
          console.warn(`${key} PoseLandmarker load error:`, err);
          return null;
        });
    }
    const gen = s.gen;
    const inst = await s.promise;
    if (gen?.timedOut) onTimeout?.();
    return inst;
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
        await active.setOptions(getImagePoseOptions(C.IMAGE_POSE_CONFIDENCE));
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
      ? remapPaddedLandmarks(cloned, C.IMAGE_PREPROCESS_PAD_RATIO, layout)
      : cloned;
    return attachWorldLandmarks(mapped, res.worldLandmarks?.[0]);
  }

  /** @param {PoseLandmarker} heavy @param {HTMLImageElement | HTMLCanvasElement} source @param {JointPoint[] | null} origPose @param {number} aspect @param {import("../core/poseMath.js").PaddedCanvasLayout | null} layout @param {import("../core/engineTypes.js").SweepAngleDeg} [angleDeg] */
  async function runFlipTtaPass(heavy, source, origPose, aspect, layout, angleDeg = 0) {
    const flipped = prepImage.buildHorizontallyFlippedCanvas(source);
    if (!flipped) return origPose;
    try {
      const res = await detectHeavyQueued(heavy, flipped);
      if (!res?.landmarks?.length) return origPose;
      let u2d = flip.unflipLandmarks(res.landmarks[0]);
      if (layout) u2d = remapPaddedLandmarks(u2d, C.IMAGE_PREPROCESS_PAD_RATIO, layout);
      if (angleDeg !== 0) u2d = sweep.unrotateLandmarks(u2d, angleDeg);
      let u3d = flip.unflipWorldLandmarks(res.worldLandmarks?.[0]);
      if (angleDeg !== 0) u3d = sweep.unrotateWorldLandmarks(u3d, angleDeg);
      const merged = flip.mergeFlipTtaLandmarks(origPose, u2d, aspect);
      if (!merged.landmarks) return origPose;
      const origW = getWorldLandmarksForPose(origPose);
      const nextW =
        merged.source === "orig"
          ? origW
          : merged.source === "flipped"
            ? u3d
            : flip.mergeFlipTtaWorldLandmarks(origW, u3d, merged.outlierJoints);
      return attachWorldLandmarks(merged.landmarks, nextW);
    } finally {
      prepImage.releaseCanvas(flipped);
    }
  }

  /** @param {HTMLImageElement} img @param {DetectPoseOnImageOptions} [options] @returns {Promise<JointPoint[] | null>} */
  async function detectPoseOnImage(img, options = {}) {
    const forceHeavy = Boolean(options?.forceHeavy);
    const enableFlipTta = options?.enableFlipTta !== false;
    const prepared = prepImage.prepareBorderCroppedSource(img);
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
      const ttaOpts = { force: forceHeavy, aspect };
      /** @type {{ candidate: import("../core/engineTypes.js").SweepCandidateInput | import("../core/engineTypes.js").ScoredSweepCandidate | null }} */
      const base = { candidate: null };
      /** @param {JointPoint[] | null} pose */
      const acceptOrKeep = (pose) => {
        if (!pose) return null;
        if (sweep.isPoseValidForStaticImage(pose, aspect)) return pose;
        const next = {
          angleDeg: /** @type {const} */ (0),
          shadowBoosted: false,
          landmarks: pose,
          worldLandmarks: getWorldLandmarksForPose(pose)
        };
        base.candidate = base.candidate
          ? sweep.selectBestSweepCandidate([base.candidate, next], aspect)
          : next;
        return null;
      };
      /** @param {PoseLandmarker} heavy @param {HTMLImageElement | HTMLCanvasElement} s @param {import("../core/poseMath.js").PaddedCanvasLayout | null} layout @param {boolean} reqOrig */
      const runHeavy = async (heavy, s, layout, reqOrig) => {
        let p = extractPose(await detectHeavyQueued(heavy, s), layout);
        if (enableFlipTta && (!reqOrig || p) && flip.shouldRunFlipTta(p, ttaOpts)) {
          p = await runFlipTtaPass(heavy, s, p, aspect, layout);
        }
        return acceptOrKeep(p);
      };

      if (!forceHeavy) {
        const validLite = acceptOrKeep(await detectWithLiteImage(src));
        if (validLite) return finalize(validLite);
      }
      const okFb = (/** @type {{ anatomyValid?: boolean, landmarks?: any } | null} */ c) =>
        Boolean(c && (c.anatomyValid || sweep.isForeshortenedStaticPose(c.landmarks, aspect)));
      // Загрузка Heavy выполняется ВНЕ videoState.enqueueOp (не блокирует VIDEO-цикл)
      const heavy = await getImageSlotLandmarker(
        "heavy",
        C.HEAVY_MODEL_LOAD_TIMEOUT_MS,
        options?.onTimeout
      );
      if (!heavy) {
        const bestBase = base.candidate
          ? sweep.selectBestSweepCandidate([base.candidate], aspect)
          : null;
        return bestBase && okFb(bestBase) ? finalize(bestBase.landmarks) : null;
      }
      const validHeavy = await runHeavy(heavy, src, null, false);
      if (validHeavy) return finalize(validHeavy);

      const prep = prepImage.buildPreprocessedPaddedCanvas(src);
      if (prep) {
        try {
          const validPadded = await runHeavy(heavy, prep.canvas, prep.layout, true);
          if (validPadded) return finalize(validPadded);
        } finally {
          prepImage.releaseCanvas(prep.canvas);
        }
      }

      const swept = await videoState.enqueueOp(async () =>
        prepImage.runOrientationSweepFallback(src, (c) => heavy.detect(c), base.candidate)
      );
      if (!swept || !okFb(swept)) return null;
      let pose = attachWorldLandmarks(cloneLandmarks(swept.landmarks), swept.worldLandmarks);
      if (enableFlipTta && flip.shouldRunFlipTta(pose, ttaOpts)) {
        const rot = prepImage.buildRotatedPreprocessedCanvas(src, swept.angleDeg, {
          shadowBoost: swept.shadowBoosted
        });
        if (rot) {
          try {
            pose = (await runFlipTtaPass(heavy, rot, pose, aspect, null, swept.angleDeg)) || pose;
          } finally {
            prepImage.releaseCanvas(rot);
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
