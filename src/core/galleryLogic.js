import { GALLERY_MAX_SHOTS } from "./constants.js";
import { flattenGalleryStripShots } from "./galleryBurstLogic.js";
import { normalizeUiLang, t } from "./i18n.js";
import { getLocalizedPoseName } from "./i18nCatalogEn.js";
import { findPoseById } from "./poseCatalogLogic.js";
import { clamp } from "./poseMath.js";

export { buildShotDownloadFilename, sanitizeFilenameSegment } from "./galleryFilenameLogic.js";

/**
 * @typedef {Object} ResolvedShotReference
 * @property {string} name
 * @property {string | null} imageDataUrl
 * @property {import("./types.js").JointPoint[] | null} landmarks
 * @property {boolean} mirrorImage
 */

/**
 * @typedef {Object} ShotMetadataView
 * @property {string} referenceName
 * @property {number} score
 * @property {string} scoreLabel
 * @property {string} takeLabel
 * @property {string} timeLabel
 * @property {string} aspectLabel
 * @property {string} cameraLabel
 * @property {string} detailsLabel
 * @property {boolean} hasUserSkeleton
 */

/**
 * @typedef {import("./types.js").CapturedShot & {
 *   aspectRatio?: string,
 *   camera?: string,
 *   cameraFacing?: string
 * }} ShotWithOptionalMeta
 */

/**
 * Нормализация выбранного снимка в сессии:
 * если selectedShotId валиден — возвращает его, иначе первый снимок, или null для пустой ленты.
 * @param {import("./types.js").CapturedShot[]} shots
 * @param {string | null} selectedShotId
 * @returns {import("./types.js").CapturedShot | null}
 */
export function resolveSelectedShot(shots, selectedShotId) {
  if (!Array.isArray(shots) || shots.length === 0) return null;
  if (selectedShotId) {
    const found = shots.find((shot) => shot.id === selectedShotId);
    if (found) return found;
  }
  return shots[0];
}

/**
 * Возвращает URL изображения кадра с приоритетом ObjectURL и обратной совместимостью с Data URL.
 * @param {import("./types.js").CapturedShot | null | undefined} shot
 * @returns {string}
 */
export function getShotImageSrc(shot) {
  if (!shot) return "";
  if (typeof shot.imageUrl === "string" && shot.imageUrl) return shot.imageUrl;
  if (typeof shot.imageDataUrl === "string" && shot.imageDataUrl) return shot.imageDataUrl;
  return "";
}

/**
 * Добавляет новый кадр в начало ленты с соблюдением LRU-лимита (вытесняет самые старые).
 * @param {import("./types.js").CapturedShot[]} shots
 * @param {import("./types.js").CapturedShot} newShot
 * @param {number} [maxShots]
 * @returns {{ shots: import("./types.js").CapturedShot[], evicted: import("./types.js").CapturedShot[] }}
 */
export function appendShotWithLruLimit(shots, newShot, maxShots = GALLERY_MAX_SHOTS) {
  const limit = Number.isFinite(maxShots) ? Math.max(1, Math.floor(maxShots)) : GALLERY_MAX_SHOTS;
  const list = Array.isArray(shots) ? shots.filter((item) => item.id !== newShot.id) : [];
  const next = [newShot, ...list];
  if (next.length <= limit) {
    return { shots: next, evicted: [] };
  }
  return {
    shots: next.slice(0, limit),
    evicted: next.slice(limit)
  };
}

/**
 * Удаление снимка и предсказуемый выбор соседнего валидного дубля.
 * @param {import("./types.js").CapturedShot[]} shots
 * @param {string} targetId
 * @param {string | null} currentSelectedId
 * @returns {{
 *   shots: import("./types.js").CapturedShot[],
 *   selectedShotId: string | null,
 *   removed: boolean,
 *   removedShot: import("./types.js").CapturedShot | null
 * }}
 */
