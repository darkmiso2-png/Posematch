import {
  isFaceTrackingMode,
  isSilhouetteTrackingMode,
  resolveEffectiveCameraOverlayStyle
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";
import { createCameraAdjustDock } from "./cameraAdjustDock.js";
import {
  buildViewDockHeader,
  buildViewDockOpacityRow,
  buildViewDockUtilityRow
} from "./cameraDockHelpers.js";
import {
  createCameraDockMentor,
  getAdjustMentorTip,
  getStyleMentorTip
} from "./cameraDockMentor.js";
import { createCameraStyleTrack } from "./cameraStylePaneHelpers.js";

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
  let activeStyleTipKey = "skeleton";
  let adjustAltTip = false;
  let lastEyeVisible = true;
  /** @type {import("../../core/types.js").UiLang} */
  let lastLang = getState().settings.lang || "RU";

  const triggerBtn = document.createElement("button");
  triggerBtn.type = "button";
  triggerBtn.id = "btn-morph-view";
  triggerBtn.className = "morph-trigger-btn";
  markI18n(triggerBtn, "cam.dock.viewTitle", "aria");
  triggerBtn.setAttribute("aria-expanded", "false");

  const icWrap = document.createElement("span");
  icWrap.className = "morph-trigger-ic";
  icWrap.appendChild(createUiIcon("layers", 16, 1.8));
  const lbl = document.createElement("span");
  lbl.className = "morph-trigger-lbl";
  markI18n(lbl, "cam.dock.viewShort", "text", lastLang);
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

  const styleTrack = createCameraStyleTrack({
    getLastNonZeroOpacity: () => lastNonZeroOpacity,
    setLastNonZeroOpacity: (val) => {
      lastNonZeroOpacity = val;
    }
  });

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

  subpane.append(styleTrack.el, ctlRow, utilityRow);

  const dockMentor = createCameraDockMentor({
    initialText: getStyleMentorTip("skeleton", lastLang),
    ariaKey: "cam.dock.viewMentorAria",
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
      dockMentor.setText(getAdjustMentorTip(adjustAltTip, lastLang));
      return;
    }
    dockMentor.setText(getStyleMentorTip(activeStyleTipKey, lastLang));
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
    lastLang = state.settings.lang || "RU";
    if (!state.activeReference && activeTab !== "style") {
      setActiveTab("style");
    }
    const { overlayStyle, overlayOpacity, showRefPip } = state.settings;
    if (overlayOpacity > 0) lastNonZeroOpacity = overlayOpacity;
    const isSilhouette = isSilhouetteTrackingMode(state.activeReference);
    const isFace = isFaceTrackingMode(state.activeReference);
    const mode = isFace ? "face" : isSilhouette ? "silhouette" : "skeleton";
    styleTrack.rebuild(mode, lastLang);

    const effectiveStyle = resolveEffectiveCameraOverlayStyle(state.activeReference, overlayStyle);
    const activeKey = isFace
      ? effectiveStyle === "photo"
        ? "photo"
        : state.cameraFaceGuideStyle || state.activeReference?.faceGuideStyle || "oval"
      : effectiveStyle;
    activeStyleTipKey = activeKey;

    const isVisible = overlayOpacity > 0;
    styleTrack.syncActive(activeKey, isVisible);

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
