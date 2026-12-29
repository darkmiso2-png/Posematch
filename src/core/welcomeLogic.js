/** DOM-free логика 4-шагового старта Pozy (`[WELCOME-V13-COMPACT]`), 3-шагового тура и 4 подсказок Слоя 2. */
import { clamp } from "./poseMath.js";

export const WELCOME_SEEN_KEY = "pozy_welcome_seen_v1";
export const WELCOME_AUDIO_LOCK_TOLERANCE_DEG = 14;
export const COACH_HINT_KEYS = /** @type {const} */ ({
  posePills: "pozy_hint_pose_pills_v1",
  surpriseSwipe: "pozy_hint_surprise_swipe_v1",
  galleryXray: "pozy_hint_gallery_xray_v1",
  cameraSoloTips: "pozy_hint_camera_solo_v1"
});
export const WELCOME_STEP_IDS = /** @type {const} */ ([
  "v13-welcome-step1",
  "v13-welcome-step2",
  "v13-welcome-step3",
  "v13-welcome-step4"
]);
export const WELCOME_TOUR_STEP_IDS = /** @type {const} */ ([
  "v13-tour-tips",
  "v13-tour-audio",
  "v13-tour-xray"
]);
export const WELCOME_AUDIO_LIMB_ORDER = /** @type {const} */ (["armR", "armL", "legL", "legR"]);

/** @typedef {(typeof WELCOME_STEP_IDS)[number]} WelcomeStepId */
/** @typedef {(typeof WELCOME_TOUR_STEP_IDS)[number]} WelcomeTourStepId */
/** @typedef {WelcomeStepId | WelcomeTourStepId} WelcomeAnyStepId */
/** @typedef {"firstRun" | "replay" | "tour"} WelcomeOpenMode */
/** @typedef {"surprise" | "ideas" | "upload" | "camera" | "skip" | "closeReplay"} WelcomeExitAction */
/** @typedef {keyof typeof COACH_HINT_KEYS} CoachHintId */
/** @typedef {(typeof WELCOME_AUDIO_LIMB_ORDER)[number]} WelcomeAudioLimbId */
/** @typedef {"search" | "hint" | "lock"} WelcomeMatchTier */
/** @typedef {{ coating: import("./types.js").CoatingTheme, audioFxEnabled: boolean, soundProfile: import("./types.js").SoundProfile, shutterSoundId: import("./types.js").ShutterSoundId }} WelcomeSettingsSnapshot */
/** @typedef {Partial<WelcomeSettingsSnapshot>} WelcomeSettingsPatch */
/** @typedef {{ targetScreen: "ideas" | "hub" | "camera" | null, openSheet: "ideaSurprise" | "uploadPhoto" | null, activateCamera: boolean, persistSeen: boolean }} WelcomeExitRoute */
/** @typedef {{ parts: Record<WelcomeAudioLimbId, number>, done: Record<WelcomeAudioLimbId, boolean> }} WelcomeAudioGameState */
/**
 * @typedef {{
 *   score: number,
 *   tier: WelcomeMatchTier,
 *   gap: number,
 *   dx: number,
 *   dy: number,
 *   rollDeg: number,
 *   camScale: number,
 *   pitchDeg: number,
 *   pitchDotTop: number,
 *   sc: number,
 *   cw: number,
 *   ch: number,
 *   ox: number,
 *   oy: number,
 *   pivX: number,
 *   pivY: number
 * }} WelcomeStep5FrameTransform
 */

const INITIAL_LIMB_ANGLES = /** @type {const} */ ({ armR: -46, armL: 44, legL: -28, legR: -24 });
const LIMB_CUES = /** @type {const} */ ({
  armR: {
    cue: "Поверни правую руку чуть выше — слушай ускорение сигнала",
    speak: "Подними правую руку чуть выше"
  },
  armL: {
    cue: "Теперь выровняй левую руку до мягкого щелчка",
    speak: "Теперь левую руку чуть шире"
  },
  legL: {
    cue: "Выставь левую ногу в линию контура",
    speak: "Сдвинь левую ногу ближе"
  },
  legR: {
    cue: "Последний штрих — дотяни правую ногу до «Замри!»",
    speak: "Последний шаг, выровняй правую ногу"
  }
});

/** @param {string} stepId @returns {boolean} */
function isTourStep(stepId) {
  return WELCOME_TOUR_STEP_IDS.includes(/** @type {WelcomeTourStepId} */ (stepId));
}

/** @param {{ seenValue: string | null | undefined, hasStartupImport: boolean }} opts @returns {boolean} */
export function shouldAutoShowWelcome(opts) {
  return Boolean(opts && !opts.hasStartupImport && opts.seenValue !== "1");
}

/** @param {CoachHintId} hintId @param {string | null | undefined} seenValue @returns {boolean} */
export function shouldShowCoachHint(hintId, seenValue) {
  return Object.prototype.hasOwnProperty.call(COACH_HINT_KEYS, hintId) && seenValue !== "1";
}

