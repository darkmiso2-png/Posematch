import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";
import { createCameraViewDock } from "./cameraViewDock.js";

/** @type {readonly { key: import("../../core/types.js").CaptureMode, label: string, icon: import("../uiIcons.js").UiIconName }[]} */
const MODE_OPTIONS = [
  { key: "manual", label: "Ручной", icon: "manual" },
  { key: "auto", label: "Авто", icon: "sparkle" },
  { key: "burst", label: "3 кадра", icon: "burst" }
];

const THRESH_TICKS = [70, 75, 80, 85, 90, 95];

/**
 * @param {import("../../core/types.js").CaptureMode} mode
 * @param {number} autoThreshold
 * @returns {string}
 */
function getModeDescription(mode, autoThreshold) {
  if (mode === "manual") return "Снимаешь сам по нажатию на затвор";
  if (mode === "burst") return "3 быстрых кадра одной позы — выберешь лучший";
  return `Снимет сам через 0,8 с при ${autoThreshold}%`;
}

/**
 * Морфинг-док Камеры («Вид» + «Режим съёмки», Clear Glass пилюля -> Lens Coating панель).
 * Переключение режимов, стилей, прозрачности и порога не показывает системных тостов.
 * @param {{
 *   onOpenChange?: (open: boolean) => void,
 *   onClearPose?: () => void,
 *   onAdjustTabChange?: (isAdjust: boolean) => void,
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void
 * }} [options]
 */
