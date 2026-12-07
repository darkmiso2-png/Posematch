import { IDEA_PACKS } from "../core/ideaPacksData.js";
import { normalizeLegacyAssetPhotoUrl } from "../core/legacyMigrationLogic.js";
import { MY_PACKS_STORAGE_KEY, parseMyPacksJson } from "../core/myPacksLogic.js";

/**
 * Безопасный доступ к localStorage (не падает в Node/Vitest и private mode).
 * @returns {Storage | null}
 */
function getStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Проверяет, содержит ли сырой JSON устаревшие пути `.jpg`/`.jpeg` в `assets/images/`.
 * @param {string | null} rawJson
 * @returns {boolean}
 */
function hasLegacyPackPhotoPaths(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return false;
  try {
    const parsed = /** @type {unknown} */ (JSON.parse(rawJson));
    if (!Array.isArray(parsed)) return false;
    for (const item of parsed) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = /** @type {Record<string, unknown>} */ (item);
      if (
        typeof rec.coverPhotoUrl === "string" &&
        normalizeLegacyAssetPhotoUrl(rec.coverPhotoUrl.trim()) !== rec.coverPhotoUrl.trim()
      ) {
        return true;
      }
      if (Array.isArray(rec.poses)) {
        for (const pose of rec.poses) {
          if (!pose || typeof pose !== "object" || Array.isArray(pose)) continue;
          const p = /** @type {Record<string, unknown>} */ (pose);
          if (
            typeof p.photoUrl === "string" &&
            normalizeLegacyAssetPhotoUrl(p.photoUrl.trim()) !== p.photoUrl.trim()
          ) {
            return true;
          }
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Загружает сохранённые подборки из `pozy_my_packs_v1` с гидратацией идей и защитой от битого JSON.
 * При обнаружении устаревших `.jpg`/`.jpeg` путей в `assets/images/` обновляет запись в localStorage.
 * @param {readonly import("../core/ideasTypes.js").IdeaPack[]} [ideaPacks]
 * @returns {import("../core/ideasTypes.js").UserPack[]}
 */
export function loadMyPacks(ideaPacks = IDEA_PACKS) {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(MY_PACKS_STORAGE_KEY);
    const packs = parseMyPacksJson(raw, ideaPacks);
    if (packs.length > 0 && hasLegacyPackPhotoPaths(raw)) {
      saveMyPacks(packs);
    }
    return packs;
  } catch {
    return [];
  }
}

/**
 * Сохраняет подборки в `pozy_my_packs_v1` с перехватом QuotaExceededError.
 * @param {readonly import("../core/ideasTypes.js").UserPack[]} packs
 * @returns {{ ok: true } | { ok: false, quotaExceeded: boolean, error: string }}
 */
export function saveMyPacks(packs) {
  const storage = getStorage();
  if (!storage) {
    return {
      ok: false,
      quotaExceeded: false,
      error: "Хранилище localStorage недоступно в текущей среде."
    };
  }
  try {
    storage.setItem(MY_PACKS_STORAGE_KEY, JSON.stringify(packs));
    return { ok: true };
  } catch (err) {
    console.warn("Failed to save my packs (QuotaExceeded?):", err);
    const e = /** @type {{ name?: string, code?: number }} */ (err);
    const quotaExceeded =
      e?.name === "QuotaExceededError" ||
      e?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      e?.code === 22 ||
      e?.code === 1014;
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? "Память localStorage переполнена. Удалите старые подборки или позы."
        : "Не удалось сохранить подборки в localStorage."
    };
  }
}
