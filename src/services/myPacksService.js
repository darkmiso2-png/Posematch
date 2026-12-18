import { IDEA_PACKS } from "../core/ideaPacksData.js";
import { normalizeLegacyAssetPhotoUrl } from "../core/legacyMigrationLogic.js";
import { MY_PACKS_STORAGE_KEY, parseMyPacksJson } from "../core/myPacksLogic.js";
import { sanitizeSafeId } from "../core/poseSanitizer.js";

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
 * Проверяет, содержит ли распарсенный массив подборок устаревшие пути `.jpg`/`.jpeg` в `assets/images/`
 * среди выживших записей (lossless-проверка: не допускает перезаписи при потере записей).
 * @param {readonly unknown[]} rawList
 * @param {readonly import("../core/ideasTypes.js").UserPack[]} validPacks
 * @returns {boolean}
 */
function shouldPersistLegacyPackMigration(rawList, validPacks) {
  if (validPacks.length === 0 || validPacks.length !== rawList.length) return false;
  const validById = new Map(validPacks.map((p) => [p.id, p]));
  let hasLegacy = false;

  for (const item of rawList) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const rec = /** @type {Record<string, unknown>} */ (item);
    const id = sanitizeSafeId(rec.id);
    const validPack = id ? validById.get(id) : undefined;
    if (!validPack) return false;

    if (
      typeof rec.coverPhotoUrl === "string" &&
      normalizeLegacyAssetPhotoUrl(rec.coverPhotoUrl.trim()) !== rec.coverPhotoUrl.trim()
    ) {
      hasLegacy = true;
    }
    if (Array.isArray(rec.poses)) {
      if (validPack.source === "custom" && validPack.poses.length !== rec.poses.length) {
        return false;
      }
      for (const pose of rec.poses) {
        if (!pose || typeof pose !== "object" || Array.isArray(pose)) continue;
        const p = /** @type {Record<string, unknown>} */ (pose);
        if (
          typeof p.photoUrl === "string" &&
          normalizeLegacyAssetPhotoUrl(p.photoUrl.trim()) !== p.photoUrl.trim()
        ) {
          hasLegacy = true;
        }
      }
    }
  }
  return hasLegacy;
}

/**
 * Загружает сохранённые подборки из `pozy_my_packs_v1` с гидратацией идей и защитой от битого JSON.
 * При обнаружении устаревших `.jpg`/`.jpeg` путей в `assets/images/` обновляет запись в localStorage
 * только если миграция прошла без потерь записей.
 * @param {readonly import("../core/ideasTypes.js").IdeaPack[]} [ideaPacks]
 * @returns {import("../core/ideasTypes.js").UserPack[]}
 */
export function loadMyPacks(ideaPacks = IDEA_PACKS) {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(MY_PACKS_STORAGE_KEY);
    if (typeof raw !== "string" || !raw.trim()) return [];
    const parsed = /** @type {unknown} */ (JSON.parse(raw));
    if (!Array.isArray(parsed)) return [];
    const packs = parseMyPacksJson(raw, ideaPacks);
    if (shouldPersistLegacyPackMigration(parsed, packs)) {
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
