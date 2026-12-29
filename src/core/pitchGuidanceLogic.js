/** DOM-free логика целевого ракурса и вертикального наклона камеры (`[2.7]`, Target Camera Pitch). */
import { normalizeUiLang, t } from "./i18n.js";
import { clamp } from "./poseMath.js";
import { PITCH_HINT_DICTIONARY, resolveVoiceHintText } from "./voiceHintsCatalog.js";
import { sanitizeTargetPitchDeg } from "./waveBSanitizerHelpers.js";

export { sanitizeTargetPitchDeg };

/**
 * @typedef {"idle" | "lower" | "raise" | "locked"} PitchDirection
 * @typedef {import("./voiceHintsCatalog.js").PitchHintId} PitchHintId
 * @typedef {{ active: boolean, hasData: boolean, targetPitchDeg: number | null, currentPitchDeg: number | null, deltaDeg: number | null, isLocked: boolean, direction: PitchDirection, label: string, hintId: PitchHintId | null, hint: string, targetPct: number, currentPct: number }} PitchGuidanceSnapshot
 * @typedef {{ targetPitchDeg?: number | null, facingMode?: "user" | "environment" | "" | null, rawPitchDeg?: number | null, hasData?: boolean, lang?: unknown }} PitchGuidanceUpdateInput
 */

/** @type {readonly (number | null)[]} */
export const TARGET_PITCH_PRESETS = Object.freeze([null, -15, 0, 15]);
export const PITCH_LOCK_ENTER_DEG = 3;
export const PITCH_LOCK_EXIT_DEG = 4.2;
export const PITCH_BREAKDOWN_THRESHOLD_DEG = 5;
export const PITCH_TAG_FADE_MS = 1500;

/** Переключает пресет целевого ракурса по кругу (`null -> -15 -> 0 -> 15 -> null`). @param {number | null | undefined} cur @returns {number | null} */
export function nextTargetPitchPreset(cur) {
  const clean = sanitizeTargetPitchDeg(cur);
  const idx = TARGET_PITCH_PRESETS.indexOf(clean);
  if (idx >= 0) return TARGET_PITCH_PRESETS[(idx + 1) % TARGET_PITCH_PRESETS.length];
  if (clean === null) return TARGET_PITCH_PRESETS[1];
  for (const preset of TARGET_PITCH_PRESETS) {
    if (typeof preset === "number" && preset > clean) return preset;
  }
  return null;
}

/** Короткая подпись ракурса для Калибровки (строго без средних точек). @param {number | null | undefined} deg @param {unknown} [lang] @returns {string} */
export function formatTargetPitchShortLabel(deg, lang = "RU") {
  const clean = sanitizeTargetPitchDeg(deg);
  if (clean === null) return t("pitch.any", lang);
  if (clean < 0) return t("pitch.lowShort", lang, { deg: Math.abs(clean) });
  if (clean > 0) return t("pitch.highShort", lang, { deg: clean });
  return t("pitch.zeroShort", lang);
}

/** Ультра-компактная подпись плавающей Clear Glass пилюли Ракурс в Калибровке. @param {number | null | undefined} deg @param {unknown} [lang] @returns {string} */
export function formatTargetPitchPillLabel(deg, lang = "RU") {
  const clean = sanitizeTargetPitchDeg(deg);
  if (clean === null) return t("pitch.pill", lang);
  if (clean < 0) return `−${Math.abs(clean)}°`;
  if (clean > 0) return `+${clean}°`;
  return "0°";
}

/** Компактная подпись бейджа рядом со шкалой в Камере (строго без средних точек). @param {number | null | undefined} deg @param {unknown} [lang] @returns {string} */
export function formatTargetPitchCameraBadge(deg, lang = "RU") {
  const clean = sanitizeTargetPitchDeg(deg);
  if (clean === null) return "";
  if (clean < 0) return t("pitch.lowBadge", lang);
  if (clean > 0) return t("pitch.highBadge", lang);
  return t("pitch.zeroBadge", lang);
}

/** Приводит сырой угол наклона корпуса к знаку активного объектива (`+raw` Задняя, `-raw` Передняя). @param {number} rawPitchDeg @param {"user" | "environment" | "" | null | undefined} [facingMode] @returns {number} */
export function resolveCameraSignedPitchDeg(rawPitchDeg, facingMode = "environment") {
  if (typeof rawPitchDeg !== "number" || !Number.isFinite(rawPitchDeg)) return 0;
  const clamped = clamp(facingMode === "user" ? -rawPitchDeg : rawPitchDeg, -90, 90);
  return Object.is(clamped, -0) || Math.abs(clamped) < 1e-9 ? 0 : clamped;
}

