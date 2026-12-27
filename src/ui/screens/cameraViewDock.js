import {
  isFaceTrackingMode,
  isSilhouetteTrackingMode,
  resolveEffectiveCameraOverlayStyle
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, setCameraFaceGuideStyle, updateSettings } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";
import { createCameraAdjustDock } from "./cameraAdjustDock.js";
import {
  FACE_STYLE_OPTIONS,
  SILHOUETTE_STYLE_OPTIONS,
  SKELETON_STYLE_OPTIONS,
  buildViewDockHeader,
  buildViewDockOpacityRow,
  buildViewDockUtilityRow
} from "./cameraDockHelpers.js";
import {
  ADJUST_MENTOR_ALT,
  ADJUST_MENTOR_PRIMARY,
  STYLE_MENTOR_TIPS,
  createCameraDockMentor
} from "./cameraDockMentor.js";

/**
 * Панель дока Камеры «Вид» с симметричной 4-рядной сеткой «Стиль ↔ Подгонка» (0px скачка).
 * @param {{
 *   onOpenView: () => void,
 *   onClose: () => void,
 *   onClearPose?: () => void,
 *   onAdjustTabChange?: (isAdjust: boolean) => void,
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void,
 *   isSpotAnchorActive?: () => boolean,
 *   onToggleSpotAnchor?: () => boolean
 * }} callbacks
 */