export function createCameraDock(options = {}) {
  /** @type {null | "view" | "mode"} */
  let activePane = null;
  let hasActivePose = Boolean(getState().activeReference);
  let lastThresholdStep = Math.round(getState().settings.autoThreshold / 5);

  const wrap = document.createElement("div");
  wrap.className = "morph-dock-wrap cam-dimmable";

  const dock = document.createElement("div");
  dock.id = "morph-dock";
  dock.className = "morph-dock";

  const triggersShell = document.createElement("div");
  triggersShell.className = "morph-triggers-shell";
  const triggersInner = document.createElement("div");
  triggersInner.className = "morph-triggers-inner";
  const triggersRow = document.createElement("div");
  triggersRow.className = "morph-triggers";

  const viewDock = createCameraViewDock({
    onOpenView: () => setActivePane(activePane === "view" ? null : "view"),
    onClose: () => setActivePane(null),
    onClearPose: () => {
      setActivePane(null);
      options.onClearPose?.();
    },
    onAdjustTabChange: options.onAdjustTabChange,
    onApplyScale: options.onApplyScale,
    onResetTransform: options.onResetTransform
  });

  const triggerBtn = document.createElement("button");
  triggerBtn.type = "button";
  triggerBtn.id = "btn-morph-mode";
  triggerBtn.className = "morph-trigger-btn";
  triggerBtn.setAttribute("aria-label", "Режим съёмки");
  triggerBtn.setAttribute("aria-expanded", "false");

  const triggerIconWrap = document.createElement("span");
  triggerIconWrap.className = "morph-trigger-ic";
  const triggerLabel = document.createElement("span");
  triggerLabel.className = "morph-trigger-lbl";
  triggerBtn.append(triggerIconWrap, triggerLabel);

  triggersRow.append(viewDock.triggerBtn, triggerBtn);
  triggersInner.appendChild(triggersRow);
  triggersShell.appendChild(triggersInner);

  const bodyShell = document.createElement("div");
  bodyShell.className = "morph-body-shell";
  const bodyInner = document.createElement("div");
  bodyInner.className = "morph-body-inner";

  const pane = document.createElement("div");
  pane.id = "morph-pane-mode";
  pane.className = "morph-pane";

  const head = document.createElement("div");
  head.className = "morph-head";
  const title = document.createElement("span");
  title.className = "morph-title";
  title.textContent = "Режим съёмки";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.id = "btn-morph-close";
  closeBtn.className = "morph-close";
  closeBtn.setAttribute("aria-label", "Свернуть");
  closeBtn.appendChild(createUiIcon("x", 15, 2));
  head.append(title, closeBtn);

  const segTrack = document.createElement("div");
  segTrack.className = "seg-track seg-track--3";
  segTrack.setAttribute("role", "radiogroup");
  segTrack.setAttribute("aria-label", "Режим съёмки");
  segTrack.style.setProperty("--seg-count", "3");
  segTrack.style.setProperty("--seg-index", "1");

  const segThumb = document.createElement("span");
  segThumb.className = "seg-sliding-thumb";
  segThumb.setAttribute("aria-hidden", "true");
  segTrack.appendChild(segThumb);

  /** @type {Map<import("../../core/types.js").CaptureMode, HTMLButtonElement>} */
  const modeButtons = new Map();

  for (const opt of MODE_OPTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-item";
    btn.setAttribute("data-mode", opt.key);
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.textContent = opt.label;
    btn.addEventListener("click", () => {
      AudioFX.playTick();
      Haptics.tick();
      updateSettings({ captureMode: opt.key });
    });
    modeButtons.set(opt.key, btn);
    segTrack.appendChild(btn);
  }

  const modeDesc = document.createElement("p");
  modeDesc.className = "mode-desc tabnum";
  modeDesc.setAttribute("aria-live", "polite");
  const modeDescText = document.createElement("span");
  modeDescText.className = "mode-desc-text";
  modeDesc.appendChild(modeDescText);

  const threshShell = document.createElement("div");
  threshShell.className = "thresh-shell";
  const threshInner = document.createElement("div");
  threshInner.className = "thresh-inner";
  const threshRow = document.createElement("div");
  threshRow.className = "thresh-row";

  const threshHead = document.createElement("div");
  threshHead.className = "dock-slider-head";
  const threshLabel = document.createElement("span");
  threshLabel.className = "thresh-label";
  threshLabel.textContent = "Порог автозатвора";
  const threshVal = document.createElement("span");
  threshVal.id = "dock-threshold-value";
  threshVal.className = "ctl-val tabnum";
  threshHead.append(threshLabel, threshVal);

  const sliderWrap = document.createElement("div");
  sliderWrap.className = "thresh-slider-wrap";

  const rangeWrap = document.createElement("div");
  rangeWrap.className = "set-range-wrap";
  const rangeTrack = document.createElement("div");
  rangeTrack.className = "set-range-track";
  const rangeFill = document.createElement("div");
  rangeFill.className = "set-range-fill";
  rangeTrack.appendChild(rangeFill);

  const slider = document.createElement("input");
  slider.id = "dock-threshold-slider";
  slider.className = "set-range-input";
  slider.type = "range";
  slider.min = "70";
  slider.max = "95";
  slider.step = "5";
  slider.setAttribute("aria-label", "Порог автозатвора");
  rangeWrap.append(rangeTrack, slider);

  const ticksRow = document.createElement("div");
  ticksRow.className = "thresh-ticks";
  ticksRow.setAttribute("aria-hidden", "true");
  /** @type {Map<number, HTMLElement>} */
  const tickEls = new Map();
  for (const v of THRESH_TICKS) {
    const tick = document.createElement("span");
    tickEls.set(v, tick);
    ticksRow.appendChild(tick);
  }

  sliderWrap.append(rangeWrap, ticksRow);
  threshRow.append(threshHead, sliderWrap);
  threshInner.appendChild(threshRow);
  threshShell.appendChild(threshInner);

  pane.append(head, segTrack, modeDesc, threshShell);
  bodyInner.append(viewDock.pane, pane);
  bodyShell.appendChild(bodyInner);
  dock.append(triggersShell, bodyShell);
  wrap.appendChild(dock);

  /** @param {null | "view" | "mode"} next */
  function setActivePane(next) {
    const resolved = next === "view" && !hasActivePose ? null : next;
    if (activePane === resolved) return;
    const wasOpen = activePane !== null;
    activePane = resolved;
    const isOpen = activePane !== null;
    wrap.classList.toggle("is-dock-open", isOpen);
    dock.classList.toggle("is-expanded", isOpen);
    pane.classList.toggle("is-active", activePane === "mode");
    triggerBtn.setAttribute("aria-expanded", String(activePane === "mode"));
    viewDock.setActive(activePane === "view");
    if (wasOpen !== isOpen) options.onOpenChange?.(isOpen);
  }

  triggerBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    setActivePane(activePane === "mode" ? null : "mode");
  });

  closeBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    setActivePane(null);
  });

  slider.addEventListener("input", () => {
    const nextVal = Number(slider.value);
    const nextStep = Math.round(nextVal / 5);
    if (nextStep !== lastThresholdStep) {
      const dir = nextStep > lastThresholdStep ? 1 : -1;
      lastThresholdStep = nextStep;
      AudioFX.playDetent((nextVal - 70) / 25, dir);
      Haptics.tick();
    }
    updateSettings({ autoThreshold: nextVal });
  });

  /** @type {import("../uiIcons.js").UiIconName | null} */
  let lastTriggerIcon = null;

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const { captureMode, autoThreshold } = state.settings;
    const modeIdx = Math.max(
      0,
      MODE_OPTIONS.findIndex((m) => m.key === captureMode)
    );
    const activeOpt = MODE_OPTIONS[modeIdx] || MODE_OPTIONS[1];

    if (lastTriggerIcon !== activeOpt.icon) {
      lastTriggerIcon = activeOpt.icon;
      triggerIconWrap.replaceChildren(createUiIcon(activeOpt.icon, 16, 1.8));
    }
    triggerLabel.textContent = activeOpt.label;

    segTrack.style.setProperty("--seg-index", String(modeIdx));
    for (const [key, btn] of modeButtons) {
      const active = key === captureMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }

    modeDescText.textContent = getModeDescription(captureMode, autoThreshold);
    threshShell.classList.toggle("is-hidden", captureMode === "manual");
    slider.value = String(autoThreshold);
    threshVal.textContent = `${autoThreshold}%`;
    const pct = Math.max(0, Math.min(100, ((autoThreshold - 70) / 25) * 100));
    rangeFill.style.width = `${pct}%`;
    lastThresholdStep = Math.round(autoThreshold / 5);

    hasActivePose = Boolean(state.activeReference);
    viewDock.triggerBtn.hidden = !hasActivePose;
    dock.classList.toggle("has-view-trigger", hasActivePose);
    if (!hasActivePose && activePane === "view") {
      setActivePane(null);
    }
    viewDock.render(state);

    for (const [val, tickEl] of tickEls) {
      tickEl.classList.toggle("is-cur", val === autoThreshold);
    }
  }

  return {
    el: wrap,
    render,
    isOpen: () => activePane !== null,
    isAdjustActive: () => activePane === "view" && viewDock.isAdjustActive(),
    close: () => setActivePane(null),
    /** @param {boolean} hidden */
    setHidden(hidden) {
      wrap.hidden = hidden;
      if (hidden) setActivePane(null);
    }
  };
}
