import { t } from "../../core/i18n.js";
import { sanitizeTargetPitchDeg } from "../../core/pitchGuidanceLogic.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";

const CALIBRATION_MENTOR_TIP_KEYS = Object.freeze({
  default_skeleton: "calib.m.default",
  default_silhouette: "calib.m.sil",
  default_face: "calib.m.face",
  default_nohuman: "calib.m.noHuman",
  mode_skeleton: "calib.m.modeSkel",
  mode_silhouette: "calib.m.modeSil",
  mode_face: "calib.m.modeFace",
  framing_auto: "calib.m.frAuto",
  framing_full: "calib.m.frFull",
  framing_waist: "calib.m.frWaist",
  framing_closeup: "calib.m.frCloseup",
  face_oval: "calib.m.oval",
  face_axes: "calib.m.axes",
  face_missing: "calib.m.noFace",
  sparse: "calib.m.lowPts",
  sil_hidden: "calib.m.silHid",
  sil_fallback: "calib.m.bgMerge",
  pitch_any: "calib.m.pAny",
  "pitch_-15": "calib.m.pLow",
  pitch_0: "calib.m.pZero",
  "pitch_+15": "calib.m.pHigh",
  swap: "calib.m.swapLr",
  mirror: "calib.m.flip",
  unclump: "calib.m.unclump",
  qr_locked_mode: "calib.m.qrSkel",
  qr_locked_sparse: "calib.m.qrMin",
  qr_locked_nohuman: "calib.m.qrNoHum",
  manual_unlocked: "calib.m.manual"
});

/** @typedef {keyof typeof CALIBRATION_MENTOR_TIP_KEYS} CalibrationMentorTipKey */

/** @type {Readonly<Record<string, string>>} */
export const CALIBRATION_MENTOR_TIPS = Object.freeze(
  Object.fromEntries(
    Object.entries(CALIBRATION_MENTOR_TIP_KEYS).map(([k, i18nKey]) => [k, t(i18nKey, "RU")])
  )
);

/**
 * Возвращает локализованную подсказку Пози-наставника в Калибровке (`RU | EN`, в т.ч. `Л ↔ П`).
 * @param {string} key
 * @param {unknown} [lang]
 * @returns {string}
 */
export function getCalibrationMentorTip(key, lang = "RU") {
  const i18nKey = Object.prototype.hasOwnProperty.call(CALIBRATION_MENTOR_TIP_KEYS, key)
    ? CALIBRATION_MENTOR_TIP_KEYS[/** @type {CalibrationMentorTipKey} */ (key)]
    : "";
  return i18nKey ? t(i18nKey, lang) : "";
}

/** @type {Readonly<Record<import("../../core/types.js").TrackingMode, readonly CalibrationMentorTipKey[]>>} */
const CYCLE_TIPS_BY_MODE = Object.freeze({
  skeleton: ["mode_skeleton", "pitch_-15", "swap", "mirror"],
  silhouette: ["mode_silhouette", "pitch_0", "mirror", "qr_locked_mode"],
  face: ["mode_face", "face_oval", "face_axes", "pitch_+15"]
});

const WINK_DURATION_MS = 680;

/**
 * Преобразует целевой угол наклона в ключ объяснения Пози-наставника.
 * @param {number | null | undefined} deg
 * @returns {"pitch_any" | "pitch_-15" | "pitch_0" | "pitch_+15"}
 */
export function getPitchMentorTipKey(deg) {
  const clean = sanitizeTargetPitchDeg(deg);
  if (clean === null) return "pitch_any";
  if (clean < 0) return "pitch_-15";
  if (clean > 0) return "pitch_+15";
  return "pitch_0";
}

/**
 * @typedef {Object} CalibrationMentorViewRefs
 * @property {HTMLElement} noHumanCardEl
 * @property {HTMLButtonElement} pickOtherBtn
 * @property {HTMLButtonElement} manualPlaceBtn
 * @property {(visible: boolean) => void} setNoHumanVisible
 * @property {HTMLButtonElement} pozyStripEl
 * @property {HTMLElement} pozySlotEl
 * @property {HTMLElement} pozyTextEl
 * @property {(p: { defaultText: string, mode: import("../../core/types.js").TrackingMode, noHumanBlocked: boolean, puzzled: boolean, lang?: unknown }) => void} syncStrip
 * @property {(key: CalibrationMentorTipKey, opts?: { wink?: boolean, playSound?: boolean }) => void} explain
 * @property {() => void} cycleTip
 * @property {() => void} clearExplanation
 * @property {() => void} reset
 * @property {() => void} destroy
 */