/** @param {string} stepId @param {WelcomeOpenMode} [mode] @returns {number} */
export function resolveWelcomeStepIndex(stepId, mode = "firstRun") {
  if (mode === "tour" || isTourStep(stepId)) {
    return WELCOME_TOUR_STEP_IDS.indexOf(/** @type {WelcomeTourStepId} */ (stepId));
  }
  return WELCOME_STEP_IDS.indexOf(/** @type {WelcomeStepId} */ (stepId));
}

/**
 * @param {WelcomeAnyStepId} stepId
 * @param {-1 | 1} delta
 * @param {WelcomeOpenMode} [mode]
 * @returns {WelcomeAnyStepId | null}
 */
export function getNextWelcomeStep(stepId, delta, mode = "firstRun") {
  const useTour = mode === "tour" || isTourStep(stepId);
  const list = useTour ? WELCOME_TOUR_STEP_IDS : WELCOME_STEP_IDS;
  const idx = resolveWelcomeStepIndex(stepId, useTour ? "tour" : mode);
  if (idx < 0) return null;
  const next = idx + (delta >= 0 ? 1 : -1);
  return next >= 0 && next < list.length ? list[next] : null;
}

/** @param {WelcomeExitAction} action @param {WelcomeOpenMode} mode @returns {WelcomeExitRoute} */
export function resolveWelcomeExitRoute(action, mode) {
  const persistSeen = mode === "firstRun";
  if (!persistSeen && (action === "closeReplay" || action === "skip")) {
    return { targetScreen: null, openSheet: null, activateCamera: false, persistSeen: false };
  }
  if (action === "surprise") {
    return { targetScreen: "ideas", openSheet: "ideaSurprise", activateCamera: false, persistSeen };
  }
  if (action === "upload") {
    return { targetScreen: "hub", openSheet: "uploadPhoto", activateCamera: false, persistSeen };
  }
  if (action === "camera") {
    return { targetScreen: "camera", openSheet: null, activateCamera: true, persistSeen };
  }
  if (action === "ideas" || action === "skip") {
    return { targetScreen: "ideas", openSheet: null, activateCamera: false, persistSeen };
  }
  return { targetScreen: null, openSheet: null, activateCamera: false, persistSeen: false };
}

/**
 * Вычисляет 1:1 матрицу смещения, наклона и масштаба живого кадра и живого скелета тренажёра `85%`
 * относительно неподвижного эталонного контура (DOM-free).
 * @param {{ score?: number | null, stageW?: number | null, stageH?: number | null, imgW?: number | null, imgH?: number | null, anchorY?: number | null }} [input]
 * @returns {WelcomeStep5FrameTransform}
 */
export function computeWelcomeStep5FrameTransform(input = {}) {
  const safeScore =
    typeof input?.score === "number" && Number.isFinite(input.score)
      ? clamp(Math.round(input.score), 35, 96)
      : 42;
  const safeStageW =
    typeof input?.stageW === "number" && Number.isFinite(input.stageW) && input.stageW > 0
      ? input.stageW
      : 390;
  const safeStageH =
    typeof input?.stageH === "number" && Number.isFinite(input.stageH) && input.stageH > 0
      ? input.stageH
      : 844;
  const safeImgW =
    typeof input?.imgW === "number" && Number.isFinite(input.imgW) && input.imgW > 0
      ? input.imgW
      : 600;
  const safeImgH =
    typeof input?.imgH === "number" && Number.isFinite(input.imgH) && input.imgH > 0
      ? input.imgH
      : 800;
  const safeAnchorY =
    typeof input?.anchorY === "number" && Number.isFinite(input.anchorY)
      ? clamp(input.anchorY, 0, 1)
      : 0.18;
  const cov = computeWelcomeCoverTransform({
    stageW: safeStageW,
    stageH: safeStageH,
    imgW: safeImgW,
    imgH: safeImgH,
    anchorY: safeAnchorY
  });
  /** @type {WelcomeMatchTier} */
  const tier = safeScore >= 85 ? "lock" : safeScore >= 45 ? "hint" : "search";
  const lk = tier === "lock";
  const gap = lk ? 0 : clamp((85 - safeScore) / 50, 0, 1);
  const dx = lk ? 0 : Number((-gap * 28).toFixed(1));
  const dy = lk ? 0 : Number((gap * 16).toFixed(1));
  const rollDeg = lk ? 0 : Number((-gap * 7.2).toFixed(2));
  const camScale = lk ? 1 : Number((1 + Math.max(gap * 0.18, 0.035 + gap * 0.155)).toFixed(4));
  const pitchDeg = lk ? 0 : Math.round(gap * -14) || 0;
  const pitchDotTop = lk ? 50 : Number((50 + gap * 34).toFixed(1));
  const pivX = Number((safeStageW * 0.5).toFixed(1));
  const pivY = Number((safeStageH * 0.42).toFixed(1));
  return {
    score: safeScore,
    tier,
    gap,
    dx,
    dy,
    rollDeg,
    camScale,
    pitchDeg,
    pitchDotTop,
    sc: cov.scale,
    cw: cov.imgW,
    ch: cov.imgH,
    ox: cov.imgLeft,
    oy: cov.imgTop,
    pivX,
    pivY
  };
}

