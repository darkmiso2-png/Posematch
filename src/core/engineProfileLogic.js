import { inferFacingModeFromDevice } from "./cameraHudLogic.js";
import { VIDEO_MAX_POSES } from "./constants.js";
import { t } from "./i18n.js";
import { normalizeTrackingMode } from "./trackingModeLogic.js";

export const ENGINE_PROFILE_SUBTITLE = "Продвинутый: контроль прохожих, света и мимики";

/**
 * Возвращает динамический подзаголовок точности распознавания для Настроек (`0` middot, `RU | EN`).
 * @param {unknown} profile
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getEngineProfileSubtitle(profile, lang = "RU") {
  return t(
    normalizeEngineProfile(profile) === "advanced" ? "set.engineAdvSub" : "set.engineBasicSub",
    lang
  );
}

/** @type {Readonly<Record<import("./types.js").EngineProfile, import("./engineTypes.js").EngineProfileCapabilities>>} */
const PROFILE_CAPABILITIES = Object.freeze({
  basic: Object.freeze({
    profile: "basic",
    videoNumPoses: 1,
    useSubjectLock: false,
    useAnatomyValidator: true,
    useVisibilityMask: true,
    useBodyRatioRetargeting: true,
    useBackView: true,
    use3dScoring: false,
    usePhotobomberGate: false,
    useLightAnalyzer: false,
    useFaceLandmarker: false,
    useBlinkBlurGate: false
  }),
  advanced: Object.freeze({
    profile: "advanced",
    videoNumPoses: VIDEO_MAX_POSES,
    useSubjectLock: true,
    useAnatomyValidator: true,
    useVisibilityMask: true,
    useBodyRatioRetargeting: true,
    useBackView: true,
    use3dScoring: true,
    usePhotobomberGate: true,
    useLightAnalyzer: true,
    useFaceLandmarker: true,
    useBlinkBlurGate: true
  })
});

/**
 * Нормализует профиль движка к `"basic" | "advanced"` (по умолчанию `"basic"`).
 * @param {unknown} profile
 * @returns {import("./types.js").EngineProfile}
 */
export function normalizeEngineProfile(profile) {
  return profile === "advanced" ? "advanced" : "basic";
}

/**
 * Возвращает матрицу активных модулей движка для выбранного профиля.
 * @param {unknown} profile
 * @returns {import("./engineTypes.js").EngineProfileCapabilities}
 */
export function getEngineProfileCapabilities(profile) {
  return PROFILE_CAPABILITIES[normalizeEngineProfile(profile)];
}

/**
 * Возвращает число поз для MediaPipe VIDEO (`1` для `"basic"`, `3` для `"advanced"`).
 * @param {unknown} profile
 * @returns {1 | 3}
 */
export function getVideoNumPoses(profile) {
  return getEngineProfileCapabilities(profile).videoNumPoses;
}

/**
 * Определяет единственную активную основную видеомодель кадра (инвариант `BUG-68`):
 * в портретном режиме `trackingMode === "face"` запускается ТОЛЬКО `"face"` (даже в `"basic"`),
 * в `"silhouette"` — `"none"`, в `"skeleton"` — `"pose"`.
 * @param {unknown} _profile
 * @param {unknown} trackingMode
 * @returns {"face" | "pose" | "none"}
 */
export function resolveActiveVideoModel(_profile, trackingMode) {
  const mode = normalizeTrackingMode(trackingMode);
  if (mode === "silhouette") return "none";
  if (mode === "face") return "face";
  return "pose";
}

/**
 * Применяет контракт профиля к результату 3D-анализатора:
 * в `"basic"` сохраняется `Back-View` без 3D-штрафа (`scorePenalty`) и 3D-подсказок глубины.
 * @param {import("./types.js").Pose3dAnalysisResult} analysis3d
 * @param {unknown} profile
 * @returns {import("./types.js").Pose3dAnalysisResult}
 */
export function mask3dAnalysisForProfile(analysis3d, profile) {
  if (getEngineProfileCapabilities(profile).use3dScoring) return analysis3d;
  return {
    ...analysis3d,
    hintId: null,
    scorePenalty: 0
  };
}

