import {
  buildPosesExportFilename,
  serializePosesCollection
} from "../../core/poseTransferLogic.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { exportPosesJsonNative } from "../../services/nativeMediaBridge.js";

const EXPORT_URL_REVOKE_DELAY_MS = 60_000;

let pendingExportUrl = "";
/** @type {ReturnType<typeof setTimeout> | null} */
let pendingExportTimer = null;
/** @type {WeakSet<object>} */
const registeredUnloadWindows = new WeakSet();

/**
 * Немедленно отзывает отложенный Blob ObjectURL экспорта поз и очищает таймер.
 * @returns {void}
 */
export function revokePendingPosesExportUrl() {
  if (pendingExportTimer !== null) {
    if (typeof window !== "undefined" && typeof window.clearTimeout === "function") {
      window.clearTimeout(pendingExportTimer);
    } else {
      clearTimeout(pendingExportTimer);
    }
    pendingExportTimer = null;
  }
  if (pendingExportUrl) {
    const urlToRevoke = pendingExportUrl;
    pendingExportUrl = "";
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(urlToRevoke);
    }
  }
}

function ensureExportUnloadListeners() {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  if (registeredUnloadWindows.has(window)) return;
  registeredUnloadWindows.add(window);
  window.addEventListener("pagehide", revokePendingPosesExportUrl);
  window.addEventListener("beforeunload", revokePendingPosesExportUrl);
}

/**
 * Скачивает полную коллекцию поз (включая base64 фото) в `.json` файл без обрезки буфера обмена.
 * Откладывает `URL.revokeObjectURL` на `60 с` (с отзывом прошлого URL и очисткой на `pagehide`/`beforeunload`).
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
  ensureExportUnloadListeners();
  revokePendingPosesExportUrl();

  const json = serializePosesCollection(poses, { includeDataUrls: true });
  const href = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = buildPosesExportFilename();
  link.rel = "noopener";
  document.body?.appendChild(link);
  link.click?.();
  link.remove?.();

  pendingExportUrl = href;
  const schedule =
    typeof window !== "undefined" && typeof window.setTimeout === "function"
      ? window.setTimeout.bind(window)
      : setTimeout;
  pendingExportTimer = schedule(revokePendingPosesExportUrl, EXPORT_URL_REVOKE_DELAY_MS);
  return true;
}

/**
 * Экспортирует коллекцию поз через Android SAF (`exportJsonFile`) в нативе
 * или через синхронное web-скачивание `.json` в браузере.
 * @param {readonly import("../../core/types.js").PoseReference[]} poses
 * @returns {Promise<{ ok: boolean, method: "native" | "web" | "aborted" | "error" }>}
 */
export async function exportPosesJsonWithNativeBridge(poses) {
  if (isNativeCapacitorRuntime()) {
    const jsonText = serializePosesCollection(poses, { includeDataUrls: true });
    return exportPosesJsonNative(jsonText, buildPosesExportFilename());
  }
  const saved = downloadPosesJsonFile(poses);
  return { ok: saved, method: saved ? "web" : "error" };
}

/**
 * Создаёт детектор 5 быстрых нажатий (в пределах 2 с) для переключения скрытой секции Диагностики.
 * Возвращает `true` строго на 5-м тапе, переключившем видимость секции.
 * @param {(revealed: boolean) => void} onToggle
 * @returns {() => boolean}
 */
export function createDiagnosticsTapToggle(onToggle) {
  /** @type {number[]} */
  const tapTimes = [];
  let revealed = false;

  return () => {
    const now = Date.now();
    tapTimes.push(now);
    while (tapTimes.length > 0 && now - tapTimes[0] > 2000) tapTimes.shift();
    if (tapTimes.length < 5) return false;
    tapTimes.length = 0;
    revealed = !revealed;
    onToggle(revealed);
    return true;
  };
}