export function createCameraViewDock(callbacks) {
  let lastOpacityStep = Math.round(getState().settings.overlayOpacity / 5);
  let lastNonZeroOpacity = Math.max(10, getState().settings.overlayOpacity || 80);
  /** @type {"style" | "adjust"} */
  let activeTab = "style";
  let isPaneActive = false;
  /** @type {"" | "skeleton" | "face" | "silhouette"} */
  let renderedStyleMode = "";
  let activeStyleKey = "skeleton";
  let activeStyleTipKey = "skeleton";
  let adjustAltTip = false;
  let lastEyeVisible = true;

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

  const { head, tabTrack, styleTabBtn, adjustTabBtn, closeBtn } = buildViewDockHeader();

  const subpane = document.createElement("div");
  subpane.id = "ov-subpane-style";
  subpane.className = "ov-subpane is-active";

  const adjustDock = createCameraAdjustDock({
    onApplyScale: callbacks.onApplyScale,
    onResetTransform: callbacks.onResetTransform,
    isSpotAnchorActive: callbacks.isSpotAnchorActive,
    onToggleSpotAnchor: callbacks.onToggleSpotAnchor
  });

  const segTrack = document.createElement("div");
  segTrack.className = "seg-track seg-track--4 ov-style-track";
  segTrack.setAttribute("role", "radiogroup");
  segTrack.setAttribute("aria-label", "Стиль контура позы");

  const segThumb = document.createElement("span");
  segThumb.className = "seg-sliding-thumb";
  segThumb.setAttribute("aria-hidden", "true");

  /** @type {Map<string, HTMLButtonElement>} */
  const styleButtons = new Map();

  /** @param {"skeleton" | "face" | "silhouette"} mode */
  function rebuildStyleTrack(mode) {
    if (renderedStyleMode === mode) return;
    renderedStyleMode = mode;
    styleButtons.clear();
    const opts =
      mode === "face"
        ? FACE_STYLE_OPTIONS
        : mode === "silhouette"
          ? SILHOUETTE_STYLE_OPTIONS
          : SKELETON_STYLE_OPTIONS;
    segTrack.className = `seg-track seg-track--${opts.length} ov-style-track`;
    segTrack.style.setProperty("--seg-count", String(opts.length));
    segTrack.replaceChildren(segThumb);

    for (const opt of opts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-item";
      if (mode === "face" && opt.key !== "photo") {
        btn.setAttribute("data-face-guide-style", opt.key);
      } else {
        btn.setAttribute("data-overlay-style", opt.key);
      }
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.textContent = opt.label;
      btn.addEventListener("click", () => {
        AudioFX.tabClick();
        Haptics.tick();
        const curOpacity = getState().settings.overlayOpacity;
        if (opt.key === activeStyleKey) {
          if (curOpacity > 0) {
            lastNonZeroOpacity = curOpacity;
            updateSettings({ overlayOpacity: 0 });
          } else {
            updateSettings({ overlayOpacity: lastNonZeroOpacity });
          }
          return;
        }
        const restorePatch = curOpacity <= 0 ? { overlayOpacity: lastNonZeroOpacity } : {};
        if (mode === "face") {
          if (opt.key === "oval" || opt.key === "axes") {
            setCameraFaceGuideStyle(opt.key);
            updateSettings({ overlayStyle: "skeleton", ...restorePatch });
          } else {
            updateSettings({ overlayStyle: "photo", ...restorePatch });
          }
          return;
        }
        updateSettings({
          overlayStyle: /** @type {import("../../core/types.js").OverlayStyle} */ (opt.key),
          ...restorePatch
        });
      });
      styleButtons.set(opt.key, btn);
      segTrack.appendChild(btn);
    }
  }

  const { ctlRow, eyeBtn, rangeFill, opacitySlider, opacityVal } = buildViewDockOpacityRow();
  eyeBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    const curOpacity = getState().settings.overlayOpacity;
    if (curOpacity > 0) {
      lastNonZeroOpacity = curOpacity;
      updateSettings({ overlayOpacity: 0 });
    } else {
      updateSettings({ overlayOpacity: lastNonZeroOpacity });
    }
  });

  const { utilityRow, refToggleBtn, refSw, clearPoseBtn } = buildViewDockUtilityRow();
  refToggleBtn.addEventListener("click", () => {
    const next = !getState().settings.showRefPip;
    AudioFX.toggleSwitch(next);
    Haptics.tick();
    updateSettings({ showRefPip: next });
  });
  clearPoseBtn.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    callbacks.onClose();
    callbacks.onClearPose?.();
  });

  subpane.append(segTrack, ctlRow, utilityRow);

  const dockMentor = createCameraDockMentor({
    initialText: STYLE_MENTOR_TIPS.skeleton,
    ariaLabel: "Подсказка Пози по виду позы",
    onTap: () => {
      if (activeTab === "adjust") {
        adjustAltTip = !adjustAltTip;
        syncMentorText();
      }
    }
  });

  pane.append(head, subpane, adjustDock.el, dockMentor.el);

  function syncMentorText() {
    if (activeTab === "adjust") {
      dockMentor.setText(adjustAltTip ? ADJUST_MENTOR_ALT : ADJUST_MENTOR_PRIMARY);
      return;
    }
    dockMentor.setText(STYLE_MENTOR_TIPS[activeStyleTipKey] || STYLE_MENTOR_TIPS.ghost);
  }

  /** @param {"style" | "adjust"} nextTab */
  function setActiveTab(nextTab) {
    activeTab = nextTab;
    const isAdjust = activeTab === "adjust";
    if (!isAdjust) adjustAltTip = false;
    tabTrack.style.setProperty("--seg-index", isAdjust ? "1" : "0");
    styleTabBtn.classList.toggle("is-active", !isAdjust);
    styleTabBtn.setAttribute("aria-selected", String(!isAdjust));
    adjustTabBtn.classList.toggle("is-active", isAdjust);
    adjustTabBtn.setAttribute("aria-selected", String(isAdjust));
    subpane.classList.toggle("is-active", !isAdjust);
    adjustDock.el.classList.toggle("is-active", isAdjust);
    syncMentorText();
    callbacks.onAdjustTabChange?.(isPaneActive && isAdjust);
  }

  styleTabBtn.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    setActiveTab("style");
  });
  adjustTabBtn.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    setActiveTab("adjust");
  });

  triggerBtn.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    callbacks.onOpenView();
  });
  closeBtn.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    callbacks.onClose();
  });
  opacitySlider.addEventListener("input", () => {
    const nextVal = Number(opacitySlider.value);
    if (nextVal > 0) lastNonZeroOpacity = nextVal;
    const nextStep = Math.round(nextVal / 5);
    if (nextStep !== lastOpacityStep) {
      const dir = nextStep > lastOpacityStep ? 1 : -1;
      lastOpacityStep = nextStep;
      AudioFX.playDetent(nextVal / 100, dir);
      Haptics.tick();
    }
    updateSettings({ overlayOpacity: nextVal });
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    if (!state.activeReference && activeTab !== "style") {
      setActiveTab("style");
    }
    const { overlayStyle, overlayOpacity, showRefPip } = state.settings;
    if (overlayOpacity > 0) lastNonZeroOpacity = overlayOpacity;
    const isSilhouette = isSilhouetteTrackingMode(state.activeReference);
    const isFace = isFaceTrackingMode(state.activeReference);
    const mode = isFace ? "face" : isSilhouette ? "silhouette" : "skeleton";
    rebuildStyleTrack(mode);

    const effectiveStyle = resolveEffectiveCameraOverlayStyle(state.activeReference, overlayStyle);
    const activeKey = isFace
      ? effectiveStyle === "photo"
        ? "photo"
        : state.cameraFaceGuideStyle || state.activeReference?.faceGuideStyle || "oval"
      : effectiveStyle;
    activeStyleKey = activeKey;
    activeStyleTipKey = activeKey;

    const isVisible = overlayOpacity > 0;
    const keys = Array.from(styleButtons.keys());
    const styleIdx = Math.max(0, keys.indexOf(activeKey));
    segTrack.classList.toggle("is-overlay-hidden", !isVisible);
    segTrack.style.setProperty("--seg-index", String(styleIdx));
    for (const [key, btn] of styleButtons) {
      const active = key === activeKey && isVisible;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }

    eyeBtn.classList.toggle("is-off", !isVisible);
    eyeBtn.setAttribute("aria-pressed", String(isVisible));
    if (lastEyeVisible !== isVisible) {
      lastEyeVisible = isVisible;
      eyeBtn.replaceChildren(createUiIcon(isVisible ? "eye" : "eyeOff", 15, 1.9));
    }

    const refOn = Boolean(showRefPip);
    refToggleBtn.setAttribute("aria-checked", String(refOn));
    refSw.classList.toggle("is-on", refOn);
    clearPoseBtn.hidden = !state.activeReference;

    opacitySlider.value = String(overlayOpacity);
    opacityVal.textContent = `${overlayOpacity}%`;
    rangeFill.style.width = `${overlayOpacity}%`;
    lastOpacityStep = Math.round(overlayOpacity / 5);
    adjustDock.render(state);
    syncMentorText();
  }

  /** @param {boolean} active */
  function setActive(active) {
    isPaneActive = Boolean(active);
    pane.classList.toggle("is-active", isPaneActive);
    triggerBtn.setAttribute("aria-expanded", String(isPaneActive));
    callbacks.onAdjustTabChange?.(isPaneActive && activeTab === "adjust");
  }

  function resetTab() {
    adjustAltTip = false;
    if (activeTab !== "style") setActiveTab("style");
  }

  rebuildStyleTrack("skeleton");

  return {
    triggerBtn,
    pane,
    render,
    setActive,
    resetTab,
    syncSpotAnchor: adjustDock.syncSpotAnchor,
    isAdjustActive: () => isPaneActive && activeTab === "adjust",
    cleanup() {
      dockMentor.cleanup();
    }
  };
}
