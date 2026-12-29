/**
 * Одноразовые микро-подсказки первого касания Слоя 2 (`[WELCOME-V13-COMPACT]`):
 * `posePills`, `surpriseSwipe`, `galleryXray` и `cameraSoloTips` (0 тостов, 0 emerald, 0 backdrop-filter).
 */

import { WELCOME_COACH_HINT_COPY } from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { isCoachHintSeen, markCoachHintSeen } from "../services/welcomeStorageService.js";
import { createSquircleMascot } from "./squircleMascot.js";

/** @typedef {import("../core/welcomeLogic.js").CoachHintId} CoachHintId */
/** @typedef {{ el: HTMLButtonElement, dismiss: () => void, destroy: () => void }} OneShotCoachHintHandle */
/** @typedef {{ sync: (opts: { canXray: boolean, xrayActive: boolean, lang?: string }) => void, dismiss: () => void, destroy: () => void }} GalleryXrayCoachHintHandle */
/** @typedef {{ sync: (opts: { show: boolean, lang?: string } | boolean) => void, dismiss: () => void, destroy: () => void }} CameraSoloTipsCoachHintHandle */

/** @param {string | undefined} lang @returns {"ru" | "en"} */
const resolveHintLang = (lang) =>
  typeof lang === "string" && lang.toLowerCase() === "en" ? "en" : "ru";

/** @param {HTMLElement | null} node */
function detachNodeSafe(node) {
  if (!node) return;
  node.hidden = true;
  if (typeof node.remove === "function") {
    node.remove();
    return;
  }
  const parent = node.parentElement;
  if (parent && Array.isArray(parent.children)) {
    const idx = parent.children.indexOf(node);
    if (idx >= 0) parent.children.splice(idx, 1);
  }
}

/**
 * @param {CoachHintId} hintId
 * @param {string | undefined} lang
 * @param {string} extraClass
 * @param {() => void} onPress
 */
function buildHintButton(hintId, lang, extraClass, onPress) {
  let langKey = resolveHintLang(lang);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `wb-coach-hint ${extraClass}`;
  btn.dataset.coachHint = hintId;
  btn.setAttribute("data-coach-hint", hintId);

  const mascotWrap = document.createElement("span");
  mascotWrap.className = "wb-coach-hint-mascot";
  mascotWrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "chip",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  mascotWrap.appendChild(mascot.el);

  const textEl = document.createElement("span");
  textEl.className = "wb-coach-hint-text";
  btn.append(mascotWrap, textEl);

  /** @param {string | undefined} nextLang */
  const setLang = (nextLang) => {
    langKey = resolveHintLang(nextLang);
    btn.setAttribute(
      "aria-label",
      langKey === "en" ? "Dismiss Pozy hint" : "Скрыть подсказку Пози"
    );
    textEl.textContent = WELCOME_COACH_HINT_COPY[hintId][langKey];
  };
  setLang(lang);

  /** @param {Event} e */
  const handleClick = (e) => {
    e?.stopPropagation?.();
    AudioFX.softDismiss();
    Haptics.tick();
    onPress();
  };
  btn.addEventListener("click", handleClick);

  return {
    el: btn,
    setLang,
    destroy() {
      btn.removeEventListener("click", handleClick);
      mascot.destroy();
      detachNodeSafe(btn);
    }
  };
}

/**
 * @param {CoachHintId} hintId
 * @param {HTMLElement | null | undefined} container
 * @param {string | undefined} lang
 * @param {string} extraClass
 * @returns {OneShotCoachHintHandle | null}
 */
function mountOneShotHint(hintId, container, lang, extraClass) {
  if (!container || isCoachHintSeen(hintId)) return null;
  let disposed = false;
  const destroy = () => {
    if (disposed) return;
    disposed = true;
    built.destroy();
  };
  const dismiss = () => {
    markCoachHintSeen(hintId);
    destroy();
  };
  const built = buildHintButton(hintId, lang, extraClass, dismiss);
  container.appendChild(built.el);
  return { el: built.el, dismiss, destroy };
}

/** @param {HTMLElement | null | undefined} container @param {string} [lang] @returns {OneShotCoachHintHandle | null} */
export function mountPosePillsCoachHint(container, lang = "RU") {
  return mountOneShotHint("posePills", container, lang, "wb-coach-hint--pose-pills");
}

/** @param {HTMLElement | null | undefined} container @param {string} [lang] @returns {OneShotCoachHintHandle | null} */
export function mountSurpriseSwipeCoachHint(container, lang = "RU") {
  return mountOneShotHint("surpriseSwipe", container, lang, "wb-coach-hint--swipe");
}

/** @param {HTMLElement | null | undefined} slotEl @param {string} [lang] @returns {GalleryXrayCoachHintHandle} */
export function createGalleryXrayCoachHint(slotEl, lang = "RU") {
  /** @type {ReturnType<typeof buildHintButton> | null} */
  let mounted = null;
  let dismissedInSession = false;
  const hideSlot = () => {
    if (!slotEl) return;
    slotEl.hidden = true;
    slotEl.setAttribute("aria-hidden", "true");
  };
  const destroy = () => {
    mounted?.destroy();
    mounted = null;
    if (slotEl) slotEl.replaceChildren();
    hideSlot();
  };
  const dismiss = () => {
    dismissedInSession = true;
    markCoachHintSeen("galleryXray");
    destroy();
  };
  hideSlot();

  return {
    sync({ canXray, xrayActive, lang: nextLang }) {
      if (!slotEl) return;
      const resolvedLang = nextLang || lang;
      if (!canXray || xrayActive || dismissedInSession || isCoachHintSeen("galleryXray")) {
        destroy();
        return;
      }
      if (!mounted) {
        mounted = buildHintButton(
          "galleryXray",
          resolvedLang,
          "wb-coach-hint--gallery-xray",
          dismiss
        );
        slotEl.replaceChildren(mounted.el);
      } else {
        mounted.setLang(resolvedLang);
      }
      slotEl.hidden = false;
      slotEl.setAttribute("aria-hidden", "false");
    },
    dismiss,
    destroy
  };
}

/** @param {HTMLElement | null | undefined} slotEl @param {string} [lang] @returns {CameraSoloTipsCoachHintHandle} */
export function createCameraSoloTipsCoachHint(slotEl, lang = "RU") {
  /** @type {ReturnType<typeof buildHintButton> | null} */
  let mounted = null;
  let dismissedInSession = false;
  const hideSlot = () => {
    if (!slotEl) return;
    slotEl.hidden = true;
    slotEl.setAttribute("aria-hidden", "true");
  };
  const destroy = () => {
    mounted?.destroy();
    mounted = null;
    if (slotEl) slotEl.replaceChildren();
    hideSlot();
  };
  const dismiss = () => {
    dismissedInSession = true;
    markCoachHintSeen("cameraSoloTips");
    destroy();
  };
  hideSlot();

  return {
    sync(opts) {
      if (!slotEl) return;
      const show = typeof opts === "boolean" ? opts : Boolean(opts?.show);
      const nextLang = typeof opts === "object" && opts?.lang ? opts.lang : lang;
      if (!show || dismissedInSession || isCoachHintSeen("cameraSoloTips")) {
        destroy();
        return;
      }
      if (!mounted) {
        mounted = buildHintButton(
          "cameraSoloTips",
          nextLang,
          "wb-coach-hint--camera-solo",
          dismiss
        );
        slotEl.replaceChildren(mounted.el);
      } else {
        mounted.setLang(nextLang);
      }
      slotEl.hidden = false;
      slotEl.setAttribute("aria-hidden", "false");
    },
    dismiss,
    destroy
  };
}
