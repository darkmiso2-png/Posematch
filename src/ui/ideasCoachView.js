import { normalizeUiLang, t } from "../core/i18n.js";
import {
  IDEA_CONDITIONS,
  IDEA_WARMUP_NOTE_EN,
  IDEA_WARMUP_NOTE_RU,
  IDEA_WARMUP_TAG_EN,
  IDEA_WARMUP_TAG_RU,
  getConditionCoachCopy,
  sortAndSelectConditionChips
} from "../core/ideasConditions.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createConditionIcon } from "./ideasConditionIcons.js";
import { resolvePosePhotoSrc } from "./poseRefMedia.js";
import { createIdeaCoverMedia } from "./screens/ideasMediaHelper.js";
import { createSquircleMascot } from "./squircleMascot.js";
import { createUiIcon } from "./uiIcons.js";

const WINK_DURATION_MS = 680;

/**
 * Создаёт DOM-элемент (для `<button>` автоматически задаёт `type="button"`).
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [cls]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function mkEl(tag, cls = "", text = "") {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  if (tag === "button") /** @type {HTMLButtonElement} */ (el).type = "button";
  return el;
}

/**
 * Обёртка для `createIdeaCoverMedia` внутри карточек шторок.
 * @param {import("../core/types.js").PoseReference} pose
 * @param {string} alt
 */
export function createSheetPoseCover(pose, alt) {
  return createIdeaCoverMedia({
    src: resolvePosePhotoSrc(pose),
    alt,
    framing: pose.framing,
    photoPosition: pose.photoPosition,
    landmarks: pose.landmarks,
    eager: true
  });
}

/** @returns {HTMLParagraphElement} */
export function createSheetInlineError() {
  const el = mkEl("p", "pose-sheet-error");
  el.setAttribute("role", "alert");
  el.hidden = true;
  return el;
}

/**
 * @param {string} ariaLabel
 * @param {() => void} onClose
 * @returns {HTMLButtonElement}
 */
export function createSheetCloseBtn(ariaLabel, onClose) {
  const btn = mkEl("button", "sheet-close-btn");
  btn.setAttribute("aria-label", ariaLabel);
  btn.appendChild(createUiIcon("x", 15));
  btn.addEventListener("click", onClose);
  return btn;
}

/**
 * Строит пустое состояние внутри шторок Идей с озадаченным Pozy.
 * @param {string} title
 * @param {string} text
 * @param {string} [ctaLabel]
 * @param {(() => void) | null} [onCta]
 * @returns {{ el: HTMLDivElement, mascot: ReturnType<typeof createSquircleMascot> }}
 */
export function createSheetEmptyState(title, text, ctaLabel = "", onCta = null) {
  const el = mkEl("div", "ideas-sheet-empty");
  const mascot = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "puzzled"
  });
  el.append(
    mascot.el,
    mkEl("h4", "ideas-sheet-empty-title", title),
    mkEl("p", "ideas-sheet-empty-text", text)
  );
  if (ctaLabel && onCta) {
    const btn = mkEl("button", "btn-pearl pack-sheet-cta", ctaLabel);
    btn.addEventListener("click", onCta);
    el.appendChild(btn);
  }
  return { el, mascot };
}

/**
 * Оборачивает мини-сквиртл Pozy в контейнер нужного размера (24px или 28px).
 * @param {string} wrapperClass
 * @param {import("./squircleMascot.js").PozyExpression} [expr]
 * @returns {{ wrap: HTMLSpanElement, mascot: ReturnType<typeof createSquircleMascot> }}
 */
export function createPozyMiniChip(wrapperClass, expr = "happy") {
  const wrap = mkEl("span", wrapperClass);
  wrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: expr
  });
  wrap.appendChild(mascot.el);
  return { wrap, mascot };
}

/**
 * Строит мягкую янтарную заметку о разминке для условия `acrobatics`.
 * @param {"RU" | "EN"} [lang]
 * @returns {HTMLDivElement}
 */
function createWarmupNote(lang = "RU") {
  const note = mkEl("div", "pozy-warmup-note");
  const ic = mkEl("span", "pozy-warmup-ic");
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createConditionIcon("warmUp", 14));
  note.append(
    ic,
    mkEl("p", "pozy-warmup-text", lang === "EN" ? IDEA_WARMUP_NOTE_EN : IDEA_WARMUP_NOTE_RU)
  );
  return note;
}