/**
 * Преобразует настройку `defaultCamera` (`"front" | "rear"`) в WebRTC `facingMode`.
 * @param {import("./types.js").DefaultCameraFacing | unknown} defaultCamera
 * @returns {"user" | "environment"}
 */
export function resolveCameraFacingFromDefault(defaultCamera) {
  return defaultCamera === "rear" ? "environment" : "user";
}

/**
 * Проверяет, конфликтует ли сохранённый `activeDeviceId` с текущей настройкой `defaultCamera`.
 * @param {string} deviceId
 * @param {string} deviceLabel
 * @param {import("./types.js").DefaultCameraFacing | unknown} defaultCamera
 * @returns {boolean}
 */
export function isStoredDeviceOppositeDefault(deviceId, deviceLabel, defaultCamera) {
  if (!deviceId) return false;
  const inferred = inferFacingModeFromDevice(deviceId, deviceLabel);
  if (!inferred) return false;
  return inferred !== resolveCameraFacingFromDefault(defaultCamera);
}

/**
 * Формирует решение конвейера для свободной съёмки (`ref === null`).
 * @param {number} shutterCooldownMs
 * @param {number} dtMs
 */
export function buildFreeFrameDecision(shutterCooldownMs, dtMs) {
  return {
    mode: /** @type {const} */ ("free"),
    trackingState: /** @type {const} */ ("free"),
    score: 0,
    hint: "",
    hintId: /** @type {const} */ (""),
    holdMs: 0,
    cooldownMs: Math.max(0, shutterCooldownMs - dtMs),
    shouldShoot: false,
    shouldSpeak: false,
    hasVoicePresence: false,
    shouldPingProximity: false,
    shouldResetProximity: true,
    refLms: null,
    evaluation: null
  };
}

/**
 * Формирует решение конвейера при ожидании человека в кадре.
 * @param {{
 *   hint: string,
 *   holdMs: number,
 *   cooldownMs: number,
 *   shouldResetProximity: boolean,
 *   refLms: import("./types.js").JointPoint[]
 * }} p
 */
export function buildWaitingFrameDecision(p) {
  return {
    mode: /** @type {const} */ ("waiting"),
    trackingState: /** @type {const} */ ("waiting"),
    score: 0,
    hint: p.hint,
    hintId: /** @type {const} */ ("enter_frame"),
    holdMs: p.holdMs,
    cooldownMs: p.cooldownMs,
    shouldShoot: false,
    shouldSpeak: false,
    hasVoicePresence: false,
    shouldPingProximity: false,
    shouldResetProximity: p.shouldResetProximity,
    refLms: p.refLms,
    evaluation: null
  };
}

/**
 * Создаёт трекер непрерывного присутствия человека в кадре (парктроник и голосовой дебаунс).
 * @param {number} voiceMinMs
 * @param {number} parkMinFrames
 * @param {number} parkMinMs
 */
export function createPresenceTracker(voiceMinMs, parkMinFrames, parkMinMs) {
  let frames = 0;
  let ms = 0;
  /** @type {number | null} */
  let startAt = null;

  function reset() {
    frames = 0;
    ms = 0;
    startAt = null;
  }

  /** @param {number} dtMs @param {number} timestamp */
  function step(dtMs, timestamp) {
    if (frames === 0) {
      startAt = Number.isFinite(timestamp) ? timestamp : null;
    } else {
      ms += Math.max(0, Math.min(200, Number.isFinite(dtMs) ? dtMs : 0));
      if (startAt !== null && Number.isFinite(timestamp) && timestamp < startAt) {
        startAt = timestamp;
      }
    }
    frames += 1;
    const elapsed =
      startAt !== null && Number.isFinite(timestamp) ? Math.max(0, timestamp - startAt) : 0;
    const stableMs = Math.max(ms, elapsed);
    return {
      hasVoicePresence: frames >= 2 && stableMs >= voiceMinMs,
      shouldPingProximity: frames >= parkMinFrames && stableMs >= parkMinMs
    };
  }

  return {
    reset,
    step,
    wasStable: () => frames >= parkMinFrames && ms >= parkMinMs
  };
}