export function removeShotAndResolveSelection(shots, targetId, currentSelectedId) {
  const removeIdx = shots.findIndex((shot) => shot.id === targetId);
  if (removeIdx < 0) {
    const resolved = resolveSelectedShot(shots, currentSelectedId);
    return {
      shots,
      selectedShotId: resolved ? resolved.id : null,
      removed: false,
      removedShot: null
    };
  }

  const removedShot = shots[removeIdx];
  const nextShots = shots.filter((shot) => shot.id !== targetId);
  if (nextShots.length === 0)
    return { shots: [], selectedShotId: null, removed: true, removedShot };

  if (currentSelectedId && currentSelectedId !== targetId) {
    const preserved = nextShots.find((shot) => shot.id === currentSelectedId);
    if (preserved)
      return { shots: nextShots, selectedShotId: preserved.id, removed: true, removedShot };
  }

  const visualBefore = flattenGalleryStripShots(shots);
  const visualIdx = visualBefore.findIndex((shot) => shot.id === targetId);
  const visualAfter = visualBefore.filter((shot) => shot.id !== targetId);
  const fallbackShot =
    visualIdx >= 0 && visualAfter.length > 0
      ? visualAfter[Math.min(visualIdx, visualAfter.length - 1)]
      : nextShots[Math.min(removeIdx, nextShots.length - 1)];
  return {
    shots: nextShots,
    selectedShotId: fallbackShot.id,
    removed: true,
    removedShot
  };
}

/**
 * Определение эталона (изображения, названия, флага зеркала и скелета) для выбранного снимка.
 * Приоритет: снимок эталона внутри CapturedShot -> поиск по referenceId -> activeReference.
 * @param {import("./types.js").CapturedShot} shot
 * @param {import("./types.js").PoseReference[]} presets
 * @param {import("./types.js").PoseReference[]} savedCalibrations
 * @param {import("./types.js").PoseReference | null} activeReference
 * @param {boolean} currentMirrorRef
 * @param {readonly import("./ideasTypes.js").UserPack[]} [myPacks]
 * @param {unknown} [lang]
 * @returns {ResolvedShotReference}
 */
export function resolveShotReference(
  shot,
  presets,
  savedCalibrations,
  activeReference,
  currentMirrorRef,
  myPacks = [],
  lang = "RU"
) {
  const matched =
    findPoseById(shot.referenceId, { savedCalibrations, presets, myPacks }) ||
    (activeReference && activeReference.id === shot.referenceId ? activeReference : null);
  const uiLang = normalizeUiLang(lang);
  const matchedName = matched ? getLocalizedPoseName(matched, uiLang) : "";
  const activeName = activeReference ? getLocalizedPoseName(activeReference, uiLang) : "";
  const rawName = typeof shot.referenceName === "string" ? shot.referenceName.trim() : "";
  const name =
    uiLang === "EN" && matchedName
      ? matchedName
      : rawName || matchedName || activeName || t("gal.refFallback", uiLang);

  const imageDataUrl =
    typeof shot.referenceImageDataUrl === "string" && shot.referenceImageDataUrl
      ? shot.referenceImageDataUrl
      : matched?.imageDataUrl || activeReference?.imageDataUrl || null;

  const mirrorImage =
    typeof shot.refMirrored === "boolean" ? shot.refMirrored : Boolean(currentMirrorRef);

  return {
    name,
    imageDataUrl,
    landmarks: shot.refLandmarks || null,
    mirrorImage
  };
}

