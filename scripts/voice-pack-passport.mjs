/**
 * Паспорт параметров синтеза и мастеринга офлайн-аудиопака `[1.6]`
 * (SaluteSpeech, голос «Наталья» `Nec_24000`, `ai-audio-standard` Уровень 1 + 3).
 */

export const VOICE_PASSPORT = Object.freeze({
  provider: "SaluteSpeech",
  speaker: "Наталья",
  voice: "Nec_24000",
  rawFormat: "wav16",
  outputFormat: "mp3",
  sampleRateHz: 24000,
  channels: 1,
  bitrate: "40k",
  targetI_LUFS: -16,
  truePeakMax_dBTP: -1.5,
  lra: 7,
  silenceThresholdDb: -42,
  fadeOutMs: 20,
  outputDirRel: "assets/voice/ru",
  pilotDirRel: ".agents/handoff/voice-pilot",
  pilotIds: Object.freeze(["voice_prime", "t3", "light_backlight", "left_shoulder_back", "hold"])
});

/**
 * Фонетические уточнения ударений SaluteSpeech (`+` перед ударной гласной)
 * для омографов и ключевых коротких команд.
 * @type {Readonly<Record<string, string>>}
 */
export const STRESS_OVERRIDES = Object.freeze({
  legs_narrower: "Ноги чуть +уже",
  hold: "Замр+и",
  face_hold: "Иде+ально, замр+и",
  light_backlight: "Контров+ой свет, вст+ань к св+ету",
  light_face_clipping: "Пересв+ет на лиц+е, чуть в тень",
  spot_return_anchor: "Верн+ись на отм+етку"
});

/**
 * Возвращает список недостающих `hintId` в порядке `allIds`.
 * @param {readonly string[]} allIds
 * @param {Iterable<string> | null | undefined} existingIds
 * @returns {string[]}
 */
export function computeMissingVoiceClipIds(allIds, existingIds) {
  if (!Array.isArray(allIds)) return [];
  const present = new Set(existingIds ? Array.from(existingIds) : []);
  return allIds.filter((id) => typeof id === "string" && id.length > 0 && !present.has(id));
}

/**
 * Возвращает текст для синтеза SaluteSpeech с учётом `STRESS_OVERRIDES`.
 * @param {string} hintId
 * @param {string} fallbackText
 * @returns {string}
 */
export function resolveSynthesisText(hintId, fallbackText) {
  if (Object.prototype.hasOwnProperty.call(STRESS_OVERRIDES, hintId)) {
    return STRESS_OVERRIDES[hintId];
  }
  return fallbackText;
}

/**
 * Строит аудиофильтр `ffmpeg` (обрезка тишины `-42 dB` + `loudnorm` `-16 LUFS / -1.5 dBTP` + `20ms` fade-out).
 * @param {typeof VOICE_PASSPORT} [passport]
 * @returns {string}
 */
export function buildFfmpegVoiceFilter(passport = VOICE_PASSPORT) {
  const th = `${passport.silenceThresholdDb}dB`;
  const fadeSec = (passport.fadeOutMs / 1000).toFixed(3);
  return [
    `silenceremove=start_periods=1:start_silence=0.015:start_threshold=${th}`,
    "areverse",
    `silenceremove=start_periods=1:start_silence=0.035:start_threshold=${th}`,
    "areverse",
    `loudnorm=I=${passport.targetI_LUFS}:TP=${passport.truePeakMax_dBTP}:LRA=${passport.lra}`,
    "areverse",
    `afade=t=in:st=0:d=${fadeSec}`,
    "areverse"
  ].join(",");
}

/**
 * Обновляет константу `AVAILABLE_VOICE_PACK_RU_IDS` в тексте `src/core/voicePackManifest.js`.
 * @param {string} manifestSource
 * @param {readonly string[]} availableIds
 * @returns {string}
 */
export function rewriteManifestAvailableIds(manifestSource, availableIds) {
  const pattern = /export const AVAILABLE_VOICE_PACK_RU_IDS = Object\.freeze\([\s\S]*?\);/;
  if (!pattern.test(manifestSource)) {
    throw new Error("AVAILABLE_VOICE_PACK_RU_IDS declaration not found in voicePackManifest.js");
  }
  const body =
    availableIds.length === 0
      ? "/** @type {readonly string[]} */ ([])"
      : `[\n${availableIds.map((id) => `  ${JSON.stringify(id)}`).join(",\n")}\n]`;
  return manifestSource.replace(
    pattern,
    `export const AVAILABLE_VOICE_PACK_RU_IDS = Object.freeze(${body});`
  );
}
