import { FRAMING_LABELS } from "./constants.js";
import { normalizeUiLang, t } from "./i18n.js";
import { autoTagPose } from "./poseAutoTagger.js";
import { clamp, cloneLandmarks, createDefaultSkeleton } from "./poseMath.js";
import {
  CALIBRATION_NAME_MAX_LENGTH,
  MAX_POSE_LABEL_LENGTH,
  VALID_POSE_CATEGORIES,
  VALID_POSE_FRAMINGS,
  isSafeRasterDataUrl,
  sanitizeCssBackground,
  sanitizeCssPhotoPosition,
  sanitizeImageDataUrl,
  sanitizePhotoUrl,
  sanitizePoseLandmarks,
  sanitizeSafeId,
  sanitizeUserText
} from "./poseSanitizer.js";
import {
  IMPORT_JSON_MAX_BYTES,
  IMPORT_JSON_MAX_POSES,
  getUtf8ByteLength
} from "./shareTargetLogic.js";
import { normalizeTrackingMode, resolvePoseTrackingMode } from "./trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "./waveBSanitizerHelpers.js";

const VALID_APPS = new Set(["Pozy", "PoseMatch"]);
const FRAMING_CAT = /** @type {const} */ ({
  full: "fullbody",
  waist: "portrait",
  closeup: "portrait"
});

/**
 * Текст тоста экспорта («Коллекция из N поз(ы) скопирована» / «Collection of N pose(s) copied»).
 * @param {number} count
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatExportToastText(count, lang = "RU") {
  const safe = Math.max(0, Math.floor(count));
  const word =
    normalizeUiLang(lang) === "EN"
      ? safe === 1
        ? "pose"
        : "poses"
      : safe % 10 === 1 && safe % 100 !== 11
        ? "позы"
        : "поз";
  return t("imp.exportToast", lang, { count: `${safe} ${word}` });
}

/**
 * Формирует имя файла полного экспорта коллекции поз (`pozy-poses-YYYY-MM-DD.json`).
 * @param {Date} [date]
 * @returns {string}
 */
export function buildPosesExportFilename(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `pozy-poses-${y}-${m}-${d}.json`;
}

/**
 * Сериализует коллекцию поз в JSON-строку формата Pozy.
 * По умолчанию (`includeDataUrls: false`) вырезает тяжёлые `data:` base64 URL для буфера обмена,
 * а при `includeDataUrls: true` сохраняет безопасные растровые фото для экспорта в `.json` файл.
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {{ includeDataUrls?: boolean }} [options]
 * @returns {string}
 */
export function serializePosesCollection(poses, options = {}) {
  const includeDataUrls = Boolean(options.includeDataUrls);
  return JSON.stringify({
    app: "Pozy",
    poses: poses.map((pose) => {
      const framing =
        pose.framing && VALID_POSE_FRAMINGS.has(pose.framing)
          ? pose.framing
          : pose.category === "portrait"
            ? "waist"
            : "full";
      const rawPhotoUrl =
        typeof pose.photoUrl === "string" && pose.photoUrl.trim()
          ? pose.photoUrl.trim()
          : undefined;
      const sanitizedPhoto = rawPhotoUrl ? sanitizePhotoUrl(rawPhotoUrl) : undefined;
      const safePhotoUrl =
        sanitizedPhoto && (includeDataUrls || !sanitizedPhoto.startsWith("data:"))
          ? rawPhotoUrl && !rawPhotoUrl.startsWith("data:")
            ? rawPhotoUrl
            : sanitizedPhoto
          : undefined;
      const safeImageDataUrl =
        includeDataUrls && isSafeRasterDataUrl(pose.imageDataUrl)
          ? pose.imageDataUrl.trim()
          : undefined;
      const safeBg = sanitizeCssBackground(pose.bg);
      const safePhotoPos = sanitizeCssPhotoPosition(pose.photoPosition);
      return {
        id: pose.id,
        title: pose.name,
        name: pose.name,
        category: pose.category,
        framing,
        framingLabel: pose.framingLabel || FRAMING_LABELS[framing],
        favorite: Boolean(pose.favorite),
        ...(pose.isCustom ? { isCustom: true } : {}),
        ...(safeBg ? { bg: safeBg } : {}),
        aspect: pose.aspect,
        ...(safeImageDataUrl ? { imageDataUrl: safeImageDataUrl } : {}),
        ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
        ...(safePhotoPos ? { photoPosition: safePhotoPos } : {}),
        trackingMode: resolvePoseTrackingMode(pose),
        ...(pose.faceData ? { faceData: pose.faceData } : {}),
        ...(pose.faceGuideStyle ? { faceGuideStyle: pose.faceGuideStyle } : {}),
        ...(typeof pose.targetPitchDeg === "number" ? { targetPitchDeg: pose.targetPitchDeg } : {}),
        landmarks: pose.landmarks,
        ...(pose.worldLandmarks ? { worldLandmarks: pose.worldLandmarks } : {})
      };
    })
  });
}