/** Проецирует угол наклона [-30..+30] на процент вертикальной дорожки [12..88]. @param {number} deg @returns {number} */
export function mapPitchToTrackPct(deg) {
  if (typeof deg !== "number" || !Number.isFinite(deg)) return 50;
  return clamp(50 - (deg / 30) * 38, 12, 88);
}

/** Создаёт stateful-контроллер оценки целевого наклона камеры с гистерезисом ±3° / ±4.2°. */
export function createPitchGuidanceState() {
  /** @type {number | null} */
  let targetPitchDeg = null;
  /** @type {"user" | "environment" | ""} */
  let facingMode = "environment";
  /** @type {number | null} */
  let rawPitchDeg = null;
  let hasData = false;
  let isLocked = false;
  /** @type {import("./types.js").UiLang} */
  let lang = "RU";

  /** @returns {PitchGuidanceSnapshot} */
  function buildSnapshot() {
    if (targetPitchDeg === null) {
      return {
        active: false,
        hasData: false,
        targetPitchDeg: null,
        currentPitchDeg: null,
        deltaDeg: null,
        isLocked: false,
        direction: "idle",
        label: "",
        hintId: null,
        hint: "",
        targetPct: 50,
        currentPct: 50
      };
    }
    const targetPct = mapPitchToTrackPct(targetPitchDeg);
    if (!hasData || rawPitchDeg === null) {
      return {
        active: true,
        hasData: false,
        targetPitchDeg,
        currentPitchDeg: null,
        deltaDeg: null,
        isLocked: false,
        direction: "idle",
        label: formatTargetPitchCameraBadge(targetPitchDeg, lang),
        hintId: null,
        hint: "",
        targetPct,
        currentPct: 50
      };
    }
    const currentPitchDeg = resolveCameraSignedPitchDeg(rawPitchDeg, facingMode);
    const deltaDeg = currentPitchDeg - targetPitchDeg;
    const absDelta = Math.abs(deltaDeg);
    if (isLocked) {
      if (absDelta > PITCH_LOCK_EXIT_DEG) isLocked = false;
    } else if (absDelta <= PITCH_LOCK_ENTER_DEG) {
      isLocked = true;
    }
    /** @type {PitchDirection} */
    const direction = isLocked ? "locked" : deltaDeg > 0 ? "lower" : "raise";
    /** @type {PitchHintId | null} */
    const hintId = isLocked ? null : deltaDeg > 0 ? "pitch_lower_phone" : "pitch_raise_phone";
    return {
      active: true,
      hasData: true,
      targetPitchDeg,
      currentPitchDeg,
      deltaDeg,
      isLocked,
      direction,
      label: isLocked
        ? t("pitch.locked", lang)
        : formatTargetPitchCameraBadge(targetPitchDeg, lang),
      hintId,
      hint: hintId ? resolveVoiceHintText(hintId, PITCH_HINT_DICTIONARY[hintId], lang) : "",
      targetPct,
      currentPct: mapPitchToTrackPct(currentPitchDeg)
    };
  }

  /** @type {PitchGuidanceSnapshot} */
  let snapshot = buildSnapshot();

  /** @param {PitchGuidanceUpdateInput} input @returns {PitchGuidanceSnapshot} */
  function update(input) {
    if (input && Object.prototype.hasOwnProperty.call(input, "lang")) {
      lang = normalizeUiLang(input.lang);
    }
    if (input && Object.prototype.hasOwnProperty.call(input, "targetPitchDeg")) {
      const nextTarget = sanitizeTargetPitchDeg(input.targetPitchDeg);
      if (nextTarget !== targetPitchDeg) [targetPitchDeg, isLocked] = [nextTarget, false];
    }
    if (input && Object.prototype.hasOwnProperty.call(input, "facingMode")) {
      const nextFacing =
        input.facingMode === "user" || input.facingMode === "environment" ? input.facingMode : "";
      if (nextFacing !== facingMode) [facingMode, isLocked] = [nextFacing, false];
    }
    if (input && Object.prototype.hasOwnProperty.call(input, "hasData")) {
      hasData = Boolean(input.hasData);
      if (!hasData) [rawPitchDeg, isLocked] = [null, false];
    }
    if (input && Object.prototype.hasOwnProperty.call(input, "rawPitchDeg")) {
      if (typeof input.rawPitchDeg === "number" && Number.isFinite(input.rawPitchDeg)) {
        rawPitchDeg = input.rawPitchDeg;
        if (!Object.prototype.hasOwnProperty.call(input, "hasData")) hasData = true;
      } else {
        [rawPitchDeg, hasData, isLocked] = [null, false, false];
      }
    }
    snapshot = buildSnapshot();
    return snapshot;
  }

  function reset() {
    [rawPitchDeg, hasData, isLocked] = [null, false, false];
    snapshot = buildSnapshot();
    return snapshot;
  }

  return { update, reset, getSnapshot: () => snapshot };
}
