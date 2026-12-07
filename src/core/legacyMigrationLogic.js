/**
 * Чистые DOM-free хелперы обратной совместимости и миграции настроек/ассетов (Правило 7).
 */

/** @type {ReadonlySet<import("./types.js").UiLang>} */
export const AVAILABLE_UI_LANGS = new Set(["RU"]);

const SKIP_LEGACY_URL_RE = /^(?:blob:|data:|https?:\/\/|\/\/)/i;
const LEGACY_ASSET_IMAGE_RE = /^((?:\.?\/)?assets\/images\/[^?#]+?)\.jpe?g([?#].*)?$/i;

/**
 * Разрешает язык интерфейса из сырого значения с фоллбэком на доступные языки (`"RU"`).
 * Любые недоступные или пустые значения (`"EN"`, `"en"`, `"DE"`, `""`) приводятся к `"RU"`.
 * @param {unknown} rawLang
 * @returns {import("./types.js").UiLang}
 */
export function resolveAvailableUiLang(rawLang) {
  const normalized = typeof rawLang === "string" ? rawLang.trim().toUpperCase() : "";
  return AVAILABLE_UI_LANGS.has(/** @type {import("./types.js").UiLang} */ (normalized))
    ? /** @type {import("./types.js").UiLang} */ (normalized)
    : "RU";
}

/**
 * Вычисляет эффективный язык озвучки (`"RU"` | `"EN"`):
 * явный `hintLang: "EN"` разрешён независимо от языка UI, а `"auto"` / пустое значение
 * наследуют доступный язык UI (`resolveAvailableUiLang`).
 * @param {{ hintLang?: unknown, lang?: unknown, uiLang?: unknown } | null | undefined} [settings]
 * @returns {import("./types.js").UiLang}
 */
export function resolveEffectiveVoiceLang(settings) {
  const rawHint =
    typeof settings?.hintLang === "string" ? settings.hintLang.trim().toUpperCase() : "";
  if (rawHint === "EN") return "EN";
  if (rawHint === "RU") return "RU";
  return resolveAvailableUiLang(settings?.lang ?? settings?.uiLang);
}

/**
 * @overload
 * @param {string} url
 * @returns {string}
 */
/**
 * @overload
 * @param {string | null | undefined} url
 * @returns {string | null | undefined}
 */
/**
 * Мигрирует локальные пути обложек/превью `.jpg`/`.jpeg` в `assets/images/` на `.webp`.
 * Не трогает `blob:`, `data:`, `http://`, `https://`, `//`, не-строки и пустые строки.
 * @param {unknown} url
 * @returns {unknown}
 */
export function normalizeLegacyAssetPhotoUrl(url) {
  if (typeof url !== "string") return url;
  const trimmed = url.trim();
  if (!trimmed || SKIP_LEGACY_URL_RE.test(trimmed)) return url;
  const match = LEGACY_ASSET_IMAGE_RE.exec(trimmed);
  if (!match) return url;
  return `${match[1]}.webp${match[2] ?? ""}`;
}