/**
 * Определяет отображаемый формат кадра для строки метаданных Галереи.
 * @param {ShotWithOptionalMeta | null | undefined} shot
 * @param {Partial<import("./types.js").AppSettings> | null | undefined} [settings]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveShotAspectLabel(shot, settings, lang = settings?.lang) {
  const raw =
    typeof shot?.aspectRatio === "string" && shot.aspectRatio.trim()
      ? shot.aspectRatio.trim()
      : typeof settings?.aspectRatio === "string" && settings.aspectRatio.trim()
        ? settings.aspectRatio.trim()
        : "4:3";
  if (raw === "full") return t("common.full", lang);
  return raw;
}

/**
 * Определяет подпись камеры строго в терминах «Передняя» / «Задняя» (`Front` / `Rear` в EN).
 * @param {ShotWithOptionalMeta | null | undefined} shot
 * @param {Partial<import("./types.js").AppSettings> | null | undefined} [settings]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveShotCameraLabel(shot, settings, lang = settings?.lang) {
  const front = t("common.front", lang);
  const rear = t("common.rear", lang);
  if (shot?.camera === "Передняя" || shot?.camera === "Front") return front;
  if (shot?.camera === "Задняя" || shot?.camera === "Rear") return rear;
  if (shot?.cameraFacing === "front" || shot?.cameraFacing === "user") return front;
  if (shot?.cameraFacing === "rear" || shot?.cameraFacing === "environment") return rear;
  if (shot?.cameraMirrored === true) return front;
  if (shot?.cameraMirrored === false) {
    if (settings?.defaultCamera === "front" && settings?.mirrorFrontCamera === false) return front;
    return rear;
  }
  return settings?.defaultCamera === "front" ? front : rear;
}

/**
 * Форматирует строку деталей метаданных Галереи (`Время — Формат, Камера`).
 * @param {string} timeLabel
 * @param {ShotWithOptionalMeta | null | undefined} shot
 * @param {Partial<import("./types.js").AppSettings> | null | undefined} [settings]
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatGalleryMetaDetails(timeLabel, shot, settings, lang = settings?.lang) {
  const safeTime = typeof timeLabel === "string" && timeLabel.trim() ? timeLabel.trim() : "--:--";
  const aspectLabel = resolveShotAspectLabel(shot, settings, lang);
  const cameraLabel = resolveShotCameraLabel(shot, settings, lang);
  return `${safeTime} — ${aspectLabel}, ${cameraLabel}`;
}

/**
 * Форматирование времени съемки HH:MM:SS без зависимости от локального формата дат.
 * @param {number} timestampMs
 * @returns {string}
 */
function formatShotTime(timestampMs) {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "--:--";
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return "--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/**
 * Подготовка безопасных метаданных выбранного снимка для шапки/панели Галереи.
 * @param {import("./types.js").CapturedShot} shot
 * @param {import("./types.js").CapturedShot[]} allShots
 * @param {string} referenceName
 * @param {Partial<import("./types.js").AppSettings> | null | undefined} [settings]
 * @param {unknown} [lang]
 * @returns {ShotMetadataView}
 */
export function formatShotMetadata(shot, allShots, referenceName, settings, lang = settings?.lang) {
  const total = allShots.length;
  const idx = allShots.findIndex((item) => item.id === shot.id);
  const takeNumber = idx >= 0 ? Math.max(1, total - idx) : 1;
  const rawScore = Number.isFinite(shot.score) ? Math.round(shot.score) : 0;
  const score = clamp(rawScore, 0, 100);
  const hasUserSkeleton = Array.isArray(shot.userLandmarks) && shot.userLandmarks.length > 0;
  const timeLabel = formatShotTime(shot.createdAt);
  const aspectLabel = resolveShotAspectLabel(shot, settings, lang);
  const cameraLabel = resolveShotCameraLabel(shot, settings, lang);

  return {
    referenceName: referenceName.trim() || t("gal.refFallback", lang),
    score,
    scoreLabel: t("gal.scoreLabel", lang, { score }),
    takeLabel: t("gal.takeLabel", lang, { n: takeNumber, total: Math.max(1, total) }),
    timeLabel,
    aspectLabel,
    cameraLabel,
    detailsLabel: `${timeLabel} — ${aspectLabel}, ${cameraLabel}`,
    hasUserSkeleton
  };
}
