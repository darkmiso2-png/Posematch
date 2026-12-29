import { FRAMING_LABELS } from "./constants.js";
import { normalizeUiLang, t } from "./i18n.js";
import { getLocalizedFramingLabel } from "./i18nCatalogEn.js";
import { IDEA_PACKS } from "./ideaPacksData.js";
import { resolveLegacyIdeaPackId } from "./legacyMigrationLogic.js";
import { pluralPoses } from "./poseCatalogLogic.js";
import { clamp, cloneLandmarks } from "./poseMath.js";
import {
  MAX_POSE_LABEL_LENGTH,
  VALID_POSE_CATEGORIES,
  VALID_POSE_FRAMINGS,
  VALID_POSE_SOURCES,
  sanitizeCssBackground,
  sanitizeCssPhotoPosition,
  sanitizeImageDataUrl,
  sanitizePhotoUrl,
  sanitizePoseLandmarks,
  sanitizeSafeId,
  sanitizeTimestampMs,
  sanitizeUserText
} from "./poseSanitizer.js";
import { PRESET_DEFINITIONS } from "./presetData.js";
import { normalizeTrackingMode } from "./trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "./waveBSanitizerHelpers.js";

export const MY_PACKS_STORAGE_KEY = "pozy_my_packs_v1";

export const CUSTOM_PACK_ACCENT_BG =
  "radial-gradient(circle at 76% 24%, var(--coat-ambient-1), transparent 54%), radial-gradient(circle at 22% 80%, var(--coat-ambient-2), transparent 56%), linear-gradient(156deg, #1E2330 0%, #10131B 100%)";

/** @param {readonly import("./types.js").PoseReference[]} poses @param {unknown} [lang] @returns {string} */
export function summarizePackFraming(poses, lang = "RU") {
  const isEn = normalizeUiLang(lang) === "EN";
  const unique = Array.from(
    new Set(
      poses
        .map((p) =>
          isEn && p.framing
            ? getLocalizedFramingLabel(p.framing, "EN")
            : p.framingLabel || (p.framing ? getLocalizedFramingLabel(p.framing, lang) : "")
        )
        .filter(Boolean)
    )
  );
  return unique.length === 1 ? unique[0] : t("packs.customSummary", lang);
}

/**
 * Создаёт глубокую копию позы для безопасного хранения в UserPack.
 * @param {import("./types.js").PoseReference} pose
 * @returns {import("./types.js").PoseReference}
 */
function clonePackPose(pose) {
  return {
    ...pose,
    landmarks: cloneLandmarks(pose.landmarks),
    autoLandmarks: cloneLandmarks(pose.autoLandmarks || pose.landmarks),
    ...(pose.worldLandmarks ? { worldLandmarks: cloneLandmarks(pose.worldLandmarks) } : {})
  };
}

/**
 * Создаёт пользовательскую подборку `UserPack` из каталожной подборки `IdeaPack`.
 * @param {import("./ideasTypes.js").IdeaPack} pack
 * @param {number} [now]
 * @returns {import("./ideasTypes.js").UserPack}
 */
export function createUserPackFromIdea(pack, now = Date.now()) {
  const safeNow = sanitizeTimestampMs(now, Date.now());
  return {
    id: pack.id,
    source: "idea",
    ideaPackId: pack.id,
    title: pack.title,
    author: pack.author,
    framingSummary: pack.framingSummary,
    accentBg: pack.accentBg,
    ...(pack.coverPhotoUrl ? { coverPhotoUrl: pack.coverPhotoUrl } : {}),
    ...(pack.photoPosition ? { photoPosition: pack.photoPosition } : {}),
    poses: pack.poses.map(clonePackPose),
    createdAt: safeNow
  };
}

/**
 * Создаёт кастомную подборку пользователя из выбранных поз.
 * @param {string} title
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @param {number} [now]
 * @param {unknown} [lang]
 * @returns {import("./ideasTypes.js").UserPack}
 */
export function createCustomUserPack(title, poses, now = Date.now(), lang = "RU") {
  const safeNow = sanitizeTimestampMs(now, Date.now());
  const cleanTitle = sanitizeUserText(title, MAX_POSE_LABEL_LENGTH);
  const safeTitle =
    cleanTitle || t("packs.defaultTitle", lang, { count: pluralPoses(poses.length, lang) });
  const first = poses[0];
  const coverUrl = sanitizePhotoUrl(first?.photoUrl) || sanitizePhotoUrl(first?.imageDataUrl);
  const photoPosition = sanitizeCssPhotoPosition(first?.photoPosition);
  return {
    id: `custom-pack-${safeNow}`,
    source: "custom",
    title: safeTitle,
    framingSummary: summarizePackFraming(poses, lang),
    accentBg: CUSTOM_PACK_ACCENT_BG,
    ...(coverUrl ? { coverPhotoUrl: coverUrl } : {}),
    ...(photoPosition ? { photoPosition } : {}),
    poses: poses.map(clonePackPose),
    createdAt: safeNow
  };
}

