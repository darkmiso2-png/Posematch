import { sanitizeTargetPitchDeg } from "../../core/pitchGuidanceLogic.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { createSquircleMascot } from "../squircleMascot.js";

/** @type {Readonly<Record<string, string>>} */
export const CALIBRATION_MENTOR_TIPS = Object.freeze({
  default_skeleton: "Потяни точку для точности или тапни по любой кнопке — объясню, зачем она",
  default_silhouette:
    "Наложу мягкую тень позы поверх камеры — удобно вдвоём, сидя или в объёмной одежде",
  default_face: "Слежу за поворотом и наклоном головы — идеально для крупных портретов и селфи",
  default_nohuman:
    "На этом фото не нашёл человека — выбери другой кадр или нажми «Расставить вручную»",
  mode_skeleton:
    "Скелет: слежу за точками суставов и сам сделаю кадр, когда встанешь точно по позе",
  mode_silhouette:
    "Силуэт: наложу мягкий контур поверх камеры — отлично для арт-поз и съёмки вдвоём",
  mode_face: "Портрет: ловлю линию глаз и поворот головы — идеально для крупных кадров и селфи",
  framing_auto: "Авто: сам подберу план по точкам — полный рост, по пояс или крупно",
  framing_full: "Полный: оцениваю всю фигуру целиком, от головы до стоп",
  framing_waist: "По пояс: оцениваю верх тела и руки, ноги в кадре не обязательны",
  framing_closeup: "Крупно: оцениваю голову и плечи — удобно для крупных планов с руками",
  layer: "Слой меняет вид подсказки в Камере: мягкий контур, тонкие линии или призрак",
  layer_outline: "Контур: мягкая обводка фигуры поверх камеры, не перегружает кадр",
  layer_skeleton: "Линии: чёткий скелет с точками суставов для точного совпадения позы",
  layer_ghost: "Призрак: полупрозрачный силуэт позы поверх кадра — легко совместить с собой",
  face_oval: "Овал показывает границы лица, линию глаз и поворот головы в Камере",
  face_axes: "Оси показывают только линию глаз и поворот носа, чтобы не загораживать лицо",
  face_missing: "Лицо не видно на этом фото — выбери другой режим или другой кадр",
  sparse: "Мало точек для скелета — верни скрытые точки или перейди в режим «Силуэт»",
  sil_hidden: "Силуэт скрыт — сдвинь ползунок видимости вправо, чтобы увидеть контур",
  sil_fallback: "Фон слился с фигурой — оставил мягкий контур позы поверх кадра",
  pitch_any: "Ракурс: нажми, чтобы задать угол телефона — в Камере появится уровень наклона",
  "pitch_-15": "Нижний ракурс −15°: в Камере подскажу снять чуть снизу вверх — ноги длиннее",
  pitch_0: "Уровень глаз 0°: подскажу держать телефон ровно — естественные пропорции кадра",
  "pitch_+15":
    "Верхний ракурс +15°: подскажу снять чуть сверху — мягче овал лица и акцент на глаза",
  swap: "Поменял левую и правую руку местами без разворота фото — выручает в позах со спины",
  mirror: "Отразить: зеркалит фото и позу целиком — удобно повернуться к окну другой стороной",
  unclump: "Я слегка раздвинул слипшиеся точки, чтобы их удобно было тянуть. Откат — «Отменить»",
  qr_locked_mode: "QR-поза передаёт только линии скелета без твоего фото — переключись на «Скелет»",
  qr_locked_sparse: "QR-позе нужно минимум 2 активных сегмента — верни скрытые точки",
  qr_locked_nohuman:
    "Сначала выбери фото с человеком или нажми «Расставить вручную», чтобы создать QR-позу",
  manual_unlocked:
    "Поставил базовые точки по твоей команде — перетяни их по своей задумке и жми «Снимать»"
});

/** @typedef {keyof typeof CALIBRATION_MENTOR_TIPS} CalibrationMentorTipKey */

/** @type {Readonly<Record<import("../../core/types.js").TrackingMode, readonly string[]>>} */
const CYCLE_TIPS_BY_MODE = Object.freeze({
  skeleton: ["mode_skeleton", "pitch_-15", "swap", "mirror", "layer"],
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
 * @property {(p: { defaultText: string, mode: import("../../core/types.js").TrackingMode, noHumanBlocked: boolean, puzzled: boolean }) => void} syncStrip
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

  const noHumanTitle = document.createElement("h3");
  noHumanTitle.className = "calib-no-human-title";
  noHumanTitle.textContent = "Не нашёл человека на фото";

  const noHumanSub = document.createElement("p");
  noHumanSub.className = "calib-no-human-sub";
  noHumanSub.textContent =
    "Выбери другой кадр или обрежь ближе. Для сложных силуэтов точки можно расставить вручную";

  const noHumanBtns = document.createElement("div");
  noHumanBtns.className = "calib-no-human-btns";

  const pickOtherBtn = document.createElement("button");
  pickOtherBtn.id = "calib-btn-pick-other";
  pickOtherBtn.type = "button";
  pickOtherBtn.className = "btn-pearl btn-pearl--pill calib-no-human-primary";
  pickOtherBtn.textContent = "Выбрать другое фото";

  const manualPlaceBtn = document.createElement("button");
  manualPlaceBtn.id = "calib-btn-manual-place";
  manualPlaceBtn.type = "button";
  manualPlaceBtn.className = "calib-no-human-secondary";
  manualPlaceBtn.textContent = "Расставить вручную";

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
  pozyStripEl.setAttribute("aria-label", "Подсказка Пози — нажми для объяснения");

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

  /** @type {string | null} */
  let overrideKey = null;
  /** @type {import("../../core/types.js").TrackingMode} */
  let activeMode = "skeleton";
  let isNoHumanBlocked = false;
  let defaultText = CALIBRATION_MENTOR_TIPS.default_skeleton;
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
      overrideKey !== null ? CALIBRATION_MENTOR_TIPS[overrideKey] : defaultText;
    pozyStripEl.classList.toggle("is-explaining", overrideKey !== null);
    const expr = isWinking ? "wink" : defaultExpr;
    const mascot = ensureStripMascot();
    if (expr !== currentExpr) {
      currentExpr = expr;
      mascot.update({ fixedExpression: expr });
    }
  }

  /** @param {{ defaultText: string, mode: import("../../core/types.js").TrackingMode, noHumanBlocked: boolean, puzzled: boolean }} p */
  function syncStrip(p) {
    const prevPuzzled = defaultExpr === "puzzled";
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
    if (!CALIBRATION_MENTOR_TIPS[key]) return;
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
    defaultText = CALIBRATION_MENTOR_TIPS.default_skeleton;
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
