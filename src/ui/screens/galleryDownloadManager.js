import { buildShotDownloadFilename } from "../../core/galleryLogic.js";
import { createShotDownloadUrl } from "../../services/shotMediaService.js";

/**
 * Управляет временным ObjectURL для скачивания кадра и его очисткой при уходе со страницы.
 * Вынесено из `galleryScreenBindings.js` (`pre-extract` Шага 3 `v1.5`).
 * @returns {{ saveShot: (shot: import("../../core/types.js").CapturedShot | null, title: string) => boolean }}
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

  window.addEventListener("pagehide", revokeActiveDownloadUrl);
  window.addEventListener("beforeunload", revokeActiveDownloadUrl);

  /**
   * @param {import("../../core/types.js").CapturedShot | null} shot
   * @param {string} title
   * @returns {boolean}
   */
  function saveShot(shot, title) {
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
