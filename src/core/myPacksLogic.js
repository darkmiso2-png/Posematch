import { FRAMING_LABELS, TOTAL_LANDMARKS } from "./constants.js";
import { IDEA_PACKS } from "./ideaPacksData.js";
import { normalizeLegacyAssetPhotoUrl } from "./legacyMigrationLogic.js";
import { pluralPoses } from "./poseCatalogLogic.js";
import { clamp, cloneLandmarks } from "./poseMath.js";
import { PRESET_DEFINITIONS } from "./presetData.js";

export const MY_PACKS_STORAGE_KEY = "pozy_my_packs_v1";

export const CUSTOM_PACK_ACCENT_BG =
  "radial-gradient(circle at 76% 24%, var(--coat-ambient-1), transparent 54%), radial-gradient(circle at 22% 80%, var(--coat-ambient-2), transparent 56%), linear-gradient(156deg, #1E2330 0%, #10131B 100%)";

const VALID_FRAMINGS = new Set(["full", "waist", "closeup"]);

/**
 * Единая подпись крупности для пользовательской подборки.
 * @param {readonly import("./types.js").PoseReference[]} poses
 * @returns {string}
 */
export function summarizePackFraming(poses) {
  const uniqueLabels = Array.from(
    new Set(
      poses
        .map((p) => p.framingLabel || (p.framing ? FRAMING_LABELS[p.framing] : ""))
        .filter(Boolean)
    )
  );
  if (uniqueLabels.length === 1) return uniqueLabels[0];
  return "Своя подборка";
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
  const safeNow = Number.isFinite(now) && now > 0 ? now : Date.now();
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
 * @returns {import("./ideasTypes.js").UserPack}
 */
export function createCustomUserPack(title, poses, now = Date.now()) {
  const safeNow = Number.isFinite(now) && now > 0 ? now : Date.now();
  const cleanTitle = (typeof title === "string" ? title : "").trim();
  const safeTitle = cleanTitle || `Подборка · ${pluralPoses(poses.length)}`;
  const first = poses[0];
  const coverUrl = first?.photoUrl || first?.imageDataUrl || "";
  return {
    id: `custom-pack-${safeNow}`,
    source: "custom",
    title: safeTitle,
    framingSummary: summarizePackFraming(poses),
    accentBg: CUSTOM_PACK_ACCENT_BG,
    ...(coverUrl ? { coverPhotoUrl: coverUrl } : {}),
    ...(first?.photoPosition ? { photoPosition: first.photoPosition } : {}),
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
 * Валидация массива 33 точек скелета.
 * @param {unknown} raw
 * @returns {import("./types.js").JointPoint[] | null}
 */
function sanitizePackLandmarks(raw) {
  if (!Array.isArray(raw) || raw.length !== TOTAL_LANDMARKS) return null;
  /** @type {import("./types.js").JointPoint[]} */
  const clean = [];
  for (const pt of raw) {
    if (!pt || typeof pt !== "object") return null;
    const obj = /** @type {Record<string, unknown>} */ (pt);
    if (typeof obj.x !== "number" || !Number.isFinite(obj.x)) return null;
    if (typeof obj.y !== "number" || !Number.isFinite(obj.y)) return null;
    const z = typeof obj.z === "number" && Number.isFinite(obj.z) ? obj.z : 0;
    const visibility =
      typeof obj.visibility === "number" && Number.isFinite(obj.visibility)
        ? clamp(obj.visibility, 0, 1)
        : 1;
    clean.push({
      x: clamp(obj.x, 0, 1),
      y: clamp(obj.y, 0, 1),
      z,
      visibility
    });
  }
  return clean;
}

/**
 * Валидация и нормализация сохранённой позы внутри кастомной подборки.
 * @param {unknown} raw
 * @param {Map<string, string>} knownPhotoMap
 * @returns {import("./types.js").PoseReference | null}
 */
function sanitizePackPose(raw, knownPhotoMap) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const rawName =
    typeof obj.name === "string" ? obj.name : typeof obj.title === "string" ? obj.title : "";
  const name = rawName.trim();
  if (!id || !name) return null;

  const landmarks = sanitizePackLandmarks(obj.landmarks);
  if (!landmarks) return null;

  const framing =
    typeof obj.framing === "string" && VALID_FRAMINGS.has(obj.framing)
      ? /** @type {import("./types.js").PoseFraming} */ (obj.framing)
      : "full";
  const framingLabel =
    typeof obj.framingLabel === "string" && obj.framingLabel.trim()
      ? obj.framingLabel.trim()
      : FRAMING_LABELS[framing];
  const rawPhotoUrl =
    typeof obj.photoUrl === "string" && obj.photoUrl.trim()
      ? obj.photoUrl.trim()
      : knownPhotoMap.get(id);
  const photoUrl = rawPhotoUrl ? normalizeLegacyAssetPhotoUrl(rawPhotoUrl) : undefined;
  const photoPosition =
    typeof obj.photoPosition === "string" && obj.photoPosition.trim()
      ? obj.photoPosition.trim()
      : undefined;
  const bg = typeof obj.bg === "string" && obj.bg.trim() ? obj.bg.trim() : undefined;
  const imageDataUrl = typeof obj.imageDataUrl === "string" ? obj.imageDataUrl : "";
  const aspect =
    typeof obj.aspect === "number" && Number.isFinite(obj.aspect) && obj.aspect > 0
      ? clamp(obj.aspect, 0.2, 5)
      : 0.75;
  const autoLandmarks = sanitizePackLandmarks(obj.autoLandmarks) || cloneLandmarks(landmarks);
  const createdAt =
    typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) && obj.createdAt > 0
      ? obj.createdAt
      : 0;

  return {
    id,
    name,
    source: "custom",
    category: "saved",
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
    autoDetected: obj.autoDetected !== false,
    createdAt
  };
}

/**
 * Безопасный парсер `pozy_my_packs_v1`: гидратирует `source === "idea"` из `IDEA_PACKS`,
 * защищает от дублей и битого JSON.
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
    const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
    if (!id || seenIds.has(id)) continue;
    if (candidate.source !== "idea" && candidate.source !== "custom") continue;
    if (typeof candidate.title !== "string" || !Array.isArray(candidate.poses)) continue;

    const createdAt =
      typeof candidate.createdAt === "number" && Number.isFinite(candidate.createdAt)
        ? candidate.createdAt
        : Date.now();

    if (candidate.source === "idea") {
      const lookupId =
        typeof candidate.ideaPackId === "string" && candidate.ideaPackId.trim()
          ? candidate.ideaPackId.trim()
          : id;
      const ideaSource = ideaPacks.find((pack) => pack.id === lookupId);
      if (ideaSource) {
        if (seenIds.has(ideaSource.id)) continue;
        seenIds.add(ideaSource.id);
        valid.push(createUserPackFromIdea(ideaSource, createdAt));
        continue;
      }
    }

    const cleanPoses = candidate.poses
      .map((pose) => sanitizePackPose(pose, knownPhotoMap))
      .filter((pose) => pose !== null);
    if (cleanPoses.length === 0) continue;

    seenIds.add(id);
    const cleanTitle = candidate.title.trim() || `Подборка · ${pluralPoses(cleanPoses.length)}`;
    const first = cleanPoses[0];
    const rawCoverPhotoUrl =
      typeof candidate.coverPhotoUrl === "string" && candidate.coverPhotoUrl.trim()
        ? candidate.coverPhotoUrl.trim()
        : first?.photoUrl;
    const coverPhotoUrl = rawCoverPhotoUrl
      ? normalizeLegacyAssetPhotoUrl(rawCoverPhotoUrl)
      : undefined;
    valid.push({
      id,
      source: candidate.source,
      ...(typeof candidate.ideaPackId === "string" && candidate.ideaPackId.trim()
        ? { ideaPackId: candidate.ideaPackId.trim() }
        : {}),
      title: cleanTitle,
      ...(typeof candidate.author === "string" && candidate.author.trim()
        ? { author: candidate.author.trim() }
        : {}),
      framingSummary:
        typeof candidate.framingSummary === "string" && candidate.framingSummary.trim()
          ? candidate.framingSummary.trim()
          : summarizePackFraming(cleanPoses),
      accentBg:
        typeof candidate.accentBg === "string" && candidate.accentBg.trim()
          ? candidate.accentBg.trim()
          : CUSTOM_PACK_ACCENT_BG,
      ...(coverPhotoUrl ? { coverPhotoUrl } : {}),
      ...(typeof candidate.photoPosition === "string" && candidate.photoPosition.trim()
        ? { photoPosition: candidate.photoPosition.trim() }
        : first?.photoPosition
          ? { photoPosition: first.photoPosition }
          : {}),
      poses: cleanPoses,
      createdAt
    });
  }

  return valid;
}
