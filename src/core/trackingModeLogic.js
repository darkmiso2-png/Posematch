import { countActiveSegments, validateCalibrationSkeleton } from "./calibrationLogic.js";

/** @type {import("./types.js").TrackingMode} */
export const DEFAULT_TRACKING_MODE = "skeleton";

export const DEFAULT_SILHOUETTE_OPACITY = 62;

export const ALLOWED_PHOTO_MIME_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);

export const ALLOWED_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";

export const PHOTO_FILE_INPUT_ACCEPT = "image/*";

const INVALID_PHOTO_MIME_ERROR = "Этот файл не получится открыть — нужен JPG, PNG или WebP.";

const ALLOWED_MIME_SET = new Set(ALLOWED_PHOTO_MIME_TYPES);
const SVG_EXT_RE = /\.svgz?(?:$|[?#])/i;
const RASTER_EXT_TO_MIME = Object.freeze({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
});

/**
 * Lossless-нормализация режима трекинга: любые legacy/неизвестные значения -> `"skeleton"`.
 * @param {unknown} raw
 * @returns {import("./types.js").TrackingMode}
 */
export function normalizeTrackingMode(raw) {
  if (raw === "silhouette") return "silhouette";
  if (raw === "face") return "face";
  return DEFAULT_TRACKING_MODE;
}

/**
 * Возвращает эффективный режим трекинга эталонной позы.
 * @param {{ trackingMode?: unknown } | null | undefined} pose
 * @returns {import("./types.js").TrackingMode}
 */
export function resolvePoseTrackingMode(pose) {
  return pose ? normalizeTrackingMode(pose.trackingMode) : DEFAULT_TRACKING_MODE;
}

/**
 * Возвращает `true`, если поза работает в режиме «Силуэт».
 * @param {{ trackingMode?: unknown } | null | undefined} pose
 * @returns {boolean}
 */
export function isSilhouetteTrackingMode(pose) {
  return resolvePoseTrackingMode(pose) === "silhouette";
}

/**
 * Возвращает `true`, если поза работает в портретном режиме Face-Only (`[AI-40]`).
 * @param {{ trackingMode?: unknown } | null | undefined} pose
 * @returns {boolean}
 */
export function isFaceTrackingMode(pose) {
  return resolvePoseTrackingMode(pose) === "face";
}

/**
 * Возвращает `true`, если поза работает в классическом скелетном режиме.
 * @param {{ trackingMode?: unknown } | null | undefined} pose
 * @returns {boolean}
 */
export function isSkeletonTrackingMode(pose) {
  return resolvePoseTrackingMode(pose) === "skeleton";
}

/**
 * Возвращает `true`, если черновик Калибровки находится в состоянии «0 людей на фото»
 * и требует выбора другого фото или осознанного opt-in «Расставить вручную».
 * @param {{ noHumanDetected?: boolean } | null | undefined} draft
 * @returns {boolean}
 */
export function isDraftNoHumanBlocked(draft) {
  return Boolean(draft && draft.noHumanDetected === true);
}

/**
 * Определяет начальный режим трекинга при открытии черновика на экране Калибровки:
 * при `noHumanDetected === true` удерживает `"skeleton"`, уважает явный `trackingMode`,
 * legacy-позы открывает в `"skeleton"`, а загруженные фото без распознанного скелета переводит в `"silhouette"`.
 * @param {import("./types.js").PoseReference | null | undefined} draft
 * @returns {import("./types.js").TrackingMode}
 */
export function resolveInitialCalibrationTrackingMode(draft) {
  if (!draft) return DEFAULT_TRACKING_MODE;
  if (draft.noHumanDetected) return DEFAULT_TRACKING_MODE;
  if (
    draft.trackingMode === "silhouette" ||
    draft.trackingMode === "skeleton" ||
    draft.trackingMode === "face"
  ) {
    return draft.trackingMode;
  }
  if (draft.source === "upload" && draft.autoDetected === false) {
    return "silhouette";
  }
  return DEFAULT_TRACKING_MODE;
}

/**
 * Проверяет достаточность калибровки для выбранного режима трекинга.
 * При `noHumanDetected === true` сохранение заблокировано; в `"silhouette"` сохранение разрешено;
 * в `"face"` требуется распознанное лицо `faceData`.
 * @param {import("./types.js").JointPoint[]} landmarks
 * @param {unknown} trackingMode
 * @param {import("./faceTypes.js").FaceReferencePose | null} [faceData]
 * @param {boolean} [noHumanDetected]
 * @returns {{ ok: true, activeSegments: number } | { ok: false, activeSegments: number, error: string }}
 */
export function validateCalibrationForMode(
  landmarks,
  trackingMode,
  faceData = null,
  noHumanDetected = false
) {
  if (noHumanDetected) {
    return {
      ok: false,
      activeSegments: 0,
      error: "Не нашёл человека на фото — выбери другой кадр или нажми «Расставить вручную»."
    };
  }
  const mode = normalizeTrackingMode(trackingMode);
  if (mode === "silhouette") {
    return { ok: true, activeSegments: countActiveSegments(landmarks) };
  }
  if (mode === "face") {
    if (faceData && faceData.autoDetected !== false) {
      return { ok: true, activeSegments: 1 };
    }
    return {
      ok: false,
      activeSegments: 0,
      error: "Лицо не видно в кадре — выбери другой режим или другое фото."
    };
  }
  return validateCalibrationSkeleton(landmarks);
}

/**
 * Строгий белый список форматов фото на входе (`image/jpeg`, `image/png`, `image/webp`).
 * Явно отклоняет `image/svg+xml` и расширения `.svg`/`.svgz` (включая пустой или поддельный MIME),
 * а также файлы/Blob с пустым типом без допустимого растрового расширения.
 * @param {{ type?: unknown, name?: unknown } | null | undefined} file
 * @returns {{ ok: true, mime: "image/jpeg" | "image/png" | "image/webp" } | { ok: false, error: string }}
 */
export function validateUploadPhotoMime(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, error: INVALID_PHOTO_MIME_ERROR };
  }

  const rawName = typeof file.name === "string" ? file.name.trim() : "";
  const rawType = typeof file.type === "string" ? file.type.split(";")[0].trim().toLowerCase() : "";

  if (SVG_EXT_RE.test(rawName) || rawType === "image/svg+xml" || rawType.includes("svg")) {
    return { ok: false, error: INVALID_PHOTO_MIME_ERROR };
  }

  if (rawType) {
    if (!ALLOWED_MIME_SET.has(rawType)) {
      return { ok: false, error: INVALID_PHOTO_MIME_ERROR };
    }
    return {
      ok: true,
      mime: /** @type {"image/jpeg" | "image/png" | "image/webp"} */ (rawType)
    };
  }

  const cleanName = rawName.split(/[?#]/)[0];
  const extMatch = cleanName.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  const inferred = Object.prototype.hasOwnProperty.call(RASTER_EXT_TO_MIME, ext)
    ? RASTER_EXT_TO_MIME[/** @type {keyof typeof RASTER_EXT_TO_MIME} */ (ext)]
    : null;

  if (!inferred) {
    return { ok: false, error: INVALID_PHOTO_MIME_ERROR };
  }
  return { ok: true, mime: inferred };
}

/**
 * Возвращает эффективный стиль оверлея камеры для текущей позы:
 * в `"silhouette"` сохраняет `"photo"`, иначе форсирует `"ghost"`;
 * в `"face"` сохраняет `"photo"`, иначе форсирует `"outline"` (без скелета и «Призрака»).
 * @param {{ trackingMode?: unknown } | null | undefined} ref
 * @param {import("./types.js").OverlayStyle} requestedStyle
 * @returns {import("./types.js").OverlayStyle}
 */
export function resolveEffectiveCameraOverlayStyle(ref, requestedStyle) {
  if (isSilhouetteTrackingMode(ref)) return requestedStyle === "photo" ? "photo" : "ghost";
  if (isFaceTrackingMode(ref)) return requestedStyle === "photo" ? "photo" : "outline";
  return requestedStyle;
}

/**
 * Возвращает честную маркировку режима трекинга позы (`0` middot, legacy `{}` -> `"skeleton"`).
 * @param {{ trackingMode?: unknown } | null | undefined} pose
 * @param {"RU" | "EN"} [lang]
 * @returns {{
 *   mode: import("./types.js").TrackingMode,
 *   supportsVoiceAuto: boolean,
 *   tone: "amber" | "coating",
 *   shortLabel: string,
 *   detailLabel: string,
 *   cameraPillLabel: string
 * }}
 */
export function resolvePoseTrackingBadge(pose, lang = "RU") {
  const isEn = lang === "EN";
  const mode = resolvePoseTrackingMode(pose);
  if (mode === "silhouette") {
    return {
      mode: "silhouette",
      supportsVoiceAuto: false,
      tone: "amber",
      shortLabel: isEn ? "Silhouette, 5s" : "Силуэт, 5с",
      detailLabel: isEn
        ? "Silhouette: contour and 5s timer (no voice/auto)"
        : "Силуэт: контур и таймер 5с (без автозатвора и голоса)",
      cameraPillLabel: isEn ? "Silhouette: no auto, 5s timer" : "Силуэт: без авто, таймер 5с"
    };
  }
  if (mode === "face") {
    return {
      mode: "face",
      supportsVoiceAuto: true,
      tone: "coating",
      shortLabel: isEn ? "Auto" : "Авто",
      detailLabel: isEn ? "Portrait voice and auto-shutter" : "Голос и автозатвор (портрет)",
      cameraPillLabel: ""
    };
  }
  return {
    mode: "skeleton",
    supportsVoiceAuto: true,
    tone: "coating",
    shortLabel: isEn ? "Auto" : "Авто",
    detailLabel: isEn ? "Voice and auto-shutter" : "Голос и автозатвор",
    cameraPillLabel: ""
  };
}

/**
 * Считает соотношение авто-поз и силуэтных поз в подборке (`0` middot).
 * @param {readonly ({ trackingMode?: unknown } | null | undefined)[] | null | undefined} poses
 * @param {"RU" | "EN"} [lang]
 * @returns {{ total: number, autoCount: number, silhouetteCount: number, label: string }}
 */
export function summarizePackTracking(poses, lang = "RU") {
  const list = Array.isArray(poses) ? poses : [];
  const isEn = lang === "EN";
  const total = list.length;
  let silhouetteCount = 0;
  for (const pose of list) {
    if (isSilhouetteTrackingMode(pose)) silhouetteCount += 1;
  }
  const autoCount = total - silhouetteCount;
  let label = "";
  if (total > 0) {
    if (silhouetteCount === 0) {
      label = isEn ? "Voice and auto" : "Голос и авто";
    } else if (autoCount === 0) {
      label = isEn ? "Silhouette, 5s timer" : "Силуэт, таймер 5с";
    } else {
      label = isEn
        ? `${autoCount} auto, ${silhouetteCount} silhouette`
        : `${autoCount} авто, ${silhouetteCount} силуэт`;
    }
  }
  return { total, autoCount, silhouetteCount, label };
}

/**
 * Формирует решение конвейера камеры для режима `"silhouette"`:
 * без оценки скелета, без автоспуска, без голосовых подсказок и без HUD-пилюли «Встань в кадр».
 * @param {number} shutterCooldownMs
 * @param {number} dtMs
 * @param {import("./types.js").JointPoint[] | null} refLms
 */
export function buildSilhouetteFrameDecision(shutterCooldownMs, dtMs, refLms) {
  return {
    mode: /** @type {const} */ ("silhouette"),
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
    refLms: refLms || null,
    evaluation: null
  };
}
