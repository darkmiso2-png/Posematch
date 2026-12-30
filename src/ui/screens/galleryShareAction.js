/**
 * Web Share API, нативный `PozyNativeMedia.shareFile` и нижние действия Галереи.
 */
import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { Haptics } from "../../services/hapticsService.js";
import { shareShotNative } from "../../services/nativeMediaBridge.js";
import { resolveShotBlob } from "../../services/shotMediaService.js";

/**
 * @typedef {boolean | { ok: boolean, aborted?: boolean }} GalleryDownloadResult
 *
 * @typedef {Object} ShareGalleryShotDeps
 * @property {(shot: import("../../core/types.js").CapturedShot) => Promise<Blob | null>} resolveBlob
 * @property {() => GalleryDownloadResult | Promise<GalleryDownloadResult>} onDownloadFallback
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 * @property {() => boolean} isActive
 * @property {{ share?: (data: ShareData) => Promise<void>, canShare?: (data?: ShareData) => boolean } | null} [navigatorObj]
 * @property {string} [title]
 * @property {import("../../core/types.js").UiLang} [lang]
 */

/** @param {GalleryDownloadResult | null | undefined} raw @returns {{ ok: boolean, aborted: boolean }} */
function normalizeDownloadResult(raw) {
  if (typeof raw === "boolean") return { ok: raw, aborted: false };
  return raw && typeof raw === "object"
    ? { ok: Boolean(raw.ok), aborted: Boolean(raw.aborted) }
    : { ok: false, aborted: false };
}

/**
 * Делится кадром через нативный `PozyNativeMedia.shareFile` / `navigator.share({ files })`
 * или безопасно откатывается на сохранение.
 * @param {import("../../core/types.js").CapturedShot | null} shot
 * @param {ShareGalleryShotDeps} deps
 * @returns {Promise<{ ok: boolean, method: "share" | "download" | "aborted" | "error" }>}
 */
export async function shareGalleryShot(shot, deps) {
  if (!shot || !deps.isActive()) return { ok: false, method: "aborted" };

  const title = deps.title || shot.referenceName || "Pozy";
  const filename = buildShotDownloadFilename(shot, title);

  if (isNativeCapacitorRuntime() && deps.navigatorObj === undefined) {
    const res = await shareShotNative(shot, filename, title, {
      resolveBlob: (s) =>
        deps.resolveBlob(/** @type {import("../../core/types.js").CapturedShot} */ (s))
    });
    if (!deps.isActive()) return { ok: false, method: "aborted" };
    if (res.ok) return { ok: true, method: "share" };
    if (res.method === "aborted") return { ok: false, method: "aborted" };
  } else {
    const nav =
      deps.navigatorObj !== undefined
        ? deps.navigatorObj
        : typeof navigator !== "undefined"
          ? navigator
          : null;

    /** @type {Blob | null} */
    let blob = null;
    try {
      blob = await deps.resolveBlob(shot);
    } catch {
      blob = null;
    }
    if (!deps.isActive()) return { ok: false, method: "aborted" };

    if (blob && nav && typeof nav.share === "function") {
      const file =
        typeof File === "function"
          ? new File([blob], filename, { type: blob.type || "image/jpeg" })
          : null;
      const shareData = file ? { files: [file], title } : { title };
      const canShareFiles =
        file !== null &&
        (typeof nav.canShare !== "function" || Boolean(nav.canShare({ files: [file] })));

      if (canShareFiles) {
        try {
          await nav.share(shareData);
          if (!deps.isActive()) return { ok: false, method: "aborted" };
          return { ok: true, method: "share" };
        } catch (err) {
          const name = /** @type {{ name?: string } | null} */ (err)?.name;
          if (name === "AbortError") return { ok: false, method: "aborted" };
          // Любая другая ошибка Share API мягко откатывается на скачивание
        }
      }
    }
  }

  if (!deps.isActive()) return { ok: false, method: "aborted" };
  const lang = deps.lang || "RU";
  /** @type {GalleryDownloadResult} */
  let dlRes = false;
  try {
    dlRes = await deps.onDownloadFallback();
  } catch {
    dlRes = false;
  }
  if (!deps.isActive()) return { ok: false, method: "aborted" };

  const normalized = normalizeDownloadResult(dlRes);
  if (normalized.aborted) return { ok: false, method: "aborted" };
  if (normalized.ok) {
    deps.onToast?.(t("gal.saved", lang), { star: true });
    return { ok: true, method: "download" };
  }
  deps.onToast?.(t("gal.shareErr", lang), { tone: "error" });
  return { ok: false, method: "error" };
}