/**
 * Проверяет наличие подборки идей в списке по `id` или `ideaPackId` и добавляет без дублей.
 * @param {readonly import("./ideasTypes.js").UserPack[]} packs
 * @param {import("./ideasTypes.js").IdeaPack} ideaPack
 * @param {number} [now]
 * @returns {{ packs: import("./ideasTypes.js").UserPack[], added: boolean, pack: import("./ideasTypes.js").UserPack }}
 */
export function addIdeaPackToList(packs, ideaPack, now = Date.now()) {
  const existing = packs.find(
    (item) =>
      item.id === ideaPack.id ||
      (item.source === "idea" && (item.ideaPackId === ideaPack.id || item.id === ideaPack.id))
  );
  if (existing) {
    return { packs: [...packs], added: false, pack: existing };
  }
  const nextPack = createUserPackFromIdea(ideaPack, now);
  return { packs: [nextPack, ...packs], added: true, pack: nextPack };
}

/**
 * Удаляет подборку пользователя по ID.
 * @param {readonly import("./ideasTypes.js").UserPack[]} packs
 * @param {string} packId
 * @returns {{ packs: import("./ideasTypes.js").UserPack[], removed: import("./ideasTypes.js").UserPack | null }}
 */
export function removeUserPackFromList(packs, packId) {
  const target = packs.find((item) => item.id === packId) || null;
  if (!target) {
    return { packs: [...packs], removed: null };
  }
  return {
    packs: packs.filter((item) => item.id !== packId),
    removed: target
  };
}

/**
 * Валидация и нормализация сохранённой позы внутри кастомной подборки.
 * Сохраняет `worldLandmarks`, `source` и `category`, санитизирует URL, CSS и текст.
 * @param {unknown} raw
 * @param {Map<string, string>} knownPhotoMap
 * @returns {import("./types.js").PoseReference | null}
 */
function sanitizePackPose(raw, knownPhotoMap) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const id = sanitizeSafeId(obj.id);
  const rawName =
    typeof obj.name === "string" ? obj.name : typeof obj.title === "string" ? obj.title : "";
  const name = sanitizeUserText(rawName, MAX_POSE_LABEL_LENGTH);
  if (!id || !name) return null;

  const landmarks = sanitizePoseLandmarks(obj.landmarks);
  if (!landmarks) return null;

  const source =
    typeof obj.source === "string" && VALID_POSE_SOURCES.has(obj.source)
      ? /** @type {import("./types.js").ReferenceSource} */ (obj.source)
      : "custom";
  const category =
    typeof obj.category === "string" && VALID_POSE_CATEGORIES.has(obj.category)
      ? /** @type {import("./types.js").PresetCategory} */ (obj.category)
      : "saved";
  const framing =
    typeof obj.framing === "string" && VALID_POSE_FRAMINGS.has(obj.framing)
      ? /** @type {import("./types.js").PoseFraming} */ (obj.framing)
      : "full";
  const framingLabel =
    sanitizeUserText(obj.framingLabel, MAX_POSE_LABEL_LENGTH) || FRAMING_LABELS[framing];
  const photoUrl = sanitizePhotoUrl(obj.photoUrl) || sanitizePhotoUrl(knownPhotoMap.get(id));
  const photoPosition = sanitizeCssPhotoPosition(obj.photoPosition);
  const bg = sanitizeCssBackground(obj.bg);
  const imageDataUrl = sanitizeImageDataUrl(obj.imageDataUrl) ?? "";
  const aspect =
    typeof obj.aspect === "number" && Number.isFinite(obj.aspect) && obj.aspect > 0
      ? clamp(obj.aspect, 0.2, 5)
      : 0.75;
  const autoLandmarks = sanitizePoseLandmarks(obj.autoLandmarks) || cloneLandmarks(landmarks);
  const worldLandmarks = sanitizePoseLandmarks(obj.worldLandmarks, { isWorld: true });
  const createdAt = sanitizeTimestampMs(obj.createdAt, 0);
  const faceData = sanitizeFaceReferencePose(obj.faceData);
  const faceGuideStyle =
    obj.faceGuideStyle !== undefined ? sanitizeFaceGuideStyle(obj.faceGuideStyle) : undefined;
  const targetPitchDeg = sanitizeTargetPitchDeg(obj.targetPitchDeg);

  return {
    id,
    name,
    source,
    category,
    framing,
    framingLabel,
    favorite: Boolean(obj.favorite),
    isCustom: Boolean(obj.isCustom),
    imageDataUrl,
    ...(photoUrl ? { photoUrl } : {}),
    ...(photoPosition ? { photoPosition } : {}),
    ...(bg ? { bg } : {}),
    aspect,
    landmarks,
    autoLandmarks,
    ...(worldLandmarks ? { worldLandmarks } : {}),
    autoDetected: obj.autoDetected !== false,
    trackingMode: normalizeTrackingMode(obj.trackingMode),
    ...(faceData ? { faceData } : {}),
    ...(faceGuideStyle ? { faceGuideStyle } : {}),
    ...(targetPitchDeg !== null ? { targetPitchDeg } : {}),
    createdAt
  };
}