/**
 * Создаёт честный Empty-state «0 людей на фото» (Вариант A, `puzzled`-Пози)
 * и живую 1-тап строку Пози-наставника `.calib-pozy-strip` (мини-сквиртл + словарь на «ты»).
 * @returns {CalibrationMentorViewRefs}
 */
export function createCalibrationMentorView() {
  const noHumanCardEl = document.createElement("div");
  noHumanCardEl.id = "calib-no-human-card";
  noHumanCardEl.className = "calib-no-human-card glass opal";
  noHumanCardEl.setAttribute("role", "status");
  noHumanCardEl.setAttribute("aria-live", "polite");
  noHumanCardEl.hidden = true;

  const noHumanMascotWrap = document.createElement("div");
  noHumanMascotWrap.className = "calib-no-human-mascot";
  noHumanMascotWrap.setAttribute("aria-hidden", "true");

  const noHumanTitle = markI18n(document.createElement("h3"), "calib.m.noHumTitle");
  noHumanTitle.className = "calib-no-human-title";

  const noHumanSub = markI18n(document.createElement("p"), "calib.m.noHumDesc");
  noHumanSub.className = "calib-no-human-sub";

  const noHumanBtns = document.createElement("div");
  noHumanBtns.className = "calib-no-human-btns";

  const pickOtherBtn = markI18n(document.createElement("button"), "calib.m.pickOther");
  pickOtherBtn.id = "calib-btn-pick-other";
  pickOtherBtn.type = "button";
  pickOtherBtn.className = "btn-pearl btn-pearl--pill calib-no-human-primary";

  const manualPlaceBtn = markI18n(document.createElement("button"), "calib.m.placeMan");
  manualPlaceBtn.id = "calib-btn-manual-place";
  manualPlaceBtn.type = "button";
  manualPlaceBtn.className = "calib-no-human-secondary";

  noHumanBtns.append(pickOtherBtn, manualPlaceBtn);
  noHumanCardEl.append(noHumanMascotWrap, noHumanTitle, noHumanSub, noHumanBtns);

  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let noHumanMascot = null;

  /** @param {boolean} visible */
  function setNoHumanVisible(visible) {
    noHumanCardEl.hidden = !visible;
    if (visible && !noHumanMascot) {
      noHumanMascot = createSquircleMascot({
        size: "sm",
        interactive: false,
        active: false,
        fixedExpression: "puzzled"
      });
      noHumanMascotWrap.replaceChildren(noHumanMascot.el);
    }
  }

  const pozyStripEl = document.createElement("button");
  pozyStripEl.id = "calib-info-label";
  pozyStripEl.type = "button";
  pozyStripEl.className = "calib-pozy-strip";
  pozyStripEl.setAttribute("aria-live", "polite");
  markI18n(pozyStripEl, "calib.mentorAria", "aria");

  const pozySlotEl = document.createElement("span");
  pozySlotEl.id = "calib-hint-pozy";
  pozySlotEl.className = "calib-pozy-slot";
  pozySlotEl.setAttribute("aria-hidden", "true");

  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let stripMascot = null;
  /** @type {"happy" | "puzzled" | "wink"} */
  let currentExpr = "happy";

  function ensureStripMascot() {
    if (stripMascot) return stripMascot;
    stripMascot = createSquircleMascot({
      size: "mini",
      interactive: false,
      active: false,
      fixedExpression: currentExpr
    });
    pozySlotEl.replaceChildren(stripMascot.el);
    return stripMascot;
  }
  ensureStripMascot();

  const pozyTextEl = document.createElement("span");
  pozyTextEl.id = "calib-framing-hint-text";
  pozyTextEl.className = "calib-pozy-text";
  pozyTextEl.textContent = CALIBRATION_MENTOR_TIPS.default_skeleton;
  pozyStripEl.append(pozySlotEl, pozyTextEl);

  /** @type {CalibrationMentorTipKey | null} */
  let overrideKey = null;
  /** @type {import("../../core/types.js").TrackingMode} */
  let activeMode = "skeleton";
  let isNoHumanBlocked = false;
  let defaultText = CALIBRATION_MENTOR_TIPS.default_skeleton;
  /** @type {unknown} */
  let currentLang = "RU";
  /** @type {"happy" | "puzzled"} */
  let defaultExpr = "happy";
  let isWinking = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let winkTimerId = null;

  function clearWinkTimer() {
    if (winkTimerId !== null) clearTimeout(winkTimerId);
    winkTimerId = null;
    isWinking = false;
  }

  function renderStrip() {
    pozyTextEl.textContent =
      overrideKey !== null ? getCalibrationMentorTip(overrideKey, currentLang) : defaultText;
    pozyStripEl.classList.toggle("is-explaining", overrideKey !== null);
    const expr = isWinking ? "wink" : defaultExpr;
    const mascot = ensureStripMascot();
    if (expr !== currentExpr) {
      currentExpr = expr;
      mascot.update({ fixedExpression: expr });
    }
  }

  /** @param {{ defaultText: string, mode: import("../../core/types.js").TrackingMode, noHumanBlocked: boolean, puzzled: boolean, lang?: unknown }} p */
  function syncStrip(p) {
    const prevPuzzled = defaultExpr === "puzzled";
    if (p.lang !== undefined) currentLang = p.lang;
    activeMode = p.mode;
    isNoHumanBlocked = p.noHumanBlocked;
    defaultText = p.defaultText;
    defaultExpr = p.puzzled ? "puzzled" : "happy";
    if (!prevPuzzled && p.puzzled && !isNoHumanBlocked) {
      overrideKey = null;
      clearWinkTimer();
    }
    if (
      isNoHumanBlocked &&
      overrideKey !== null &&
      overrideKey !== "qr_locked_nohuman" &&
      overrideKey !== "default_nohuman"
    ) {
      overrideKey = null;
      clearWinkTimer();
    }
    renderStrip();
  }

  /** @param {CalibrationMentorTipKey} key @param {{ wink?: boolean, playSound?: boolean }} [opts] */
  function explain(key, opts = {}) {
    if (!Object.prototype.hasOwnProperty.call(CALIBRATION_MENTOR_TIP_KEYS, key)) return;
    overrideKey = key;
    clearWinkTimer();
    if (opts.wink) {
      isWinking = true;
      winkTimerId = setTimeout(() => {
        winkTimerId = null;
        isWinking = false;
        renderStrip();
      }, WINK_DURATION_MS);
    }
    if (opts.playSound) playMentorTip(true);
    renderStrip();
  }

  function cycleTip() {
    if (isNoHumanBlocked) {
      explain("default_nohuman", { wink: false, playSound: true });
      return;
    }
    const list = CYCLE_TIPS_BY_MODE[activeMode] || CYCLE_TIPS_BY_MODE.skeleton;
    const idx = overrideKey ? list.indexOf(overrideKey) : -1;
    explain(list[(idx + 1) % list.length], { wink: true, playSound: true });
  }

  function clearExplanation() {
    overrideKey = null;
    clearWinkTimer();
    renderStrip();
  }

  function reset() {
    overrideKey = null;
    isNoHumanBlocked = false;
    defaultExpr = "happy";
    defaultText = getCalibrationMentorTip("default_skeleton", currentLang);
    clearWinkTimer();
    setNoHumanVisible(false);
    renderStrip();
  }

  function destroy() {
    clearWinkTimer();
    if (stripMascot) {
      stripMascot.destroy();
      stripMascot = null;
    }
    if (noHumanMascot) {
      noHumanMascot.destroy();
      noHumanMascot = null;
    }
    noHumanMascotWrap.replaceChildren();
    pozySlotEl.replaceChildren();
  }

  return {
    noHumanCardEl,
    pickOtherBtn,
    manualPlaceBtn,
    setNoHumanVisible,
    pozyStripEl,
    pozySlotEl,
    pozyTextEl,
    syncStrip,
    explain,
    cycleTip,
    clearExplanation,
    reset,
    destroy
  };
}
