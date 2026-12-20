import { clamp } from "./poseMath.js";

/** @type {Readonly<Record<string, string>>} */
const CYRILLIC_MAP = Object.freeze({
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya"
});

/**
 * Санитизация имени позы в безопасный ASCII-slug для имени файла.
 * @param {string | null | undefined} rawName
 * @returns {string}
 */
export function sanitizeFilenameSegment(rawName) {
  const input = typeof rawName === "string" ? rawName.trim().toLowerCase() : "";
  if (!input) return "pose";

  let transliterated = "";
  for (const ch of input) {
    if (Object.prototype.hasOwnProperty.call(CYRILLIC_MAP, ch)) {
      transliterated += CYRILLIC_MAP[ch];
    } else {
      transliterated += ch;
    }
  }

  const slug = transliterated
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");

  return slug || "pose";
}

/**
 * Формирование безопасного имени JPG-файла для скачивания снимка.
 * @param {import("./types.js").CapturedShot} shot
 * @param {string | null | undefined} referenceName
 * @returns {string}
 */
export function buildShotDownloadFilename(shot, referenceName) {
  const safeName = sanitizeFilenameSegment(referenceName || shot.referenceName);
  const rawScore = Number.isFinite(shot.score) ? Math.round(shot.score) : 0;
  const safeScore = clamp(rawScore, 0, 100);
  const safeTs =
    Number.isFinite(shot.createdAt) && shot.createdAt > 0 ? Math.floor(shot.createdAt) : Date.now();
  return `pozy-${safeName}-${safeScore}pct-${safeTs}.jpg`;
}