/**
 * Безопасный парсер `pozy_my_packs_v1`: гидратирует `source === "idea"` из `IDEA_PACKS`,
 * защищает от дублей, битого JSON и недоверенных URL/CSS/текстовых полей.
 * @param {string | null | undefined} rawJson
 * @param {readonly import("./ideasTypes.js").IdeaPack[]} [ideaPacks]
 * @param {readonly { id: string, photoUrl?: string }[]} [knownPoses]
 * @returns {import("./ideasTypes.js").UserPack[]}
 */
export function parseMyPacksJson(rawJson, ideaPacks = IDEA_PACKS, knownPoses = PRESET_DEFINITIONS) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return [];
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const knownPhotoMap = new Map(
    knownPoses
      .filter((p) => Boolean(p.photoUrl))
      .map((p) => [p.id, /** @type {string} */ (p.photoUrl)])
  );
  /** @type {import("./ideasTypes.js").UserPack[]} */
  const valid = [];
  /** @type {Set<string>} */
  const seenIds = new Set();

  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const candidate = /** @type {Record<string, unknown>} */ (item);
    const id = sanitizeSafeId(candidate.id);
    if (!id || seenIds.has(id)) continue;
    if (candidate.source !== "idea" && candidate.source !== "custom") continue;

    const createdAt = sanitizeTimestampMs(candidate.createdAt, Date.now());

    if (candidate.source === "idea") {
      const lookupId = resolveLegacyIdeaPackId(sanitizeSafeId(candidate.ideaPackId) || id);
      const ideaSource = ideaPacks.find((pack) => pack.id === lookupId);
      if (ideaSource) {
        if (seenIds.has(ideaSource.id)) continue;
        seenIds.add(ideaSource.id);
        valid.push(createUserPackFromIdea(ideaSource, createdAt));
        continue;
      }
    }

    if (typeof candidate.title !== "string" || !Array.isArray(candidate.poses)) continue;

    const cleanPoses = candidate.poses
      .map((pose) => sanitizePackPose(pose, knownPhotoMap))
      .filter((pose) => pose !== null);
    if (cleanPoses.length === 0) continue;

    seenIds.add(id);
    const cleanTitle =
      sanitizeUserText(candidate.title, MAX_POSE_LABEL_LENGTH) ||
      `Подборка (${pluralPoses(cleanPoses.length)})`;
    const cleanAuthor = sanitizeUserText(candidate.author, MAX_POSE_LABEL_LENGTH);
    const cleanFramingSummary =
      sanitizeUserText(candidate.framingSummary, MAX_POSE_LABEL_LENGTH) ||
      summarizePackFraming(cleanPoses);
    const cleanIdeaPackId = sanitizeSafeId(candidate.ideaPackId);
    const first = cleanPoses[0];
    const coverPhotoUrl =
      sanitizePhotoUrl(candidate.coverPhotoUrl) || sanitizePhotoUrl(first?.photoUrl);
    const photoPosition =
      sanitizeCssPhotoPosition(candidate.photoPosition) ||
      sanitizeCssPhotoPosition(first?.photoPosition);
    const accentBg = sanitizeCssBackground(candidate.accentBg) || CUSTOM_PACK_ACCENT_BG;

    valid.push({
      id,
      source: candidate.source,
      ...(cleanIdeaPackId ? { ideaPackId: cleanIdeaPackId } : {}),
      title: cleanTitle,
      ...(cleanAuthor ? { author: cleanAuthor } : {}),
      framingSummary: cleanFramingSummary,
      accentBg,
      ...(coverPhotoUrl ? { coverPhotoUrl } : {}),
      ...(photoPosition ? { photoPosition } : {}),
      poses: cleanPoses,
      createdAt
    });
  }

  return valid;
}
