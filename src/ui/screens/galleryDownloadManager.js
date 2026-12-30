import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { saveShotToGallery } from "../../services/nativeMediaBridge.js";
import { createShotDownloadUrl } from "../../services/shotMediaService.js";

/**
 * Управляет временным ObjectURL для скачивания кадра на вебе и маршрутизацией в `PozyNativeMedia` в нативе.
 * Вынесено из `galleryScreenBindings.js` (`pre-extract` Шага 3 `v1.5`).
 * @returns {{
 *   saveShot: (
 *     shot: import("../../core/types.js").CapturedShot | null,
 *     title: string
 *   ) => boolean | Promise<{ ok: boolean, aborted?: boolean }>
 * }}
 */
export function createGalleryDownloadManager() {
  let activeDownloadUrl = "";
  let downloadRevokeTimer = 0;

  function revokeActiveDownloadUrl() {
    if (downloadRevokeTimer) {
      window.clearTimeout(downloadRevokeTimer);
      downloadRevokeTimer = 0;
    }
    if (activeDownloadUrl) {
      URL.revokeObjectURL(activeDownloadUrl);
      activeDownloadUrl = "";
    }
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", revokeActiveDownloadUrl);
    window.addEventListener("beforeunload", revokeActiveDownloadUrl);
  }

  /**
   * На вебе остаётся 100% синхронным (`boolean`); в нативном Android возвращает `Promise`.
   * @param {import("../../core/types.js").CapturedShot | null} shot
   * @param {string} title
   * @returns {boolean | Promise<{ ok: boolean, aborted?: boolean }>}
   */
  function saveShot(shot, title) {
    if (isNativeCapacitorRuntime()) {
      if (!shot) return Promise.resolve({ ok: false });
      const filename = buildShotDownloadFilename(shot, title);
      return saveShotToGallery(shot, filename).then((res) => ({
        ok: Boolean(res?.ok),
        ...(res?.aborted ? { aborted: true } : {})
      }));
    }

    const downloadTarget = createShotDownloadUrl(shot);
    if (!shot || !downloadTarget) return false;

    const filename = buildShotDownloadFilename(shot, title);
    revokeActiveDownloadUrl();

    const link = document.createElement("a");
    link.href = downloadTarget.href;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();

    if (downloadTarget.isObjectUrl) {
      activeDownloadUrl = downloadTarget.href;
      downloadRevokeTimer = window.setTimeout(revokeActiveDownloadUrl, 60_000);
    }
    return true;
  }

  return { saveShot };
}