/**
 * Привязывает кнопки нижней панели Галереи (`Сохранить`, `Поделиться`, `Удалить`).
 * @param {{ btnDownload: HTMLButtonElement, btnShare: HTMLButtonElement, btnDelete: HTMLButtonElement }} dom
 * @param {{
 *   getCurrentShot: () => import("../../core/types.js").CapturedShot | null,
 *   getCurrentTitle: () => string,
 *   isScreenActive: () => boolean,
 *   saveShot: (
 *     shot: import("../../core/types.js").CapturedShot | null,
 *     title: string
 *   ) => GalleryDownloadResult | Promise<GalleryDownloadResult>,
 *   requestDelete: (shotId: string) => void,
 *   getLang?: () => import("../../core/types.js").UiLang,
 *   onToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => boolean | void
 * }} deps
 * @returns {{ reset: () => void }}
 */
export function bindGalleryActionButtons(dom, deps) {
  let isSharing = false;
  let shareEpoch = 0;
  let isSaving = false;
  let saveEpoch = 0;
  const lang = () => deps.getLang?.() || "RU";

  /** @param {GalleryDownloadResult | null | undefined} raw */
  const finishDownload = (raw) => {
    const res = normalizeDownloadResult(raw);
    if (res.aborted) return;
    if (!res.ok) {
      playErrorThud(true);
      Haptics.tick();
      deps.onToast?.(t("gal.noImgErr", lang()), { tone: "error" });
      return;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tick();
    deps.onToast?.(t("gal.saved", lang()), { star: true });
  };

  dom.btnDownload.addEventListener("click", () => {
    if (isSaving) return;
    const raw = deps.saveShot(deps.getCurrentShot(), deps.getCurrentTitle());
    if (raw && typeof (/** @type {Promise<unknown>} */ (raw).then) === "function") {
      isSaving = true;
      const myEpoch = ++saveEpoch;
      void Promise.resolve(raw)
        .then(
          (res) => myEpoch === saveEpoch && deps.isScreenActive() && finishDownload(res),
          () => myEpoch === saveEpoch && deps.isScreenActive() && finishDownload(false)
        )
        .finally(() => {
          if (myEpoch === saveEpoch) isSaving = false;
        });
      return;
    }
    finishDownload(/** @type {GalleryDownloadResult} */ (raw));
  });

  dom.btnShare.addEventListener("click", () => {
    const shot = deps.getCurrentShot();
    if (!shot || isSharing) return;
    isSharing = true;
    const myEpoch = ++shareEpoch;
    AudioFX.playTick(1.06);
    Haptics.tick();
    void shareGalleryShot(shot, {
      resolveBlob: resolveShotBlob,
      title: deps.getCurrentTitle(),
      lang: lang(),
      onDownloadFallback: () => deps.saveShot(shot, deps.getCurrentTitle()),
      onToast: deps.onToast ? (text, opts) => deps.onToast?.(text, opts) : undefined,
      isActive: () =>
        myEpoch === shareEpoch && deps.isScreenActive() && deps.getCurrentShot()?.id === shot.id
    }).finally(() => {
      if (myEpoch === shareEpoch) isSharing = false;
    });
  });

  dom.btnDelete.addEventListener("click", () => {
    const shot = deps.getCurrentShot();
    if (!shot) return;
    deps.requestDelete(shot.id);
  });

  return {
    reset() {
      shareEpoch += 1;
      isSharing = false;
      saveEpoch += 1;
      isSaving = false;
    }
  };
}
