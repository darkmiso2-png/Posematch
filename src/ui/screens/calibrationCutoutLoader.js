import { t } from "../../core/i18n.js";
import { getOrCreateCutoutUrl } from "../../services/cutoutCacheService.js";
import { getState } from "../../state/store.js";

const DEFAULT_MIST_DEFER_MS = 120;

/**
 * @typedef {"idle" | "loading" | "ready" | "fallback"} CutoutLoadStatus
 *
 * @typedef {Object} CalibrationCutoutLoaderDeps
 * @property {(poseId: string, photoSrc: string) => Promise<string | null>} [getCutoutUrl]
 * @property {() => HTMLImageElement} [createImage]
 * @property {import("../../core/types.js").MistLoaderController | null} [mistLoader]
 * @property {number} [mistDeferMs]
 * @property {() => void} [onChange]
 */

/**
 * Асинхронный загрузчик растрового силуэта для экрана Калибровки.
 * Строго запрашивает вырезку по исходному `photoSrc` (зеркало рисуется через canvas transform),
 * при холодной сегментации использует штатный Deep Mist Loader (`styles/mistLoader.css`),
 * защищён монотонным `requestSeq` и не отзывает URL, принадлежащие `cutoutCacheService.js`.
 * @param {CalibrationCutoutLoaderDeps} [deps]
 */
export function createCalibrationCutoutLoader(deps = {}) {
  const fetchCutoutUrl = deps.getCutoutUrl ?? getOrCreateCutoutUrl;
  const makeImage = deps.createImage ?? (() => new Image());
  const mistLoader = deps.mistLoader ?? null;
  const mistDeferMs =
    typeof deps.mistDeferMs === "number" && Number.isFinite(deps.mistDeferMs)
      ? Math.max(0, deps.mistDeferMs)
      : DEFAULT_MIST_DEFER_MS;
  const notify = () => {
    deps.onChange?.();
  };

  let requestSeq = 0;
  let activeKey = "";
  /** @type {CutoutLoadStatus} */
  let status = "idle";
  /** @type {HTMLImageElement | null} */
  let loadedImage = null;
  /** @type {HTMLImageElement | null} */
  let pendingImage = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let mistDeferTimer = null;
  /** @type {number | null} */
  let mistToken = null;

  function clearPendingImage() {
    if (!pendingImage) return;
    pendingImage.onload = null;
    pendingImage.onerror = null;
    pendingImage = null;
  }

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
        readyText: t("calib.cutoutReady", getState().settings.lang),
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
      if (seq !== requestSeq || status !== "loading") return;
      if (mistLoader.isActive()) return;
      mistToken = mistLoader.start({
        mode: "photo",
        text: t("calib.cutoutLoad", getState().settings.lang),
        playAppearSound: false
      });
    };
    if (mistDeferMs <= 0) startNow();
    else mistDeferTimer = setTimeout(startNow, mistDeferMs);
  }

  /**
   * Запускает или переиспользует загрузку растрового силуэта для `(poseId, photoSrc)`.
   * @param {string} poseId
   * @param {string} photoSrc
   * @returns {void}
   */
  function load(poseId, photoSrc) {
    if (!poseId || !photoSrc) {
      requestSeq += 1;
      clearPendingImage();
      finishMist(false);
      activeKey = "";
      loadedImage = null;
      if (status !== "fallback") {
        status = "fallback";
        notify();
      }
      return;
    }

    const key = `${poseId}::${photoSrc}`;
    if (
      key === activeKey &&
      (status === "loading" || status === "ready" || status === "fallback")
    ) {
      return;
    }

    const seq = ++requestSeq;
    clearPendingImage();
    finishMist(false);
    activeKey = key;
    loadedImage = null;
    status = "loading";
    scheduleMistStart(seq);
    notify();

    void (async () => {
      /** @type {string | null} */
      let url = null;
      try {
        url = await fetchCutoutUrl(poseId, photoSrc);
      } catch {
        url = null;
      }
      if (seq !== requestSeq) return;
      if (!url || (typeof Image === "undefined" && !deps.createImage)) {
        loadedImage = null;
        status = "fallback";
        finishMist(false);
        notify();
        return;
      }

      const img = makeImage();
      pendingImage = img;
      img.decoding = "async";
      img.onload = () => {
        if (pendingImage === img) pendingImage = null;
        img.onload = null;
        img.onerror = null;
        if (seq !== requestSeq) return;
        loadedImage = img;
        status = "ready";
        finishMist(true);
        notify();
      };
      img.onerror = () => {
        if (pendingImage === img) pendingImage = null;
        img.onload = null;
        img.onerror = null;
        if (seq !== requestSeq) return;
        loadedImage = null;
        status = "fallback";
        finishMist(false);
        notify();
      };
      img.src = url;
    })();
  }

  /** Отменяет текущую загрузку и сбрасывает состояние без отзыва URL сервиса. */
  function cancel() {
    requestSeq += 1;
    clearPendingImage();
    finishMist(false);
    activeKey = "";
    loadedImage = null;
    status = "idle";
  }

  return {
    load,
    cancel,
    dispose: cancel,
    getImage: () => loadedImage,
    getStatus: () => status
  };
}
