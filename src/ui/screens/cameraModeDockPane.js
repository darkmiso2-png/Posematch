import { resolveRoleSwitchPatch } from "../../core/cameraRoleLogic.js";
import { t } from "../../core/i18n.js";
import { isSilhouetteTrackingMode } from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";
import {
  MODE_OPTIONS,
  buildDockThresholdSection,
  buildModeDockHeader
} from "./cameraDockHelpers.js";
import {
  createCameraDockMentor,
  getThresholdMentorTip,
  resolveModeMentorTip
} from "./cameraDockMentor.js";

const ROLE_OPTIONS = /** @type {const} */ ([
  { key: "solo", i18nKey: "cam.dock.solo" },
  { key: "friend", i18nKey: "cam.dock.friend" }
]);

/**
 * Панель дока Камеры «Режим съёмки» с ролью `[ Соло | Друг ]` (`pre-extract` Wave 2).
 * @param {{
 *   onOpenToggle: () => void,
 *   onClose: () => void,
 *   onRoleChanged?: () => void
 * }} callbacks
 */
export function createCameraModeDockPane(callbacks) {
  let lastThresholdStep = Math.round(getState().settings.autoThreshold / 5);
  let threshTipOpen = false;
  /** @type {import("../../core/types.js").CaptureMode} */
  let lastEffectiveMode = "auto";
  let lastAutoThreshold = getState().settings.autoThreshold;
  let lastIsSilhouette = false;
  let lastIsFriend = getState().settings.shootingRole === "friend";
  /** @type {import("../../core/types.js").UiLang} */
  let lastLang = getState().settings.lang || "RU";
  /** @type {import("../../core/types.js").CaptureMode | null} */
  let prevSoloCaptureMode = null;
  /** @type {import("../uiIcons.js").UiIconName | null} */
  let lastTriggerIcon = null;

  const triggerBtn = document.createElement("button");
  triggerBtn.type = "button";
  triggerBtn.id = "btn-morph-mode";
  triggerBtn.className = "morph-trigger-btn";
  markI18n(triggerBtn, "cam.dock.modeTitle", "aria");
  triggerBtn.setAttribute("aria-expanded", "false");

  const triggerIconWrap = document.createElement("span");
  triggerIconWrap.className = "morph-trigger-ic";
  const triggerLabel = document.createElement("span");
  triggerLabel.className = "morph-trigger-lbl";
  triggerBtn.append(triggerIconWrap, triggerLabel);

  const pane = document.createElement("div");
  pane.id = "morph-pane-mode";
  pane.className = "morph-pane";

  const { head, closeBtn } = buildModeDockHeader();

  const roleTrack = document.createElement("div");
  roleTrack.className = "seg-track seg-track--2 cam-role-track";
  roleTrack.setAttribute("role", "radiogroup");
  markI18n(roleTrack, "cam.dock.whoShoots", "aria");
  roleTrack.style.setProperty("--seg-count", "2");
  roleTrack.style.setProperty("--seg-index", "0");

  const roleThumb = document.createElement("span");
  roleThumb.className = "seg-sliding-thumb";
  roleThumb.setAttribute("aria-hidden", "true");
  roleTrack.appendChild(roleThumb);

  /** @type {Map<import("../../core/types.js").ShootingRole, HTMLButtonElement>} */
  const roleButtons = new Map();
  for (const opt of ROLE_OPTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-item";
    btn.setAttribute("data-role", opt.key);
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    markI18n(btn, opt.i18nKey, "text", lastLang);
    btn.addEventListener("click", () => {
      const st = getState();
      if (st.settings.shootingRole === opt.key) return;
      if (opt.key === "friend" && st.settings.shootingRole === "solo") {
        prevSoloCaptureMode = st.settings.captureMode;
      }
      const patch = resolveRoleSwitchPatch({
        nextRole: opt.key,
        currentCaptureMode: st.settings.captureMode,
        prevSoloCaptureMode,
        isSilhouette: isSilhouetteTrackingMode(st.activeReference)
      });
      threshTipOpen = false;
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings(patch);
      callbacks.onRoleChanged?.();
    });
    roleButtons.set(opt.key, btn);
    roleTrack.appendChild(btn);
  }

  const segTrack = document.createElement("div");
  segTrack.className = "seg-track seg-track--3 morph-mode-track";
  segTrack.setAttribute("role", "radiogroup");
  markI18n(segTrack, "cam.dock.modeTitle", "aria");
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
    markI18n(btn, opt.i18nKey, "text", lastLang);
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      threshTipOpen = false;
      AudioFX.tabClick();
      Haptics.tick();
      updateSettings({ captureMode: opt.key });
    });
    modeButtons.set(opt.key, btn);
    segTrack.appendChild(btn);
  }

  const { threshShell, threshVal, rangeFill, slider, tickEls, infoBtn } =
    buildDockThresholdSection();

  const modeMentor = createCameraDockMentor({
    initialText: resolveModeMentorTip("auto", lastAutoThreshold, false, false, lastLang),
    ariaKey: "cam.dock.modeMentorAria",
    onTap: () => {
      if (!threshShell.classList.contains("is-hidden")) {
        threshTipOpen = !threshTipOpen;
        syncModeMentor();
      }
    }
  });

  function syncModeMentor() {
    const canShowTip = threshTipOpen && !threshShell.classList.contains("is-hidden");
    infoBtn.classList.toggle("is-open", canShowTip);
    infoBtn.setAttribute("aria-expanded", String(canShowTip));
    modeMentor.setText(
      canShowTip
        ? getThresholdMentorTip(lastLang)
        : resolveModeMentorTip(
            lastEffectiveMode,
            lastAutoThreshold,
            lastIsSilhouette,
            lastIsFriend,
            lastLang
          ),
      canShowTip ? "wink" : "happy"
    );
  }

  infoBtn.addEventListener("click", (e) => {
    e.stopPropagation?.();
    threshTipOpen = !threshTipOpen;
    playMentorTip(true);
    Haptics.tick();
    syncModeMentor();
  });

  triggerBtn.addEventListener("click", callbacks.onOpenToggle);
  closeBtn.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    callbacks.onClose();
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

  pane.append(head, roleTrack, segTrack, threshShell, modeMentor.el);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    lastLang = state.settings.lang || "RU";
    const hasActivePose = Boolean(state.activeReference);
    const isFriend = state.settings.shootingRole === "friend";
    const supportsAuto =
      hasActivePose && !isSilhouetteTrackingMode(state.activeReference) && !isFriend;
    const { captureMode, autoThreshold } = state.settings;
    const visibleModes = supportsAuto ? MODE_OPTIONS : MODE_OPTIONS.filter((m) => m.key !== "auto");
    const effectiveMode = !supportsAuto && captureMode === "auto" ? "manual" : captureMode;
    const modeIdx = Math.max(
      0,
      visibleModes.findIndex((m) => m.key === effectiveMode)
    );
    const activeOpt = visibleModes[modeIdx] || MODE_OPTIONS[0];

    if (lastTriggerIcon !== activeOpt.icon) {
      lastTriggerIcon = activeOpt.icon;
      triggerIconWrap.replaceChildren(createUiIcon(activeOpt.icon, 16, 1.8));
    }
    triggerLabel.textContent = t(activeOpt.i18nKey, lastLang);

    roleTrack.style.setProperty("--seg-index", isFriend ? "1" : "0");
    for (const [key, btn] of roleButtons) {
      const active = key === (isFriend ? "friend" : "solo");
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }

    const autoBtn = modeButtons.get("auto");
    if (autoBtn) {
      autoBtn.hidden = !supportsAuto;
      autoBtn.disabled = !supportsAuto;
      autoBtn.setAttribute("aria-disabled", String(!supportsAuto));
    }
    segTrack.classList.toggle("is-no-pose", !supportsAuto);
    segTrack.style.setProperty("--seg-count", String(visibleModes.length));
    segTrack.style.setProperty("--seg-index", String(modeIdx));
    for (const [key, btn] of modeButtons) {
      const active = key === effectiveMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }

    lastEffectiveMode = effectiveMode;
    lastAutoThreshold = autoThreshold;
    lastIsSilhouette = isSilhouetteTrackingMode(state.activeReference);
    lastIsFriend = isFriend;
    threshShell.classList.toggle("is-hidden", !supportsAuto || effectiveMode === "manual");
    if (threshShell.classList.contains("is-hidden")) threshTipOpen = false;
    syncModeMentor();
    slider.value = String(autoThreshold);
    threshVal.textContent = `${autoThreshold}%`;
    const pct = Math.max(0, Math.min(100, ((autoThreshold - 70) / 25) * 100));
    rangeFill.style.width = `${pct}%`;
    lastThresholdStep = Math.round(autoThreshold / 5);
    for (const [val, tickEl] of tickEls) {
      tickEl.classList.toggle("is-cur", val === autoThreshold);
    }
  }

  return {
    triggerBtn,
    pane,
    render,
    resetTip() {
      threshTipOpen = false;
      syncModeMentor();
    },
    /** @param {boolean} active */
    setActive(active) {
      pane.classList.toggle("is-active", active);
      triggerBtn.setAttribute("aria-expanded", String(active));
    },
    cleanup() {
      threshTipOpen = false;
      modeMentor.cleanup();
    }
  };
}
