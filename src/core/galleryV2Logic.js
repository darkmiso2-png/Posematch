import { t } from "./i18n.js";
import { getLocalizedPoseName } from "./i18nCatalogEn.js";
import { findPoseById } from "./poseCatalogLogic.js";
import { clamp } from "./poseMath.js";
import { isFaceTrackingMode, isSilhouetteTrackingMode } from "./trackingModeLogic.js";

/**
 * @typedef {"lock" | "hint" | "neutral"} AccuracyTier
 * @typedef {"free" | "deleted" | "unrecognized" | "detected" | "silhouette"} GalleryShotStatus
 * @typedef {"off" | "pip" | "split"} GalleryCompareMode
 *
 * @typedef {Object} GalleryShotView
 * @property {GalleryShotStatus} status
 * @property {string} title
 * @property {import("./types.js").PoseReference | null} pose
 * @property {number} score
 * @property {AccuracyTier} tier
 * @property {boolean} canCompareRef
 * @property {boolean} canXray
 * @property {boolean} showScore
 * @property {boolean} isUnrecognized
 * @property {import("./types.js").JointPoint[] | null} xrayLandmarks
 */

/** @type {Readonly<Record<AccuracyTier, string>>} */
const XRAY_TIER_COLOR = Object.freeze({
  lock: "#34D399",
  hint: "#FCD34D",
  neutral: "#F8FAFC"
});

/**
 * Возвращает цвет SVG-скелета X-Ray для порога точности кадра.
 * @param {AccuracyTier} tier
 * @returns {string}
 */
export function resolveXrayTierColor(tier) {
  return XRAY_TIER_COLOR[tier] || XRAY_TIER_COLOR.neutral;
}

/**
 * Определяет цветовой порог точности кадра:
 * >= 85% — lock (#34D399), 45–84% — hint (#FCD34D), < 45% — neutral (жемчуг).
 * @param {number} score
 * @returns {AccuracyTier}
 */
export function resolveAccuracyTier(score) {
  const safe = Number.isFinite(score) ? clamp(Math.round(score), 0, 100) : 0;
  if (safe >= 85) return "lock";
  if (safe >= 45) return "hint";
  return "neutral";
}

/**
 * Ищет актуальную позу из каталога и подборок по referenceId снимка.
 * @param {import("./types.js").CapturedShot | null | undefined} shot
 * @param {readonly import("./types.js").PoseReference[]} presets
 * @param {readonly import("./types.js").PoseReference[]} savedCalibrations
 * @param {readonly import("./ideasTypes.js").UserPack[]} [myPacks]
 * @returns {import("./types.js").PoseReference | null}
 */
function findShotPose(shot, presets, savedCalibrations, myPacks = []) {
  if (!shot || typeof shot.referenceId !== "string" || !shot.referenceId.trim()) {
    return null;
  }
  return findPoseById(shot.referenceId, { savedCalibrations, presets, myPacks });
}

/**
 * Вычисляет модель отображения кадра в Галерее v1.2 с учётом системных статусов.
 * @param {import("./types.js").CapturedShot} shot
 * @param {readonly import("./types.js").PoseReference[]} presets
 * @param {readonly import("./types.js").PoseReference[]} savedCalibrations
 * @param {readonly import("./ideasTypes.js").UserPack[]} [myPacks]
 * @param {unknown} [lang]
 * @returns {GalleryShotView}
 */
export function resolveGalleryShotView(
  shot,
  presets,
  savedCalibrations,
  myPacks = [],
  lang = "RU"
) {
  const score = Number.isFinite(shot.score) ? clamp(Math.round(shot.score), 0, 100) : 0;
  const tier = resolveAccuracyTier(score);
  const hasRefId = typeof shot.referenceId === "string" && shot.referenceId.trim().length > 0;
  const pose = hasRefId ? findShotPose(shot, presets, savedCalibrations, myPacks) : null;

  const xrayLandmarks =
    Array.isArray(shot.userLandmarks) && shot.userLandmarks.length > 0
      ? shot.userLandmarks
      : Array.isArray(shot.refLandmarks) && shot.refLandmarks.length > 0
        ? shot.refLandmarks
        : pose?.landmarks || null;

  if (!hasRefId) {
    return {
      status: "free",
      title: t("gal.freeShot", lang),
      pose: null,
      score,
      tier,
      canCompareRef: false,
      canXray: false,
      showScore: false,
      isUnrecognized: false,
      xrayLandmarks: null
    };
  }

  if (!pose) {
    return {
      status: "deleted",
      title: t("gal.poseDeleted", lang),
      pose: null,
      score,
      tier,
      canCompareRef: false,
      canXray: false,
      showScore: score > 0,
      isUnrecognized: false,
      xrayLandmarks: null
    };
  }

  const poseTitle = getLocalizedPoseName(pose, lang);
  if (isSilhouetteTrackingMode(shot) || isSilhouetteTrackingMode(pose)) {
    return {
      status: "silhouette",
      title: poseTitle,
      pose,
      score: 0,
      tier: "neutral",
      canCompareRef: true,
      canXray: false,
      showScore: false,
      isUnrecognized: false,
      xrayLandmarks: null
    };
  }

  if (score <= 0) {
    return {
      status: "unrecognized",
      title: poseTitle,
      pose,
      score: 0,
      tier: "neutral",
      canCompareRef: true,
      canXray: false,
      showScore: false,
      isUnrecognized: true,
      xrayLandmarks: null
    };
  }

  const isFace =
    isFaceTrackingMode(shot) || (shot.trackingMode === undefined && isFaceTrackingMode(pose));
  if (isFace) {
    const canFaceXray = Boolean(score > 0 && (score >= 96 || shot.breakdown?.reasons?.length));
    return {
      status: "detected",
      title: poseTitle,
      pose,
      score,
      tier,
      canCompareRef: true,
      canXray: canFaceXray,
      showScore: score > 0,
      isUnrecognized: false,
      xrayLandmarks: null
    };
  }

  return {
    status: "detected",
    title: poseTitle,
    pose,
    score,
    tier,
    canCompareRef: true,
    canXray: true,
    showScore: true,
    isUnrecognized: false,
    xrayLandmarks
  };
}