/** @param {{ locked?: boolean, aim?: boolean }} [opts] @returns {WelcomeAudioGameState} */
export function createWelcomeAudioGameState(opts = {}) {
  if (opts.locked) {
    return {
      parts: { armR: 0, armL: 0, legL: 0, legR: 0 },
      done: { armR: true, armL: true, legL: true, legR: true }
    };
  }
  if (opts.aim) {
    return {
      parts: { armR: 0, armL: 0, legL: -20, legR: -24 },
      done: { armR: true, armL: true, legL: false, legR: false }
    };
  }
  return {
    parts: { ...INITIAL_LIMB_ANGLES },
    done: { armR: false, armL: false, legL: false, legR: false }
  };
}

/** @param {WelcomeAudioGameState} state @returns {WelcomeAudioLimbId | null} */
function findActiveLimb(state) {
  for (const id of WELCOME_AUDIO_LIMB_ORDER) {
    if (!state.done[id]) return id;
  }
  return null;
}

/** @param {WelcomeAudioGameState} state @param {WelcomeAudioLimbId} limbId @param {number} angleDeg @returns {WelcomeAudioGameState} */
export function applyWelcomeLimbDrag(state, limbId, angleDeg) {
  const activePart = findActiveLimb(state);
  if (!activePart || limbId !== activePart || !Number.isFinite(angleDeg)) return state;
  const clamped = clamp(angleDeg, -90, 90);
  const caught = Math.abs(clamped) <= WELCOME_AUDIO_LOCK_TOLERANCE_DEG;
  return {
    parts: { ...state.parts, [limbId]: caught ? 0 : clamped },
    done: { ...state.done, [limbId]: caught }
  };
}

/** @param {WelcomeAudioGameState} state */
export function computeWelcomeAudioGameView(state) {
  const activePart = findActiveLimb(state);
  const doneCount = WELCOME_AUDIO_LIMB_ORDER.filter((id) => state.done[id]).length;
  if (doneCount === WELCOME_AUDIO_LIMB_ORDER.length || !activePart) {
    return {
      activePart: /** @type {WelcomeAudioLimbId | null} */ (null),
      doneCount: 4,
      allLocked: true,
      score: 100,
      tier: /** @type {WelcomeMatchTier} */ ("lock"),
      radarBars: 5,
      pingIntervalMs: 240,
      cueText: "Все 4 точки на месте — кадр снят без экрана",
      speakText: "Замри! Отличный кадр, снято"
    };
  }
  const proximity = clamp(1 - Math.abs(state.parts[activePart] ?? 45) / 60, 0, 1);
  const score = clamp(Math.round(doneCount * 21 + proximity * 19), 15, 84);
  /** @type {WelcomeMatchTier} */
  const tier = doneCount >= 1 || score >= 45 ? "hint" : "search";
  const radarBars = clamp(1 + Math.round(proximity * 3) + (doneCount >= 2 ? 1 : 0), 1, 5);
  const pingIntervalMs = score >= 70 ? 115 : score >= 50 ? 185 : 270;
  return {
    activePart,
    doneCount,
    allLocked: false,
    score,
    tier,
    radarBars,
    pingIntervalMs,
    cueText: LIMB_CUES[activePart].cue,
    speakText: LIMB_CUES[activePart].speak
  };
}

/** @param {number} totalPoses @returns {string} */
export function formatWelcomeCatalogCount(totalPoses) {
  const safe = Number.isFinite(totalPoses) ? Math.floor(totalPoses) : 115;
  return `${Math.max(115, safe)}+`;
}

/**
 * Вычисляет 1:1 `cover`-кроп фото для сцены X-Ray и тренажёра с сохранением headroom (`anchorY`).
 * @param {{ stageW: number, stageH: number, imgW: number, imgH: number, anchorY?: number }} opts
 */
export function computeWelcomeCoverTransform(opts) {
  const { stageW, stageH, imgW, imgH, anchorY = 0.28 } = opts || {};
  if (
    !Number.isFinite(stageW) ||
    !Number.isFinite(stageH) ||
    !Number.isFinite(imgW) ||
    !Number.isFinite(imgH) ||
    stageW <= 0 ||
    stageH <= 0 ||
    imgW <= 0 ||
    imgH <= 0
  ) {
    return { scale: 1, imgW: 0, imgH: 0, imgLeft: 0, imgTop: 0 };
  }
  const scale = Math.max(stageW / imgW, stageH / imgH);
  const [rw, rh] = [imgW * scale, imgH * scale];
  const ay = Number.isFinite(anchorY) ? clamp(anchorY, 0, 1) : 0.28;
  return { scale, imgW: rw, imgH: rh, imgLeft: (stageW - rw) * 0.5, imgTop: (stageH - rh) * ay };
}
