import { FRAMING_LABELS, TOTAL_LANDMARKS } from "./constants.js";
import { normalizeLegacyAssetPhotoUrl } from "./legacyMigrationLogic.js";
import { autoTagPose } from "./poseAutoTagger.js";
import { clamp, cloneLandmarks, createDefaultSkeleton } from "./poseMath.js";

const VALID_APPS = new Set(["Pozy", "PoseMatch"]);
const VALID_CATS = new Set(["all", "portrait", "fullbody", "dynamic", "saved"]);
const VALID_FRAMINGS = new Set(["full", "waist", "closeup"]);
const FRAMING_CAT = /** @type {const} */ ({
  full: "fullbody",
  waist: "portrait",
  closeup: "portrait"
});

/**
 * Текст тоста экспорта («Коллекция из N поз(ы) скопирована»).
 * @param {number} count
 * @returns {string}
 */
export function formatExportToastText(count) {
  const safe = Math.max(0, Math.floor(count));
  const word = safe % 10 === 1 && safe % 100 !== 11 ? "позы" : "поз";
  return `Коллекция из ${safe} ${word} скопирована`;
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
 * а при `includeDataUrls: true` сохраняет все фото без потерь для экспорта в `.json` файл.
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
        pose.framing && VALID_FRAMINGS.has(pose.framing)
          ? pose.framing
          : pose.category === "portrait"
            ? "waist"
            : "full";
      const safePhotoUrl =
        pose.photoUrl && (includeDataUrls || !pose.photoUrl.startsWith("data:"))
          ? pose.photoUrl
          : undefined;
      const safeImageDataUrl =
        includeDataUrls && pose.imageDataUrl && pose.imageDataUrl.startsWith("data:")
          ? pose.imageDataUrl
          : undefined;
      return {
        id: pose.id,
        title: pose.name,
        name: pose.name,
        category: pose.category,
        framing,
        framingLabel: pose.framingLabel || FRAMING_LABELS[framing],
        favorite: Boolean(pose.favorite),
        ...(pose.isCustom ? { isCustom: true } : {}),
        ...(pose.bg ? { bg: pose.bg } : {}),
        aspect: pose.aspect,
        ...(safeImageDataUrl ? { imageDataUrl: safeImageDataUrl } : {}),
        ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
        ...(pose.photoPosition ? { photoPosition: pose.photoPosition } : {}),
        landmarks: pose.landmarks,
        ...(pose.worldLandmarks ? { worldLandmarks: pose.worldLandmarks } : {})
      };
    })
  });
}

/**
 * @param {unknown} raw
 * @param {boolean} [clampUnit2d]
 * @returns {import("./types.js").JointPoint[] | null}
 */
function sanitizeLandmarks(raw, clampUnit2d = true) {
  if (!Array.isArray(raw) || raw.length !== TOTAL_LANDMARKS) return null;
  /** @type {import("./types.js").JointPoint[]} */
  const clean = [];
  for (const pt of raw) {
    if (!pt || typeof pt !== "object") return null;
    const r = /** @type {Record<string, unknown>} */ (pt);
    if (typeof r.x !== "number" || !Number.isFinite(r.x)) return null;
    if (typeof r.y !== "number" || !Number.isFinite(r.y)) return null;
    const z = typeof r.z === "number" && Number.isFinite(r.z) ? r.z : 0;
    const vis =
      typeof r.visibility === "number" && Number.isFinite(r.visibility)
        ? clamp(r.visibility, 0, 1)
        : 1;
    clean.push({
      x: clampUnit2d ? clamp(r.x, 0, 1) : r.x,
      y: clampUnit2d ? clamp(r.y, 0, 1) : r.y,
      z,
      visibility: vis
    });
  }
  return clean;
}

/**
 * @param {Record<string, unknown>} item
 * @param {import("./types.js").PoseReference | undefined} existing
 * @returns {import("./types.js").PresetCategory}
 */
function resolveCategory(item, existing) {
  if (typeof item.category === "string" && VALID_CATS.has(item.category)) {
    return /** @type {import("./types.js").PresetCategory} */ (item.category);
  }
  if (item.framing === "full" || item.framing === "waist" || item.framing === "closeup") {
    return FRAMING_CAT[item.framing];
  }
  return existing?.category || "saved";
}

