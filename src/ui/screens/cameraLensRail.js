import { computeAvailableLensSteps, resolveActiveLensStepId } from "../../core/cameraLensLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";

/**
 * Вертикальная капсула объективов `[5.1]` (`0.5x / 1x / 2x`) на левом краю видоискателя.
 * Автоскрывается при `< 2` шагах, передней камере, ошибке камеры, открытом доке и Focus Mode.
 * Сохраняет DOM-кнопки и фокус клавиатуры при обновлении активного масштаба (без изумруда и без тостов).
 * @param {HTMLElement} viewportBox
 */
export function createCameraLensRail(viewportBox) {
  const el = document.createElement("div");
  el.id = "cam-lens-rail";
  el.className = "cam-lens-rail clear-glass cam-dimmable";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", t("cam.lensGroupAria", "RU"));
  el.hidden = true;
  el.setAttribute("aria-hidden", "true");
  viewportBox.appendChild(el);

  /** @type {import("../../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null} */
  let zoomState = null;
  /** @type {import("../../core/cameraAdapterTypes.js").CameraLensStep[]} */
  let currentSteps = [];
  let stepsSignature = "";
  let activeStepId = "";
  let busy = false;
  /** @type {((ratio: number) => void) | null} */
  let onSelectHandler = null;
  let ctx = {
    hasCameraError: false,
    isDockOpen: false,
    isFocusMode: false,
    lang: /** @type {import("../../core/types.js").UiLang} */ ("RU")
  };

  /** @returns {HTMLButtonElement[]} */
  const getButtons = () =>
    /** @type {HTMLButtonElement[]} */ (
      Array.from(el.children).filter((n) => n.tagName === "BUTTON")
    );

  /** @param {MouseEvent} e */
  function handleBtnClick(e) {
    if (busy || el.hidden || !onSelectHandler) return;
    const btn = /** @type {HTMLButtonElement | null} */ (e.currentTarget || e.target);
    if (!btn || btn.disabled) return;
    const ratio = Number(btn.getAttribute("data-lens-ratio"));
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    AudioFX.playTick?.();
    Haptics.tick?.();
    onSelectHandler(ratio);
  }

  /** @param {KeyboardEvent} e */
  function handleBtnKeyDown(e) {
    if (el.hidden) return;
    const btns = getButtons();
    if (btns.length < 2) return;
    const idx = btns.indexOf(/** @type {HTMLButtonElement} */ (e.currentTarget || e.target));
    if (idx < 0) return;
    let nextIdx = -1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") nextIdx = (idx + 1) % btns.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft")
      nextIdx = (idx - 1 + btns.length) % btns.length;
    if (nextIdx >= 0) {
      e.preventDefault();
      btns[nextIdx].focus?.();
    }
  }

  function syncDom() {
    const computed = computeAvailableLensSteps(zoomState);
    const show = Boolean(
      computed.visible && !ctx.hasCameraError && !ctx.isDockOpen && !ctx.isFocusMode
    );
    el.setAttribute("aria-label", t("cam.lensGroupAria", ctx.lang));
    el.classList.toggle("is-busy", busy);

    if (!computed.visible) {
      currentSteps = [];
      stepsSignature = "";
      activeStepId = "";
      el.replaceChildren();
    } else {
      const sig = computed.steps.map((s) => `${s.id}:${s.ratio.toFixed(3)}`).join("|");
      if (sig !== stepsSignature) {
        stepsSignature = sig;
        currentSteps = computed.steps;
        const nodes = currentSteps.map((step) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cam-lens-btn";
          btn.textContent = step.label;
          btn.setAttribute("data-lens-id", step.id);
          btn.setAttribute("data-lens-ratio", String(step.ratio));
          btn.setAttribute("aria-pressed", "false");
          btn.addEventListener("click", handleBtnClick);
          btn.addEventListener("keydown", handleBtnKeyDown);
          return btn;
        });
        el.replaceChildren(...nodes);
      }
      activeStepId = resolveActiveLensStepId(zoomState?.zoomRatio ?? 1, currentSteps);
      for (const btn of getButtons()) {
        const id = btn.getAttribute("data-lens-id") || "";
        const active = id === activeStepId;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
        btn.setAttribute("aria-label", t("cam.lensStepAria", ctx.lang, { label: id }));
        btn.disabled = busy;
      }
    }

    el.hidden = !show;
    el.setAttribute("aria-hidden", String(!show));
    el.classList.toggle("is-visible", show);
  }

  return {
    el,
    /** @param {import("../../core/cameraAdapterTypes.js").CameraZoomStateSnapshot | null} next */
    setState(next) {
      zoomState = next ? { ...next } : null;
      syncDom();
    },
    /** @param {boolean} nextBusy */
    setBusy(nextBusy) {
      const resolved = Boolean(nextBusy);
      if (busy === resolved) return;
      busy = resolved;
      syncDom();
    },
    /** @param {Partial<typeof ctx>} patch */
    setVisibilityContext(patch) {
      ctx = { ...ctx, ...patch };
      syncDom();
    },
    /** @param {((ratio: number) => void) | null} handler */
    setSelectHandler(handler) {
      onSelectHandler = typeof handler === "function" ? handler : null;
    },
    cleanup() {
      onSelectHandler = null;
      busy = false;
      ctx = { hasCameraError: false, isDockOpen: false, isFocusMode: false, lang: ctx.lang };
      zoomState = null;
      currentSteps = [];
      stepsSignature = "";
      activeStepId = "";
      el.replaceChildren();
      el.hidden = true;
      el.setAttribute("aria-hidden", "true");
      el.classList.remove("is-visible", "is-busy");
    }
  };
}
