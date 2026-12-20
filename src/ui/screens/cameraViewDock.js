import {
  isFaceTrackingMode,
  isSilhouetteTrackingMode,
  resolveEffectiveCameraOverlayStyle
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";
import { createCameraAdjustDock } from "./cameraAdjustDock.js";

/** @type {readonly { key: import("../../core/types.js").OverlayStyle, label: string }[]} */
const STYLE_OPTIONS = [
  { key: "skeleton", label: "Скелет" },
  { key: "ghost", label: "Призрак" },
  { key: "photo", label: "Фото" },
  { key: "outline", label: "Контур" }
];

/**
 * Панель дока Камеры «Вид» с вкладками «Стиль» и «Подгонка».
 * @param {{
 *   onOpenView: () => void,
 *   onClose: () => void,
 *   onClearPose: () => void,
 *   onAdjustTabChange?: (isAdjust: boolean) => void,
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void
 * }} callbacks
 */
export function createCameraViewDock(callbacks) {
  let lastOpacityStep = Math.round(getState().settings.overlayOpacity / 5);
  /** @type {"style" | "adjust"} */
  let activeTab = "style";
  let isPaneActive = false;

  const triggerBtn = document.createElement("button");
  triggerBtn.type = "button";
  triggerBtn.id = "btn-morph-view";
  triggerBtn.className = "morph-trigger-btn";
  triggerBtn.setAttribute("aria-label", "Вид позы");
  triggerBtn.setAttribute("aria-expanded", "false");

  const icWrap = document.createElement("span");
  icWrap.className = "morph-trigger-ic";
  icWrap.appendChild(createUiIcon("layers", 16, 1.8));
  const lbl = document.createElement("span");
  lbl.className = "morph-trigger-lbl";
  lbl.textContent = "Вид";
  triggerBtn.append(icWrap, lbl);

  const pane = document.createElement("div");
  pane.id = "morph-pane-view";
  pane.className = "morph-pane";

  const head = document.createElement("div");
  head.className = "morph-head";

  const tabTrack = document.createElement("div");
  tabTrack.className = "seg-track seg-track--2";
  tabTrack.setAttribute("role", "tablist");
  tabTrack.setAttribute("aria-label", "Вкладки вида");
  tabTrack.style.setProperty("--seg-count", "2");
  tabTrack.style.setProperty("--seg-index", "0");
  const tabThumb = document.createElement("span");
  tabThumb.className = "seg-sliding-thumb";
  tabThumb.setAttribute("aria-hidden", "true");

  const styleTabBtn = document.createElement("button");
  styleTabBtn.type = "button";
  styleTabBtn.id = "btn-view-tab-style";
  styleTabBtn.className = "seg-item seg-item--sub is-active";
  styleTabBtn.setAttribute("role", "tab");
  styleTabBtn.setAttribute("aria-selected", "true");
  styleTabBtn.textContent = "Стиль";

  const adjustTabBtn = document.createElement("button");
  adjustTabBtn.type = "button";
  adjustTabBtn.id = "btn-view-tab-adjust";
  adjustTabBtn.className = "seg-item seg-item--sub";
  adjustTabBtn.setAttribute("role", "tab");
  adjustTabBtn.setAttribute("aria-selected", "false");
  adjustTabBtn.textContent = "Подгонка";

  tabTrack.append(tabThumb, styleTabBtn, adjustTabBtn);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-view-close";
  closeBtn.className = "morph-close";
  closeBtn.setAttribute("aria-label", "Свернуть");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  head.append(tabTrack, closeBtn);

  const subpane = document.createElement("div");
  subpane.id = "ov-subpane-style";
  subpane.className = "ov-subpane is-active";

  const adjustDock = createCameraAdjustDock({
    onApplyScale: callbacks.onApplyScale,
    onResetTransform: callbacks.onResetTransform
  });

  const segTrack = document.createElement("div");
  segTrack.className = "seg-track seg-track--4";
  segTrack.setAttribute("role", "radiogroup");
  segTrack.setAttribute("aria-label", "Стиль контура позы");
  segTrack.style.setProperty("--seg-count", "4");
  segTrack.style.setProperty("--seg-index", "0");

  const segThumb = document.createElement("span");
  segThumb.className = "seg-sliding-thumb";
  segThumb.setAttribute("aria-hidden", "true");
  segTrack.appendChild(segThumb);

  /** @type {Map<import("../../core/types.js").OverlayStyle, HTMLButtonElement>} */
  const styleButtons = new Map();
  for (const opt of STYLE_OPTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-item";
    btn.setAttribute("data-overlay-style", opt.key);
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.textContent = opt.label;
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      AudioFX.playTick();
      Haptics.tick();
      updateSettings({ overlayStyle: opt.key });
    });
    styleButtons.set(opt.key, btn);
    segTrack.appendChild(btn);
  }

  const ctlRow = document.createElement("div");
  ctlRow.className = "ctl-row";
  const sliderHead = document.createElement("div");
  sliderHead.className = "dock-slider-head";
  const sliderLabel = document.createElement("span");
  sliderLabel.className = "dock-slider-label";
  sliderLabel.appendChild(createUiIcon("opacity", 14, 1.9));
  const sliderText = document.createElement("span");
  sliderText.textContent = "Прозрачность";
  sliderLabel.appendChild(sliderText);

  const opacityVal = document.createElement("span");
  opacityVal.id = "dock-opacity-value";
  opacityVal.className = "ctl-val tabnum";
  sliderHead.append(sliderLabel, opacityVal);

  const rangeWrap = document.createElement("div");
  rangeWrap.className = "set-range-wrap";
  const rangeTrack = document.createElement("div");
  rangeTrack.className = "set-range-track";
  const rangeFill = document.createElement("div");
  rangeFill.className = "set-range-fill";
  rangeTrack.appendChild(rangeFill);

  const opacitySlider = document.createElement("input");
  opacitySlider.id = "dock-opacity-slider";
  opacitySlider.className = "set-range-input";
  opacitySlider.type = "range";
  opacitySlider.min = "0";
  opacitySlider.max = "100";
  opacitySlider.step = "1";
  opacitySlider.setAttribute("aria-label", "Прозрачность контура позы");
  rangeWrap.append(rangeTrack, opacitySlider);
  ctlRow.append(sliderHead, rangeWrap);

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.id = "btn-clear-pose";
  clearBtn.className = "ov-clear-pose-btn";
  clearBtn.textContent = "Убрать позу";

  subpane.append(segTrack, ctlRow, clearBtn);
  pane.append(head, subpane, adjustDock.el);

  /** @param {"style" | "adjust"} nextTab */
  function setActiveTab(nextTab) {
    activeTab = nextTab;
    const isAdjust = activeTab === "adjust";
    tabTrack.style.setProperty("--seg-index", isAdjust ? "1" : "0");
    styleTabBtn.classList.toggle("is-active", !isAdjust);
    styleTabBtn.setAttribute("aria-selected", String(!isAdjust));
    adjustTabBtn.classList.toggle("is-active", isAdjust);
    adjustTabBtn.setAttribute("aria-selected", String(isAdjust));
    subpane.classList.toggle("is-active", !isAdjust);
    adjustDock.el.classList.toggle("is-active", isAdjust);
    callbacks.onAdjustTabChange?.(isPaneActive && isAdjust);
  }

  styleTabBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    setActiveTab("style");
  });
  adjustTabBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    setActiveTab("adjust");
  });

  triggerBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    callbacks.onOpenView();
  });
  closeBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    callbacks.onClose();
  });
  opacitySlider.addEventListener("input", () => {
    const nextVal = Number(opacitySlider.value);
    const nextStep = Math.round(nextVal / 5);
    if (nextStep !== lastOpacityStep) {
      const dir = nextStep > lastOpacityStep ? 1 : -1;
      lastOpacityStep = nextStep;
      AudioFX.playDetent(nextVal / 100, dir);
      Haptics.tick();
    }
    updateSettings({ overlayOpacity: nextVal });
  });
  clearBtn.addEventListener("click", () => {
    AudioFX.toggleSwitch(false);
    Haptics.tick();
    callbacks.onClearPose();
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    if (!state.activeReference && activeTab !== "style") {
      setActiveTab("style");
    }
    const { overlayStyle, overlayOpacity } = state.settings;
    const isSilhouette = isSilhouetteTrackingMode(state.activeReference);
    const isFace = isFaceTrackingMode(state.activeReference);
    const effectiveStyle = resolveEffectiveCameraOverlayStyle(state.activeReference, overlayStyle);
    const styleIdx = Math.max(
      0,
      STYLE_OPTIONS.findIndex((s) => s.key === effectiveStyle)
    );
    segTrack.style.setProperty("--seg-index", String(styleIdx));
    for (const [key, btn] of styleButtons) {
      const isDisabled = isSilhouette
        ? key === "skeleton" || key === "outline"
        : isFace
          ? key === "skeleton" || key === "ghost"
          : false;
      btn.disabled = isDisabled;
      btn.setAttribute("aria-disabled", String(isDisabled));
      const active = !isDisabled && key === effectiveStyle;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }
    opacitySlider.value = String(overlayOpacity);
    opacityVal.textContent = `${overlayOpacity}%`;
    rangeFill.style.width = `${overlayOpacity}%`;
    lastOpacityStep = Math.round(overlayOpacity / 5);
    adjustDock.render(state);
  }

  /** @param {boolean} active */
  function setActive(active) {
    isPaneActive = Boolean(active);
    pane.classList.toggle("is-active", isPaneActive);
    triggerBtn.setAttribute("aria-expanded", String(isPaneActive));
    callbacks.onAdjustTabChange?.(isPaneActive && activeTab === "adjust");
  }

  function resetTab() {
    if (activeTab !== "style") setActiveTab("style");
  }

  return {
    triggerBtn,
    pane,
    render,
    setActive,
    resetTab,
    isAdjustActive: () => isPaneActive && activeTab === "adjust"
  };
}