/**
 * @param {Record<string, unknown>} item
 * @param {import("./types.js").PoseReference | undefined} existing
 * @returns {import("./types.js").PresetCategory}
 */
function resolveCategory(item, existing) {
  if (typeof item.category === "string" && VALID_POSE_CATEGORIES.has(item.category)) {
    return /** @type {import("./types.js").PresetCategory} */ (item.category);
  }
  if (item.framing === "full" || item.framing === "waist" || item.framing === "closeup") {
    return FRAMING_CAT[item.framing];
  }
  return existing?.category || "saved";
}

/**
 * Парсит JSON коллекции поз ("Pozy" или "PoseMatch") с проверкой лимитов (`<= 5 МБ` UTF-8, `<= 200` поз)
 * и возвращает структурированную причину отказа при нарушении формата или лимитов.
 * @param {string} raw
 * @param {readonly import("./types.js").PoseReference[]} catalog
 * @param {unknown} [lang]
 * @returns {
 *   | { ok: true, poses: import("./types.js").PoseReference[], importedCount: number }
 *   | { ok: false, reason: "empty" | "size" | "limit" | "invalid", error: string }
 * }
 */
export function parseImportedPosesJsonWithReason(raw, catalog, lang = "RU") {
  const readErr = t("imp.readErr", lang);
  const limitErr = t("imp.limitErr", lang);
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, reason: "empty", error: readErr };
  if (getUtf8ByteLength(raw) > IMPORT_JSON_MAX_BYTES) {
    return { ok: false, reason: "size", error: limitErr };
  }
  try {
    const parsed = /** @type {unknown} */ (JSON.parse(raw));
    if (!parsed || typeof parsed !== "object")
      return { ok: false, reason: "invalid", error: readErr };

    /** @type {unknown[] | null} */
    let list = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else {
      const obj = /** @type {Record<string, unknown>} */ (parsed);
      if (obj.app !== undefined && (typeof obj.app !== "string" || !VALID_APPS.has(obj.app))) {
        return { ok: false, reason: "invalid", error: readErr };
      }
      if (Array.isArray(obj.poses)) list = obj.poses;
    }
    if (!list || list.length === 0) return { ok: false, reason: "invalid", error: readErr };
    if (list.length > IMPORT_JSON_MAX_POSES) return { ok: false, reason: "limit", error: limitErr };

    /** @type {import("./types.js").PoseReference[]} */
    const hydrated = [];

    for (let i = 0; i < list.length; i += 1) {
      const entry = list[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = /** @type {Record<string, unknown>} */ (entry);
      const rawTitle =
        typeof item.title === "string"
          ? item.title
          : typeof item.name === "string"
            ? item.name
            : "";
      const title = sanitizeUserText(rawTitle, CALIBRATION_NAME_MAX_LENGTH);
      if (!title) continue;

      const id = sanitizeSafeId(item.id) || `imported-pose-${i + 1}`;
      const existing = catalog.find((p) => p.id === id);

      const rawLm = item.landmarks !== undefined ? item.landmarks : item.joints;
      const hasExplicitLm = rawLm !== undefined;
      const lm = hasExplicitLm ? sanitizePoseLandmarks(rawLm) : null;
      if (hasExplicitLm && !lm) continue;

      const landmarks =
        lm || (existing ? cloneLandmarks(existing.landmarks) : createDefaultSkeleton());
      const worldLandmarks =
        sanitizePoseLandmarks(item.worldLandmarks, { isWorld: true }) ||
        (existing?.worldLandmarks ? cloneLandmarks(existing.worldLandmarks) : undefined);

      const cleanImportedImg = sanitizeImageDataUrl(item.imageDataUrl);
      const fallbackExistingImg = sanitizeImageDataUrl(existing?.imageDataUrl) || "";
      const imageDataUrl = cleanImportedImg || fallbackExistingImg;

      const photoUrl = sanitizePhotoUrl(item.photoUrl) || sanitizePhotoUrl(existing?.photoUrl);
      const photoPosition =
        sanitizeCssPhotoPosition(item.photoPosition) ||
        sanitizeCssPhotoPosition(existing?.photoPosition);
      const aspect =
        typeof item.aspect === "number" && Number.isFinite(item.aspect) && item.aspect > 0
          ? clamp(item.aspect, 0.2, 5)
          : existing?.aspect || 0.75;

      const framing =
        typeof item.framing === "string" && VALID_POSE_FRAMINGS.has(item.framing)
          ? /** @type {import("./types.js").PoseFraming} */ (item.framing)
          : existing?.framing ||
            (lm
              ? autoTagPose(landmarks, { aspect }).framing
              : resolveCategory(item, existing) === "portrait"
                ? "waist"
                : "full");
      const framingLabel =
        sanitizeUserText(item.framingLabel, MAX_POSE_LABEL_LENGTH) ||
        existing?.framingLabel ||
        FRAMING_LABELS[framing];
      const favorite =
        typeof item.favorite === "boolean" ? item.favorite : Boolean(existing?.favorite);
      const isCustom = existing ? Boolean(existing.isCustom) : item.isCustom !== false;
      const bg = sanitizeCssBackground(item.bg) || sanitizeCssBackground(existing?.bg);
      const rawTrackingMode =
        item.trackingMode === "skeleton" ||
        item.trackingMode === "silhouette" ||
        item.trackingMode === "face"
          ? item.trackingMode
          : existing?.trackingMode;
      const trackingMode = normalizeTrackingMode(rawTrackingMode);
      const faceData =
        sanitizeFaceReferencePose(item.faceData) || sanitizeFaceReferencePose(existing?.faceData);
      const faceGuideStyle =
        item.faceGuideStyle !== undefined
          ? sanitizeFaceGuideStyle(item.faceGuideStyle)
          : existing?.faceGuideStyle;
      const targetPitchDeg =
        item.targetPitchDeg !== undefined
          ? sanitizeTargetPitchDeg(item.targetPitchDeg)
          : sanitizeTargetPitchDeg(existing?.targetPitchDeg);

      hydrated.push({
        id,
        name: title,
        source: existing?.source === "preset" ? "preset" : "custom",
        category: resolveCategory(item, existing),
        framing,
        framingLabel,
        favorite,
        isCustom,
        imageDataUrl,
        ...(photoUrl ? { photoUrl } : {}),
        ...(photoPosition ? { photoPosition } : {}),
        ...(bg ? { bg } : {}),
        aspect,
        landmarks,
        autoLandmarks: cloneLandmarks(landmarks),
        ...(worldLandmarks ? { worldLandmarks } : {}),
        autoDetected: existing ? existing.autoDetected : Boolean(lm),
        trackingMode,
        ...(faceData ? { faceData } : {}),
        ...(faceGuideStyle ? { faceGuideStyle } : {}),
        ...(targetPitchDeg !== null ? { targetPitchDeg } : {}),
        createdAt: existing?.createdAt || Date.now()
      });
    }

    return hydrated.length > 0
      ? { ok: true, poses: hydrated, importedCount: hydrated.length }
      : { ok: false, reason: "invalid", error: readErr };
  } catch {
    return { ok: false, reason: "invalid", error: readErr };
  }
}

/**
 * Совместимая обёртка для парсинга JSON коллекции поз ("Pozy" / "PoseMatch").
 * @param {string} raw
 * @param {readonly import("./types.js").PoseReference[]} catalog
 * @param {unknown} [lang]
 * @returns {{ poses: import("./types.js").PoseReference[], importedCount: number } | null}
 */
export function parseImportedPosesJson(raw, catalog, lang = "RU") {
  const res = parseImportedPosesJsonWithReason(raw, catalog, lang);
  return res.ok ? { poses: res.poses, importedCount: res.importedCount } : null;
}
