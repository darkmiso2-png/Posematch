/** DOM-free логика 9-шагового приветственного онбординга Pozy (`[WELCOME-V13]`, Арка А) и Слоя 2. */
import { clamp } from "./poseMath.js";

export const WELCOME_SEEN_KEY = "pozy_welcome_seen_v1";
export const WELCOME_AUDIO_LOCK_TOLERANCE_DEG = 14;
export const COACH_HINT_KEYS = /** @type {const} */ ({
  posePills: "pozy_hint_pose_pills_v1",
  surpriseSwipe: "pozy_hint_surprise_swipe_v1",
  galleryXray: "pozy_hint_gallery_xray_v1"
});
export const WELCOME_STEP_IDS = /** @type {const} */ ([
  "v13-welcome-step1",
  "v13-welcome-step2",
  "v13-welcome-step3",
  "v13-welcome-step4",
  "v13-welcome-step5",
  "v13-welcome-step6",
  "v13-welcome-step7",
  "v13-welcome-step8",
  "v13-welcome-step9"
]);
export const WELCOME_AUDIO_LIMB_ORDER = /** @type {const} */ (["armR", "armL", "legL", "legR"]);

/** @typedef {(typeof WELCOME_STEP_IDS)[number]} WelcomeStepId */
/** @typedef {"firstRun" | "replay"} WelcomeOpenMode */
/** @typedef {"surprise" | "ideas" | "upload" | "camera" | "skip" | "closeReplay"} WelcomeExitAction */
/** @typedef {keyof typeof COACH_HINT_KEYS} CoachHintId */
/** @typedef {(typeof WELCOME_AUDIO_LIMB_ORDER)[number]} WelcomeAudioLimbId */
/** @typedef {"search" | "hint" | "lock"} WelcomeMatchTier */
/** @typedef {{ coating: import("./types.js").CoatingTheme, audioFxEnabled: boolean, soundProfile: import("./types.js").SoundProfile, shutterSoundId: import("./types.js").ShutterSoundId }} WelcomeSettingsSnapshot */
/** @typedef {Partial<WelcomeSettingsSnapshot>} WelcomeSettingsPatch */
/** @typedef {{ targetScreen: "ideas" | "hub" | "camera" | null, openSheet: "ideaSurprise" | "uploadPhoto" | null, activateCamera: boolean, persistSeen: boolean }} WelcomeExitRoute */
/** @typedef {{ parts: Record<WelcomeAudioLimbId, number>, done: Record<WelcomeAudioLimbId, boolean> }} WelcomeAudioGameState */

const INITIAL_LIMB_ANGLES = /** @type {const} */ ({ armR: -46, armL: 44, legL: 34, legR: -42 });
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
    speak: "Сдвинь левую ногу чуть ближе к центру"
  },
  legR: {
    cue: "Последний штрих — дотяни правую ногу до «Замри!»",
    speak: "Последний шаг, выровняй правую ногу"
  }
});

/** @param {{ seenValue: string | null | undefined, hasStartupImport: boolean }} opts @returns {boolean} */
export function shouldAutoShowWelcome(opts) {
  return Boolean(opts && !opts.hasStartupImport && opts.seenValue !== "1");
}

/** @param {CoachHintId} hintId @param {string | null | undefined} seenValue @returns {boolean} */
export function shouldShowCoachHint(hintId, seenValue) {
  return Object.prototype.hasOwnProperty.call(COACH_HINT_KEYS, hintId) && seenValue !== "1";
}

/** @param {string} stepId @returns {number} */
export function resolveWelcomeStepIndex(stepId) {
  return WELCOME_STEP_IDS.indexOf(/** @type {WelcomeStepId} */ (stepId));
}

/** @param {WelcomeStepId} stepId @param {-1 | 1} delta @returns {WelcomeStepId | null} */
export function getNextWelcomeStep(stepId, delta) {
  const idx = resolveWelcomeStepIndex(stepId);
  if (idx < 0) return null;
  const next = idx + (delta >= 0 ? 1 : -1);
  return next >= 0 && next < WELCOME_STEP_IDS.length ? WELCOME_STEP_IDS[next] : null;
}

/** @param {WelcomeExitAction} action @param {WelcomeOpenMode} mode @returns {WelcomeExitRoute} */
export function resolveWelcomeExitRoute(action, mode) {
  const persistSeen = mode !== "replay";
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
 * Оценивает совпадение 2-осевого гироскопа на Шаге 5 (`Автозатвор 88%`).
 * @param {{ gamma: number | null | undefined, beta: number | null | undefined, baseBeta?: number }} input
 * @returns {{ score: number, tier: WelcomeMatchTier, horizonDeg: number, pitchNorm: number }}
 */
export function computeWelcomeGyroScore(input) {
  const gamma = input?.gamma;
  const beta = input?.beta;
  const baseBeta =
    typeof input?.baseBeta === "number" && Number.isFinite(input.baseBeta) ? input.baseBeta : 86;
  if (
    typeof gamma !== "number" ||
    !Number.isFinite(gamma) ||
    typeof beta !== "number" ||
    !Number.isFinite(beta)
  ) {
    return { score: 42, tier: "search", horizonDeg: -8.5, pitchNorm: 0.78 };
  }
  const betaDelta = beta - baseBeta;
  const combinedErr = Math.min(
    1,
    (Math.min(32, Math.abs(betaDelta)) / 26) * 0.55 + (Math.min(24, Math.abs(gamma)) / 18) * 0.45
  );
  const score = clamp(Math.round(92 - combinedErr * 54), 35, 96);
  /** @type {WelcomeMatchTier} */
  const tier = score >= 85 ? "lock" : score >= 45 ? "hint" : "search";
  const horizonDeg = tier === "lock" ? 0 : Math.round(clamp(gamma * 0.65, -14, 14) * 10) / 10;
  const pitchNorm = tier === "lock" ? 0.5 : clamp(0.5 - betaDelta * 0.014, 0.16, 0.84);
  return { score, tier, horizonDeg, pitchNorm };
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
      parts: { armR: 0, armL: 0, legL: 18, legR: -42 },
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
      cueText: "Замри! Все 4 точки на месте — кадр снят на заднюю камеру",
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
 * Вычисляет 1:1 `cover`-кроп фото для сцены X-Ray (Шаг 8) с сохранением headroom (`anchorY`).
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
