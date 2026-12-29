import { shouldMirrorReferencePreview } from "../../core/cameraMirrorLogic.js";
import { t } from "../../core/i18n.js";
import { getLocalizedPoseName } from "../../core/i18nCatalogEn.js";
import { resolveEffectiveMirrorRef } from "../../core/overlayTransformLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Контроллер выпадающего меню `•••` (`#cam-more-menu`) и бейджа активных флагов (`#cam-active-flags`).
 * Закрывается по клику вне меню и по `Escape`, очищает слушатели в `destroy()`.
 * @param {{
 *   moreWrap: HTMLElement,
 *   btnMore: HTMLButtonElement,
 *   moreDot: HTMLElement,
 *   moreMenu: HTMLElement,
 *   activeFlagsEl: HTMLButtonElement,
 *   onBeforeOpen?: () => void
 * }} deps
 */
export function createCameraMoreMenuController(deps) {
  const { moreWrap, btnMore, moreDot, moreMenu, activeFlagsEl, onBeforeOpen } = deps;
  let open = false;

  function setOpen(next) {
    const resolved = Boolean(next);
    if (open === resolved) return;
    if (resolved) onBeforeOpen?.();
    open = resolved;
    moreMenu.hidden = !open;
    btnMore.setAttribute("aria-expanded", String(open));
    btnMore.classList.toggle("is-open", open);
    if (typeof document !== "undefined") {
      if (open) document.addEventListener?.("pointerdown", onDocPointerDown);
      else document.removeEventListener?.("pointerdown", onDocPointerDown);
    }
    if (typeof window !== "undefined") {
      if (open) window.addEventListener?.("keydown", onWinKeyDown);
      else window.removeEventListener?.("keydown", onWinKeyDown);
    }
  }

  /** @param {Event} e */
  function onDocPointerDown(e) {
    if (!open) return;
    const target = /** @type {Node | null} */ (e.target);
    if (target && (moreWrap.contains?.(target) || activeFlagsEl.contains?.(target))) return;
    setOpen(false);
  }

  /** @param {KeyboardEvent} e */
  function onWinKeyDown(e) {
    if (!open || e.key !== "Escape") return;
    e.preventDefault?.();
    setOpen(false);
    btnMore.focus?.();
  }

  btnMore.addEventListener("click", (e) => {
    e.stopPropagation?.();
    AudioFX.playTick();
    Haptics.tick();
    setOpen(!open);
  });

  activeFlagsEl.addEventListener("click", (e) => {
    e.stopPropagation?.();
    AudioFX.playTick();
    Haptics.tick();
    setOpen(!open);
  });

  /**
   * @param {{ timerSec: number, flashMode: import("../../core/types.js").FlashMode, lang?: unknown }} flags
   */
  function syncActiveFlags({ timerSec, flashMode, lang = getState().settings.lang }) {
    /** @type {string[]} */
    const parts = [];
    if (timerSec > 0) parts.push(t("common.secShort", lang, { n: timerSec }));
    if (flashMode === "auto") parts.push(t("cam.flashAutoShort", lang));
    else if (flashMode === "on") parts.push("⚡");
    const hasAny = parts.length > 0;
    moreDot.classList.toggle("is-show", hasAny);
    activeFlagsEl.hidden = !hasAny;
    activeFlagsEl.classList.toggle("is-show", hasAny);
    activeFlagsEl.textContent = parts.join(" ");
  }

  return {
    isOpen: () => open,
    close: () => setOpen(false),
    syncActiveFlags,
    destroy() {
      setOpen(false);
    }
  };
}

/**
 * Независимая карточка «Образец в углу» (`#cam-pip-card`, Wave 2).
 * Работает параллельно с любым стилем наложения, поддерживает тап-зум (`aria-expanded`),
 * обсидиановую заглушку при `onerror` и автосброс при смене позы, ошибке камеры или `cleanup()`.
 * @param {HTMLElement} viewportBox
 */
