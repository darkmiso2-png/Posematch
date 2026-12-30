/**
 * Чистая DOM-free логика вертикальной капсулы объективов `[5.1]` (`0.5x / 1x / 2x`)
 * поверх штатного CameraX `ZoomState`.
 */

const EPS = 0.0001;
const ULTRA_WIDE_MAX_MIN_ZOOM = 0.62;
const ULTRA_WIDE_HALF_THRESHOLD = 0.55;
const TELE_MIN_MAX_ZOOM = 2 - EPS;

/**
 * Вычисляет честные доступные шаги масштаба строго для задней камеры (`environment`).
 * При `< 2` шагов, передней камере или некорректном диапазоне возвращает `visible: false`.
 * @param {{ minZoomRatio?: number, maxZoomRatio?: number, facingMode?: string } | null | undefined} input
 * @returns {{ visible: boolean, steps: import("./cameraAdapterTypes.js").CameraLensStep[] }}
 */
export function computeAvailableLensSteps(input) {
  if (!input || input.facingMode !== "environment") {
    return { visible: false, steps: [] };
  }
  const min = Number(input.minZoomRatio);
  const max = Number(input.maxZoomRatio);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
    return { visible: false, steps: [] };
  }

  /** @type {import("./cameraAdapterTypes.js").CameraLensStep[]} */
  const steps = [];
  if (min <= ULTRA_WIDE_MAX_MIN_ZOOM + EPS) {
    const label = min <= ULTRA_WIDE_HALF_THRESHOLD + EPS ? "0.5x" : "0.6x";
    const ratio = Math.min(max, Math.max(0.5, min));
    steps.push({ id: label, label, ratio });
  }
  if (min <= 1 + EPS && max >= 1 - EPS) {
    const ratio = Math.min(max, Math.max(min, 1));
    steps.push({ id: "1x", label: "1x", ratio });
  }
  if (max >= TELE_MIN_MAX_ZOOM) {
    const ratio = Math.min(max, 2);
    steps.push({ id: "2x", label: "2x", ratio });
  }

  if (steps.length < 2) {
    return { visible: false, steps: [] };
  }
  return { visible: true, steps };
}

/**
 * Строго ограничивает целевой зум в пределах `[minZoom, maxZoom]` с защитой от `NaN` и перевёрнутого диапазона.
 * @param {number} target
 * @param {number} minZoom
 * @param {number} maxZoom
 * @returns {number}
 */
export function clampLensZoomRatio(target, minZoom, maxZoom) {
  if (!Number.isFinite(minZoom) || !Number.isFinite(maxZoom) || minZoom <= 0 || maxZoom < minZoom) {
    return 1;
  }
  const safeTarget = Number.isFinite(target) && target > 0 ? target : 1;
  return Math.min(maxZoom, Math.max(minZoom, safeTarget));
}

/**
 * Определяет активный `id` шага по текущему `zoomRatio` (ближайший из доступных шагов).
 * @param {number} currentZoom
 * @param {readonly import("./cameraAdapterTypes.js").CameraLensStep[]} steps
 * @returns {string}
 */
export function resolveActiveLensStepId(currentZoom, steps) {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  if (!Number.isFinite(currentZoom) || currentZoom <= 0) {
    const base = steps.find((s) => s.id === "1x");
    return base ? base.id : steps[0].id;
  }
  let best = steps[0];
  let bestDist = Math.abs(currentZoom - best.ratio);
  for (let i = 1; i < steps.length; i += 1) {
    const d = Math.abs(currentZoom - steps[i].ratio);
    if (d < bestDist) {
      bestDist = d;
      best = steps[i];
    }
  }
  return best.id;
}

/**
 * Нормализует сырой снимок `ZoomState` от нативного плагина в безопасный `CameraZoomStateSnapshot`.
 * @param {any} raw
 * @param {import("./cameraAdapterTypes.js").CameraFacingMode} [fallbackFacing]
 * @returns {import("./cameraAdapterTypes.js").CameraZoomStateSnapshot | null}
 */
export function normalizeCameraZoomState(raw, fallbackFacing = "") {
  if (!raw || typeof raw !== "object") return null;
  const minZoomRatio = Number(raw.minZoomRatio);
  const maxZoomRatio = Number(raw.maxZoomRatio);
  if (
    !Number.isFinite(minZoomRatio) ||
    !Number.isFinite(maxZoomRatio) ||
    minZoomRatio <= 0 ||
    maxZoomRatio < minZoomRatio
  ) {
    return null;
  }
  const zoomRatio = clampLensZoomRatio(Number(raw.zoomRatio), minZoomRatio, maxZoomRatio);
  const rawFacing = raw.facingMode;
  const facingMode =
    rawFacing === "user" || rawFacing === "environment" ? rawFacing : fallbackFacing;
  const rawEpoch = Number(raw.bindEpoch);
  const rawSeq = Number(raw.zoomSeq ?? raw.requestSeq);
  const rawZoomEpoch = Number(raw.zoomEpoch);
  return {
    zoomRatio,
    minZoomRatio,
    maxZoomRatio,
    facingMode,
    ...(Number.isFinite(rawEpoch) && rawEpoch > 0 ? { bindEpoch: Math.trunc(rawEpoch) } : {}),
    ...(Number.isFinite(rawSeq) && rawSeq > 0 ? { zoomSeq: Math.trunc(rawSeq) } : {}),
    ...(Number.isFinite(rawZoomEpoch) && rawZoomEpoch > 0
      ? { zoomEpoch: Math.trunc(rawZoomEpoch) }
      : {})
  };
}
