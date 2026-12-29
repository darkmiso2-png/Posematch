import { inferFacingModeFromDevice } from "./cameraHudLogic.js";
import { t } from "./i18n.js";

/**
 * @typedef {"user" | "environment"} CameraFacing
 *
 * @typedef {Object} CameraSwitchTarget
 * @property {string} deviceId
 * @property {CameraFacing} targetFacing
 *
 * @typedef {Object} CameraSwitchCopy
 * @property {string} ariaLabel
 * @property {string} title
 */

/**
 * Возвращает противоположное направление камеры.
 * @param {CameraFacing} facing
 * @returns {CameraFacing}
 */
function getOppositeFacing(facing) {
  return facing === "environment" ? "user" : "environment";
}

/**
 * Определяет текущее направление для устройства или активной камеры.
 * @param {{ deviceId?: string, label?: string } | null | undefined} device
 * @param {string} activeDeviceId
 * @param {string} activeFacingMode
 * @returns {CameraFacing | null}
 */
export function resolveDeviceFacing(device, activeDeviceId = "", activeFacingMode = "") {
  if (
    device &&
    device.deviceId &&
    device.deviceId === activeDeviceId &&
    (activeFacingMode === "user" || activeFacingMode === "environment")
  ) {
    return activeFacingMode;
  }
  return inferFacingModeFromDevice(device?.deviceId || "", device?.label || "");
}

const AUX_REAR_LENS_RE =
  /(?:^|[^a-zа-яё])(ultra|0\.5x|0\.6x|macro|depth|tele|telephoto|zoom|tof|infrared|ir|mono|monochrome|bokeh|aux)(?:$|[^a-zа-яё])/i;
const PRIMARY_REAR_LENS_RE =
  /(?:^|[^a-zа-яё])(camera2\s+0|camera\s+0|main|primary|default)(?:$|[^a-zа-яё])/i;

/**
 * Оценивает приоритет модуля задней камеры (основной модуль со вспышкой выше вспомогательных).
 * @param {{ deviceId: string, label?: string }} device
 * @returns {number}
 */
function scoreRearCameraCandidate(device) {
  const combined = `${device.label || ""} ${device.deviceId || ""}`;
  let score = 0;
  if (AUX_REAR_LENS_RE.test(combined)) score -= 10;
  if (PRIMARY_REAR_LENS_RE.test(combined)) score += 5;
  return score;
}

/**
 * Выбирает наиболее подходящую камеру с нужным facingMode, отдавая приоритет основному заднему модулю.
 * @param {Array<{ deviceId: string, label?: string }>} devices
 * @param {string} currentDeviceId
 * @param {CameraFacing} targetFacing
 * @returns {{ deviceId: string, label?: string } | null}
 */
function pickMatchingFacingDevice(devices, currentDeviceId, targetFacing) {
  const candidates = devices.filter(
    (d) =>
      d.deviceId !== currentDeviceId &&
      inferFacingModeFromDevice(d.deviceId, d.label || "") === targetFacing
  );
  if (candidates.length === 0) return null;
  if (candidates.length === 1 || targetFacing !== "environment") return candidates[0];

  let best = candidates[0];
  let bestScore = scoreRearCameraCandidate(best);
  for (let i = 1; i < candidates.length; i += 1) {
    const score = scoreRearCameraCandidate(candidates[i]);
    if (score > bestScore) {
      best = candidates[i];
      bestScore = score;
    }
  }
  return best;
}

/**
 * Выбирает целевую камеру для быстрого переключения «Передняя / Задняя».
 * Работает даже при пустых device.label (циклический выбор + targetFacing).
 * @param {Array<{ deviceId: string, label?: string }>} devices
 * @param {string} currentDeviceId
 * @param {string} [currentFacing]
 * @returns {CameraSwitchTarget | null}
 */
export function resolveNextCameraTarget(devices, currentDeviceId, currentFacing = "") {
  if (!Array.isArray(devices) || devices.length < 2) return null;

  const currentIdx = devices.findIndex((d) => d.deviceId === currentDeviceId);
  const currentDevice = currentIdx >= 0 ? devices[currentIdx] : null;
  const knownFacing =
    currentFacing === "user" || currentFacing === "environment"
      ? currentFacing
      : inferFacingModeFromDevice(
          currentDevice?.deviceId || currentDeviceId,
          currentDevice?.label
        ) || "user";

  const targetFacing = getOppositeFacing(knownFacing);

  const facingMatch = pickMatchingFacingDevice(devices, currentDeviceId, targetFacing);
  if (facingMatch) {
    return { deviceId: facingMatch.deviceId, targetFacing };
  }

  if (currentIdx >= 0) {
    const next = devices[(currentIdx + 1) % devices.length];
    return { deviceId: next.deviceId, targetFacing };
  }

  const fallback = devices.find((d) => d.deviceId !== currentDeviceId) || devices[1];
  return { deviceId: fallback.deviceId, targetFacing };
}

/**
 * Тексты доступности (aria-label / title) для кнопки переключения камер
 * строго с формулировками «Передняя» / «Задняя» (`RU | EN`).
 * @param {string} currentFacing
 * @param {boolean} canSwitch
 * @param {boolean} isSwitching
 * @param {unknown} [lang]
 * @returns {CameraSwitchCopy}
 */
export function getSwitchCameraCopy(currentFacing, canSwitch, isSwitching, lang = "RU") {
  if (!canSwitch) {
    return {
      ariaLabel: t("cam.switch.unavailAria", lang),
      title: t("cam.switch.unavailTitle", lang)
    };
  }
  if (isSwitching) {
    const busy = t("cam.switching", lang);
    return { ariaLabel: busy, title: busy };
  }
  const normalized = currentFacing === "environment" ? "environment" : "user";
  const targetFacing = getOppositeFacing(normalized);
  const target = t(
    targetFacing === "environment" ? "common.rearCamera" : "common.frontCamera",
    lang
  );
  const current = t(normalized === "environment" ? "common.rear" : "common.front", lang);
  return {
    ariaLabel: t("cam.switch.aria", lang, { target, current }),
    title: target
  };
}

/**
 * Подпись камеры для выпадающего списка <select> без «Фронт / Тыл».
 * @param {{ deviceId: string, label?: string }} device
 * @param {number} index
 * @param {string} [activeDeviceId]
 * @param {string} [activeFacingMode]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatCameraOptionLabel(
  device,
  index,
  activeDeviceId = "",
  activeFacingMode = "",
  lang = "RU"
) {
  if (device.label && device.label.trim()) return device.label.trim();
  const facing = resolveDeviceFacing(device, activeDeviceId, activeFacingMode);
  const n = index + 1;
  if (facing === "environment") return t("common.rearCameraN", lang, { n });
  if (facing === "user") return t("common.frontCameraN", lang, { n });
  return t("common.cameraN", lang, { n });
}

/**
 * Сообщение об ошибке переключения камеры для .app-notice--error.
 * @param {string} targetFacing
 * @param {string | null | undefined} reason
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatCameraSwitchError(targetFacing, reason, lang = "RU") {
  const target = t(
    targetFacing === "environment" ? "common.rearCamera" : "common.frontCamera",
    lang
  );
  const suffix = reason ? `: ${reason}` : ".";
  return t("cam.err.switch", lang, { target, suffix });
}
