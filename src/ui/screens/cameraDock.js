import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { createCameraModeDockPane } from "./cameraModeDockPane.js";
import { createCameraViewDock } from "./cameraViewDock.js";

/**
 * Морфинг-док Камеры («Вид» + «Режим съёмки», Clear Glass пилюля -> Lens Coating панель).
 * Переключение режимов, стилей, прозрачности и порога не показывает системных тостов.
 * @param {{
 *   onOpenChange?: (open: boolean) => void,
 *   onClearPose?: () => void,
 *   onRoleChanged?: () => void,
 *   onAdjustTabChange?: (isAdjust: boolean) => void,
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void,
 *   isSpotAnchorActive?: () => boolean,
 *   onToggleSpotAnchor?: () => boolean
 * }} [options]
 */
export function createCameraDock(options = {}) {
  /** @type {null | "view" | "mode"} */
  let activePane = null;
  let hasActivePose = Boolean(getState().activeReference);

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
    onClearPose: options.onClearPose,
    onAdjustTabChange: options.onAdjustTabChange,
    onApplyScale: options.onApplyScale,
    onResetTransform: options.onResetTransform,
    isSpotAnchorActive: options.isSpotAnchorActive,
    onToggleSpotAnchor: options.onToggleSpotAnchor
  });

  const modeDock = createCameraModeDockPane({
    onOpenToggle: () => {
      if (!hasActivePose) return;
      AudioFX.tabClick();
      Haptics.tick();
      setActivePane(activePane === "mode" ? null : "mode");
    },
    onClose: () => setActivePane(null),
    onRoleChanged: options.onRoleChanged
  });

  triggersRow.append(viewDock.triggerBtn, modeDock.triggerBtn);
  triggersInner.appendChild(triggersRow);
  triggersShell.appendChild(triggersInner);

  const bodyShell = document.createElement("div");
  bodyShell.className = "morph-body-shell";
  const bodyInner = document.createElement("div");
  bodyInner.className = "morph-body-inner";
  bodyInner.append(viewDock.pane, modeDock.pane);
  bodyShell.appendChild(bodyInner);
  dock.append(triggersShell, bodyShell);
  wrap.appendChild(dock);

  /** @type {ReturnType<typeof setTimeout> | null} */
  let closeTimer = null;

  function clearClosingState(resetViewTab = false) {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    modeDock.pane.classList.remove("is-closing");
    viewDock.pane.classList.remove("is-closing");
    if (resetViewTab) viewDock.resetTab();
  }

  bodyShell.addEventListener("transitionend", (e) => {
    if (e.target === bodyShell && e.propertyName === "grid-template-rows" && activePane === null) {
      clearClosingState(true);
    }
  });

  /** @param {null | "view" | "mode"} next */
  function setActivePane(next) {
    const resolved = !hasActivePose ? null : next;
    if (activePane === resolved) return;
    const prevPane = activePane;
    const wasOpen = activePane !== null;
    activePane = resolved;
    const isOpen = activePane !== null;
    clearClosingState(activePane === "view" && prevPane !== "view");
    if (!isOpen && prevPane) {
      const closingTarget = prevPane === "view" ? viewDock.pane : modeDock.pane;
      closingTarget.classList.add("is-closing");
      closeTimer = setTimeout(() => {
        closeTimer = null;
        closingTarget.classList.remove("is-closing");
        if (activePane !== "view") viewDock.resetTab();
      }, 340);
    } else if (prevPane === "view" && activePane !== "view") {
      viewDock.resetTab();
    }
    if (!isOpen) modeDock.resetTip();
    wrap.classList.toggle("is-dock-open", isOpen);
    dock.classList.toggle("is-expanded", isOpen);
    modeDock.setActive(activePane === "mode");
    viewDock.setActive(activePane === "view");
    if (wasOpen !== isOpen) options.onOpenChange?.(isOpen);
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    hasActivePose = Boolean(state.activeReference);
    modeDock.render(state);
    viewDock.triggerBtn.hidden = !hasActivePose;
    dock.classList.toggle("has-view-trigger", hasActivePose);
    if (!hasActivePose && activePane !== null) setActivePane(null);
    viewDock.render(state);
  }

  return {
    el: wrap,
    render,
    isOpen: () => activePane !== null,
    isAdjustActive: () => activePane === "view" && viewDock.isAdjustActive(),
    syncSpotAnchor: viewDock.syncSpotAnchor,
    close: () => {
      setActivePane(null);
      clearClosingState(true);
    },
    /** @param {boolean} hidden */
    setHidden(hidden) {
      wrap.hidden = hidden;
      if (hidden) {
        setActivePane(null);
        clearClosingState(true);
      }
    },
    cleanup() {
      setActivePane(null);
      clearClosingState(true);
      viewDock.cleanup();
      modeDock.cleanup();
    }
  };
}