/**
 * Создаёт интерактивный блок пилюль-условий и строку Пози-наставника.
 * @param {{
 *   conditionIds: readonly import("../core/ideasTypes.js").IdeaConditionId[],
 *   defaultText: string,
 *   lang?: "RU" | "EN",
 *   isWarmupDefault?: boolean
 * }} options
 * @returns {{ row: HTMLDivElement, strip: HTMLDivElement, warmupNote: HTMLDivElement | null, cleanup: () => void }}
 */
export function createInteractiveConditionCoach(options) {
  const { conditionIds, defaultText, isWarmupDefault = false } = options;
  const lang = normalizeUiLang(options.lang);
  const isEn = lang === "EN";

  const row = mkEl("div", "idea-cond-row");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("ideas.coachPrompt", lang));

  const strip = mkEl("div", `pozy-director-strip${isWarmupDefault ? " is-warmup" : ""}`);
  const { wrap, mascot } = createPozyMiniChip("pozy-squircle--director", "happy");
  const textEl = mkEl("p", "pozy-director-text");
  strip.append(wrap, textEl);

  const picked = sortAndSelectConditionChips(conditionIds, 4);
  const warmupNote = picked.includes("acrobatics") ? createWarmupNote(lang) : null;

  /** @type {import("../core/ideasTypes.js").IdeaConditionId | null} */
  let activeId = null;
  /** @type {number | null} */
  let winkTimerId = null;
  let disposed = false;
  /** @type {Map<import("../core/ideasTypes.js").IdeaConditionId, HTMLButtonElement>} */
  const buttons = new Map();

  const clearWink = () => {
    if (winkTimerId !== null) window.clearTimeout(winkTimerId);
    winkTimerId = null;
  };

  /** @param {import("../core/ideasTypes.js").IdeaConditionId | null} condId @param {boolean} [animate] */
  const renderStripText = (condId, animate = false) => {
    textEl.replaceChildren();
    textEl.textContent = "";
    const copy = getConditionCoachCopy(condId, lang);
    if (copy) {
      const isWarn = copy.warn;
      strip.classList.toggle("is-warmup", isWarn);
      strip.classList.toggle("is-explaining", !isWarn);
      const topic = mkEl(
        "span",
        `pozy-coach-topic${isWarn ? " pozy-coach-topic--warn" : ""}`,
        `${copy.topic} `
      );
      textEl.append(topic, mkEl("span", "", copy.text));
    } else {
      strip.classList.toggle("is-warmup", isWarmupDefault);
      strip.classList.remove("is-explaining");
      if (isWarmupDefault) {
        const tag = mkEl(
          "span",
          "pozy-director-warmup-tag",
          `${isEn ? IDEA_WARMUP_TAG_EN : IDEA_WARMUP_TAG_RU} `
        );
        textEl.append(tag, mkEl("span", "", defaultText));
      } else {
        textEl.textContent = defaultText;
      }
    }
    if (animate) {
      textEl.classList.remove("is-swapping");
      void textEl.offsetWidth;
      textEl.classList.add("is-swapping");
    }
  };

  renderStripText(null, false);

  for (const id of picked) {
    const meta = IDEA_CONDITIONS[id];
    if (!meta) continue;
    const chip = mkEl("button", `idea-cond-chip${meta.warn ? " idea-cond-chip--warn" : ""}`);
    chip.dataset.conditionId = id;
    chip.setAttribute("aria-pressed", "false");
    chip.append(createConditionIcon(meta.icon, 12), mkEl("span", "", isEn ? meta.en : meta.ru));
    chip.addEventListener("click", () => {
      if (disposed) return;
      activeId = activeId === id ? null : id;
      for (const [key, btn] of buttons) {
        const on = key === activeId;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", String(on));
      }
      clearWink();
      if (activeId) {
        AudioFX.playTick(1.12);
        Haptics.tick();
        mascot.update({ fixedExpression: "wink" });
        winkTimerId = window.setTimeout(() => {
          winkTimerId = null;
          if (!disposed) mascot.update({ fixedExpression: "happy" });
        }, WINK_DURATION_MS);
      } else {
        AudioFX.softDismiss();
        Haptics.tick();
        mascot.update({ fixedExpression: "happy" });
      }
      renderStripText(activeId, true);
    });
    buttons.set(id, chip);
    row.appendChild(chip);
  }

  return {
    row,
    strip,
    warmupNote,
    cleanup() {
      disposed = true;
      clearWink();
      mascot.destroy();
    }
  };
}