export function createCameraRefPipCard(viewportBox) {
  let expanded = false;
  let lastRefId = "";
  let lastSrc = "";
  let loadSeq = 0;
  let activeLoadSeq = 0;

  const card = document.createElement("button");
  card.type = "button";
  card.id = "cam-pip-card";
  card.className = "cam-pip-card clear-glass cam-dimmable";
  card.hidden = true;
  card.setAttribute("aria-expanded", "false");
  markI18n(card, "cam.refPipAria", "aria");

  const img = document.createElement("img");
  img.className = "cam-pip-img";
  img.alt = t("cam.refPipTitle", getState().settings.lang);
  img.decoding = "async";

  const fallback = document.createElement("span");
  fallback.className = "cam-pip-fallback";
  fallback.hidden = true;
  fallback.setAttribute("aria-hidden", "true");
  fallback.appendChild(createUiIcon("skeletonNodes", 26, 1.8));

  const tag = document.createElement("span");
  tag.className = "cam-pip-tag";
  tag.textContent = t("cam.refPip", getState().settings.lang);

  card.append(img, fallback, tag);
  viewportBox.appendChild(card);

  function setExpanded(next) {
    expanded = Boolean(next);
    card.classList.toggle("is-expanded", expanded);
    card.setAttribute("aria-expanded", String(expanded));
  }

  function showFallback() {
    img.hidden = true;
    fallback.hidden = false;
  }

  img.addEventListener("error", () => {
    if (activeLoadSeq !== loadSeq || !lastSrc) return;
    showFallback();
  });
  img.addEventListener("load", () => {
    if (activeLoadSeq !== loadSeq || !lastSrc) return;
    img.hidden = false;
    fallback.hidden = true;
  });

  card.addEventListener("click", (e) => {
    e.stopPropagation?.();
    AudioFX.playTick();
    Haptics.tick();
    setExpanded(!expanded);
  });

  /**
   * @param {{
   *   ref: import("../../core/types.js").PoseReference | null,
   *   showRefPip: boolean,
   *   hasCameraError: boolean,
   *   mirrorRef?: boolean,
   *   effectiveCameraMirror?: boolean,
   *   flipX?: boolean,
   *   lang?: unknown
   * }} p
   */
  function sync(p) {
    const lang = p.lang ?? getState().settings.lang;
    img.alt = t("cam.refPipTitle", lang);
    const refId = p.ref?.id || "";
    if (refId !== lastRefId) {
      lastRefId = refId;
      setExpanded(false);
    }
    const visible = Boolean(p.showRefPip && p.ref && !p.hasCameraError);
    card.hidden = !visible;
    card.classList.toggle("is-show", visible);
    if (!visible || !p.ref) {
      loadSeq += 1;
      activeLoadSeq = 0;
      lastSrc = "";
      img.removeAttribute?.("src");
      setExpanded(false);
      return;
    }
    const effectiveMirrorRef = resolveEffectiveMirrorRef(Boolean(p.mirrorRef), Boolean(p.flipX));
    const mirrored = shouldMirrorReferencePreview(
      effectiveMirrorRef,
      Boolean(p.effectiveCameraMirror)
    );
    img.classList.toggle("is-mirrored", mirrored);
    img.style.transform = mirrored ? "scaleX(-1)" : "";

    const src = resolvePosePhotoSrc(p.ref);
    if (!src) {
      loadSeq += 1;
      activeLoadSeq = 0;
      lastSrc = "";
      img.removeAttribute?.("src");
      showFallback();
    } else if (src !== lastSrc) {
      loadSeq += 1;
      activeLoadSeq = loadSeq;
      lastSrc = src;
      img.hidden = false;
      fallback.hidden = true;
      img.src = src;
    }
    tag.textContent = getLocalizedPoseName(p.ref, lang) || t("cam.refPip", lang);
  }

  return {
    el: card,
    sync,
    cleanup() {
      loadSeq += 1;
      activeLoadSeq = 0;
      setExpanded(false);
      lastRefId = "";
      lastSrc = "";
      img.removeAttribute?.("src");
      img.classList.remove("is-mirrored");
      img.style.transform = "";
      card.hidden = true;
      card.classList.remove("is-show");
    }
  };
}
