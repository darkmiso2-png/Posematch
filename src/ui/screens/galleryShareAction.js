/**
 * Web Share API и нижние действия Галереи (`shareGalleryShot`, `bindGalleryActionButtons`)
 * с тихим `AbortError`, fallback на скачивание и пост-await проверкой активности экрана.
 */
import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import { resolveShotBlob } from "../../services/shotMediaService.js";

/**
 * @typedef {Object} ShareGalleryShotDeps
 * @property {(shot: import("../../core/types.js").CapturedShot) => Promise<Blob | null>} resolveBlob
 * @property {() => boolean} onDownloadFallback
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 * @property {() => boolean} isActive
 * @property {{ share?: (data: ShareData) => Promise<void>, canShare?: (data?: ShareData) => boolean } | null} [navigatorObj]
 * @property {string} [title]
 */

/**
 * Делится кадром через системный `navigator.share({ files })` или безопасно откатывается на скачивание.
 * @param {import("../../core/types.js").CapturedShot | null} shot
 * @param {ShareGalleryShotDeps} deps
 * @returns {Promise<{ ok: boolean, method: "share" | "download" | "aborted" | "error" }>}
 */
export async function shareGalleryShot(shot, deps) {
  if (!shot || !deps.isActive()) return { ok: false, method: "aborted" };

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

  const title = deps.title || shot.referenceName || "Pozy";
  const filename = buildShotDownloadFilename(shot, title);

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

  if (!deps.isActive()) return { ok: false, method: "aborted" };
  const downloaded = Boolean(deps.onDownloadFallback());
  if (downloaded) {
    deps.onToast?.("Снимок сохранён", { star: true });
    return { ok: true, method: "download" };
  }
  deps.onToast?.("Не удалось поделиться снимком", { tone: "error" });
  return { ok: false, method: "error" };
}

/**
 * Привязывает кнопки нижней панели Галереи (`Сохранить`, `Поделиться`, `Удалить`).
 * @param {{ btnDownload: HTMLButtonElement, btnShare: HTMLButtonElement, btnDelete: HTMLButtonElement }} dom
 * @param {{
 *   getCurrentShot: () => import("../../core/types.js").CapturedShot | null,
 *   getCurrentTitle: () => string,
 *   isScreenActive: () => boolean,
 *   saveShot: (shot: import("../../core/types.js").CapturedShot | null, title: string) => boolean,
 *   requestDelete: (shotId: string) => void,
 *   onToast?: (text: string, opts?: import("../toastController.js").ToastShowOptions) => boolean | void
 * }} deps
 * @returns {{ reset: () => void }}
 */
export function bindGalleryActionButtons(dom, deps) {
  let isSharing = false;
  let shareEpoch = 0;

  dom.btnDownload.addEventListener("click", () => {
    if (!deps.saveShot(deps.getCurrentShot(), deps.getCurrentTitle())) {
      playErrorThud(true);
      Haptics.tick();
      deps.onToast?.("Нет корректного изображения для скачивания", { tone: "error" });
      return;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tick();
    deps.onToast?.("Снимок сохранён", { star: true });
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
    }
  };
}