/**
 * Контекстный подзаголовок в шапке Галереи v1.3 (`RU | EN`).
 * @param {GalleryShotView | null} view
 * @param {GalleryCompareMode} compareMode
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getGallerySubhint(view, compareMode, lang = "RU") {
  if (!view) return "";
  if (view.status === "free") return t("gal.sub.free", lang);
  if (view.status === "deleted") return t("gal.sub.deleted", lang);
  if (view.status === "silhouette") return t("gal.sub.sil", lang);
  if (!view.canCompareRef) return "";
  if (view.isUnrecognized) return t("gal.sub.unrec", lang);
  if (compareMode === "split") return t("gal.sub.split", lang);
  return t("gal.sub.default", lang);
}

/**
 * Подпись кнопки сравнения «Эталон» для текущего режима (`off | pip | split`).
 * @param {GalleryCompareMode} compareMode
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getCompareButtonLabel(compareMode, lang = "RU") {
  if (compareMode === "pip") return t("gal.comparePip", lang);
  return "50/50";
}

/**
 * Переход состояния сравнения «Эталон ↔ Твой кадр»:
 * - кнопка «50/50»: 1-клик `off <-> split`;
 * - тап по PiP-карточке (legacy): `pip -> split`, иначе `off`.
 * @param {GalleryCompareMode} current
 * @param {"button" | "pip"} trigger
 * @returns {GalleryCompareMode}
 */
export function nextCompareMode(current, trigger) {
  if (trigger === "button") {
    return current === "split" ? "off" : "split";
  }
  return current === "pip" ? "split" : "off";
}

/**
 * Определяет необходимость автосброса оверлеев при переключении на другой кадр.
 * @param {GalleryShotView | null} view
 * @returns {{ resetCompare: boolean, resetXray: boolean }}
 */
export function shouldResetGalleryOverlays(view) {
  if (!view) {
    return { resetCompare: true, resetXray: true };
  }
  return {
    resetCompare: !view.canCompareRef || view.isUnrecognized,
    resetXray: !view.canXray
  };
}

/**
 * Вычисляет ID «Лучших дублей» для групп из 2+ кадров с одинаковым referenceId и score > 0.
 * При равной точности побеждает самый свежий кадр (больший createdAt, затем меньший индекс).
 * @param {readonly import("./types.js").CapturedShot[]} shots
 * @returns {Set<string>}
 */
export function computeBestTakeShotIds(shots) {
  /** @type {Map<string, Array<{ shot: import("./types.js").CapturedShot, score: number, ts: number, index: number }>>} */
  const grouped = new Map();

  for (let i = 0; i < shots.length; i += 1) {
    const sh = shots[i];
    const refId = typeof sh.referenceId === "string" ? sh.referenceId.trim() : "";
    const score = Number.isFinite(sh.score) ? clamp(Math.round(sh.score), 0, 100) : 0;
    if (!refId || score <= 0) continue;

    const ts = Number.isFinite(sh.createdAt) ? sh.createdAt : 0;
    const entry = { shot: sh, score, ts, index: i };
    const list = grouped.get(refId);
    if (list) list.push(entry);
    else grouped.set(refId, [entry]);
  }

  /** @type {Set<string>} */
  const winners = new Set();
  for (const list of grouped.values()) {
    if (list.length < 2) continue;
    let best = list[0];
    for (let i = 1; i < list.length; i += 1) {
      const candidate = list[i];
      if (
        candidate.score > best.score ||
        (candidate.score === best.score && candidate.ts > best.ts) ||
        (candidate.score === best.score && candidate.ts === best.ts && candidate.index < best.index)
      ) {
        best = candidate;
      }
    }
    winners.add(best.shot.id);
  }
  return winners;
}

/**
 * Форматирует компактную подпись времени съёмки для строки метаданных (`RU | EN`).
 * @param {number} timestampMs
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatGalleryMetaTime(timestampMs, lang = "RU") {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "--:--";
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return "--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) return t("gal.todayTime", lang, { hh, mm });
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mo}, ${hh}:${mm}`;
}
