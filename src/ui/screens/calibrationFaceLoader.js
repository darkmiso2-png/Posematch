import { sanitizeFaceReferencePose } from "../../core/facePoseLogic.js";
import { t } from "../../core/i18n.js";
import {
  detectFaceOnImage as detectFaceOnImageDefault,
  disposeFaceImageLandmarker as disposeFaceImageLandmarkerDefault
} from "../../services/faceImageService.js";
import { getState } from "../../state/store.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";

const DEFAULT_MIST_DEFER_MS = 120;

/**
 * @typedef {"idle" | "loading" | "ready" | "missing" | "error"} FaceLoadStatus
 *
 * @typedef {Object} CalibrationFaceLoaderDeps
 * @property {(img: HTMLImageElement | HTMLCanvasElement, lang?: unknown) => Promise<{ found: boolean, faceData: import("../../core/faceTypes.js").FaceReferencePose | null, error?: string }>} [detectFaceOnImage]
 * @property {() => Promise<void> | void} [disposeFaceImageLandmarker]
 * @property {import("../../core/types.js").MistLoaderController | null} [mistLoader]
 * @property {number} [mistDeferMs]
 * @property {(faceData: import("../../core/faceTypes.js").FaceReferencePose | null, status: FaceLoadStatus) => void} [onChange]
 */

/** @param {HTMLImageElement | HTMLCanvasElement | null | undefined} img */
function isDecodedImage(img) {
  if (!img) return false;
  const htmlImg = /** @type {HTMLImageElement} */ (img);
  return (
    (htmlImg.naturalWidth || img.width || 0) >= 4 && (htmlImg.naturalHeight || img.height || 0) >= 4
  );
}

/**
 * Ленивый загрузчик портретной детекции лица для экрана Калибровки (`[AI-40]`).
 * Повторно использует готовый `draft.faceData` без ML-прогона, ждёт декодирования `img`
 * перед вердиктом `"missing"`, защищён монотонным `requestSeq` и всегда скрывает Deep Mist Loader в `finally`.
 * @param {CalibrationFaceLoaderDeps} [deps]
 */
export function createCalibrationFaceLoader(deps = {}) {
  const runDetect = deps.detectFaceOnImage ?? detectFaceOnImageDefault;
  const disposeService = deps.disposeFaceImageLandmarker ?? disposeFaceImageLandmarkerDefault;
  const mistLoader = deps.mistLoader ?? null;
  const mistDeferMs =
    typeof deps.mistDeferMs === "number" && Number.isFinite(deps.mistDeferMs)
      ? Math.max(0, deps.mistDeferMs)
      : DEFAULT_MIST_DEFER_MS;

  let requestSeq = 0;
  let activeKey = "";
  let waitingForImage = false;
  /** @type {FaceLoadStatus} */
  let status = "idle";
  /** @type {import("../../core/faceTypes.js").FaceReferencePose | null} */
  let faceData = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let mistDeferTimer = null;
  /** @type {number | null} */
  let mistToken = null;

  const notify = () => deps.onChange?.(faceData, status);

  function clearMistTimer() {
    if (mistDeferTimer !== null) {
      clearTimeout(mistDeferTimer);
      mistDeferTimer = null;
    }
  }

  /** @param {boolean} isReady */
  function finishMist(isReady) {
    clearMistTimer();
    if (mistToken === null || !mistLoader) return;
    const tok = mistToken;
    mistToken = null;
    if (isReady) {
      mistLoader.complete(tok, {
        readyText: t("mist.photoReadyFace", getState().settings.lang),
        playReadySound: false
      });
    } else {
      mistLoader.hideImmediate(tok);
    }
  }

  /** @param {number} seq */
  function scheduleMistStart(seq) {
    clearMistTimer();
    if (!mistLoader) return;
    const startNow = () => {
      mistDeferTimer = null;
      if (seq !== requestSeq || status !== "loading" || mistLoader.isActive()) return;
      mistToken = mistLoader.start({
        mode: "photo",
        text: t("calib.faceLoad", getState().settings.lang),
        playAppearSound: false
      });
    };
    if (mistDeferMs <= 0) startNow();
    else mistDeferTimer = setTimeout(startNow, mistDeferMs);
  }

  /**
   * @param {string} key
   * @param {FaceLoadStatus} nextStatus
   * @param {import("../../core/faceTypes.js").FaceReferencePose | null} nextFace
   * @param {boolean} waiting
   * @returns {number}
   */
  function transition(key, nextStatus, nextFace, waiting) {
    const seq = ++requestSeq;
    waitingForImage = waiting;
    finishMist(false);
    activeKey = key;
    faceData = nextFace;
    status = nextStatus;
    return seq;
  }

  /**
   * Запускает или переиспользует портретную детекцию для черновика и загруженного фото.
   * @param {import("../../core/types.js").PoseReference | null | undefined} draft
   * @param {HTMLImageElement | HTMLCanvasElement | null} img
   * @param {{ imagePending?: boolean, imageFailed?: boolean }} [opts]
   * @returns {void}
   */
  function ensureLoaded(draft, img, opts = {}) {
    if (!draft) {
      cancel();
      return;
    }
    const photoSrc = resolvePosePhotoSrc(draft);
    const key = `${draft.id}::${photoSrc}`;
    const existing = sanitizeFaceReferencePose(draft.faceData);

    if (existing && existing.autoDetected !== false) {
      if (key === activeKey && status === "ready" && faceData) return;
      transition(key, "ready", existing, false);
      notify();
      return;
    }

    if (key === activeKey && !waitingForImage && status !== "idle") return;

    if (!isDecodedImage(img)) {
      if (photoSrc && !opts.imageFailed) {
        if (activeKey === key && status === "loading" && waitingForImage) return;
        transition(key, "loading", null, true);
      } else {
        transition(key, "missing", null, false);
      }
      notify();
      return;
    }

    const seq = transition(key, "loading", null, false);
    scheduleMistStart(seq);
    notify();

    const targetImg = /** @type {HTMLImageElement | HTMLCanvasElement} */ (img);
    void (async () => {
      /** @type {FaceLoadStatus} */
      let nextStatus = "missing";
      /** @type {import("../../core/faceTypes.js").FaceReferencePose | null} */
      let nextFace = null;
      try {
        const res = await runDetect(targetImg, getState().settings.lang);
        if (seq !== requestSeq) return;
        const clean = res?.found ? sanitizeFaceReferencePose(res.faceData) : null;
        if (clean && clean.autoDetected !== false) {
          nextFace = clean;
          nextStatus = "ready";
        } else {
          nextStatus = res?.error ? "error" : "missing";
        }
      } catch {
        if (seq !== requestSeq) return;
        nextStatus = "error";
      } finally {
        if (seq === requestSeq) finishMist(nextStatus === "ready");
      }
      if (seq !== requestSeq) return;
      faceData = nextFace;
      status = nextStatus;
      notify();
    })();
  }

  /** Отменяет текущую детекцию, сбрасывает статус и мгновенно скрывает Mist Loader. */
  function cancel() {
    transition("", "idle", null, false);
  }

  /** Отменяет активную задачу и освобождает IMAGE-инстанс `FaceLandmarker`. */
  function dispose() {
    cancel();
    return disposeService();
  }

  return {
    ensureLoaded,
    cancel,
    dispose,
    getStatus: () => status,
    getFaceData: () => faceData
  };
}