/**
 * Парсит JSON коллекции поз ("Pozy" или "PoseMatch").
 * Сохраняет photoUrl и photoPosition из существующей позы каталога, если в импорте они не заданы.
 * @param {string} raw
 * @param {readonly import("./types.js").PoseReference[]} catalog
 * @returns {{ poses: import("./types.js").PoseReference[], importedCount: number } | null}
 */
export function parseImportedPosesJson(raw, catalog) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = /** @type {unknown} */ (JSON.parse(raw));
    if (!parsed || typeof parsed !== "object") return null;

    /** @type {unknown[] | null} */
    let list = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else {
      const obj = /** @type {Record<string, unknown>} */ (parsed);
      if (obj.app !== undefined && (typeof obj.app !== "string" || !VALID_APPS.has(obj.app))) {
        return null;
      }
      if (Array.isArray(obj.poses)) list = obj.poses;
    }
    if (!list || list.length === 0) return null;

    const tpl = catalog[0];
    /** @type {import("./types.js").PoseReference[]} */
    const hydrated = [];

    for (let i = 0; i < list.length; i += 1) {
      const entry = list[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = /** @type {Record<string, unknown>} */ (entry);
      const title =
        typeof item.title === "string"
          ? item.title.trim()
          : typeof item.name === "string"
            ? item.name.trim()
            : "";
      if (!title) continue;

      const id =
        typeof item.id === "string" && item.id.trim() ? item.id.trim() : `imported-pose-${i + 1}`;
      const existing = catalog.find((p) => p.id === id);
      const lm = sanitizeLandmarks(item.landmarks ?? item.joints);
      const landmarks =
        lm ||
        (existing ? cloneLandmarks(existing.landmarks) : null) ||
        (tpl ? cloneLandmarks(tpl.landmarks) : createDefaultSkeleton());
      const worldLandmarks =
        sanitizeLandmarks(item.worldLandmarks, false) ||
        (existing?.worldLandmarks ? cloneLandmarks(existing.worldLandmarks) : undefined);
      const imageDataUrl =
        typeof item.imageDataUrl === "string" && item.imageDataUrl.startsWith("data:image/")
          ? item.imageDataUrl
          : existing?.imageDataUrl || tpl?.imageDataUrl || "";
      const rawPhotoUrl =
        typeof item.photoUrl === "string" && item.photoUrl.trim()
          ? item.photoUrl.trim()
          : existing?.photoUrl;
      const photoUrl = rawPhotoUrl ? normalizeLegacyAssetPhotoUrl(rawPhotoUrl) : undefined;
      const photoPosition =
        typeof item.photoPosition === "string" && item.photoPosition.trim()
          ? item.photoPosition.trim()
          : existing?.photoPosition;
      const aspect =
        typeof item.aspect === "number" && Number.isFinite(item.aspect) && item.aspect > 0
          ? clamp(item.aspect, 0.2, 5)
          : existing?.aspect || tpl?.aspect || 0.75;

      const framing =
        typeof item.framing === "string" && VALID_FRAMINGS.has(item.framing)
          ? /** @type {import("./types.js").PoseFraming} */ (item.framing)
          : existing?.framing ||
            (lm
              ? autoTagPose(landmarks, { aspect }).framing
              : resolveCategory(item, existing) === "portrait"
                ? "waist"
                : "full");
      const framingLabel =
        typeof item.framingLabel === "string" && item.framingLabel.trim()
          ? item.framingLabel.trim()
          : existing?.framingLabel || FRAMING_LABELS[framing];
      const favorite =
        typeof item.favorite === "boolean" ? item.favorite : Boolean(existing?.favorite);
      const isCustom = existing ? Boolean(existing.isCustom) : item.isCustom !== false;
      const bg = typeof item.bg === "string" && item.bg.trim() ? item.bg.trim() : existing?.bg;

      hydrated.push({
        id,
        name: title.slice(0, 40),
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
        createdAt: existing?.createdAt || Date.now()
      });
    }

    return hydrated.length > 0 ? { poses: hydrated, importedCount: hydrated.length } : null;
  } catch {
    return null;
  }
}
