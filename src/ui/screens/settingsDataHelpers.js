import {
  buildPosesExportFilename,
  serializePosesCollection
} from "../../core/poseTransferLogic.js";

/**
 * Скачивает полную коллекцию поз (включая base64 фото) в `.json` файл без обрезки буфера обмена.
 * @param {readonly import("../../core/types.js").PoseReference[]} poses
 * @returns {boolean}
 */
export function downloadPosesJsonFile(poses) {
  if (
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof document === "undefined"
  ) {
    return false;
  }
  const json = serializePosesCollection(poses, { includeDataUrls: true });
  const href = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = buildPosesExportFilename();
  document.body?.appendChild(link);
  link.click?.();
  link.remove?.();
  if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(href);
  return true;
}

/**
 * Создаёт детектор 5 быстрых нажатий (в пределах 2 с) для переключения скрытой секции Диагностики.
 * @param {(revealed: boolean) => void} onToggle
 * @returns {() => void}
 */
export function createDiagnosticsTapToggle(onToggle) {
  /** @type {number[]} */
  const tapTimes = [];
  let revealed = false;

  return () => {
    const now = Date.now();
    tapTimes.push(now);
    while (tapTimes.length > 0 && now - tapTimes[0] > 2000) tapTimes.shift();
    if (tapTimes.length < 5) return;
    tapTimes.length = 0;
    revealed = !revealed;
    onToggle(revealed);
  };
}
