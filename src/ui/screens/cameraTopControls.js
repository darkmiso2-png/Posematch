import { resolveCameraMirrorState } from "../../core/cameraMirrorLogic.js";
import { getSwitchCameraCopy } from "../../core/cameraSwitchLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, updateSettings } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";

/** @type {readonly import("../../core/types.js").TimerSeconds[]} */
const TIMER_CYCLE = [0, 3, 5, 10];
/** @type {readonly ("off" | "auto" | "on")[]} */
const FLASH_CYCLE = ["off", "auto", "on"];

/**
 * Хелпер синхронизации капсул шапки (таймер, вспышка), зеркала и переключения камеры.
 * @param {{
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   onFlashModeChange?: (mode: import("../../core/types.js").FlashMode) => void,
 *   onFacingModeChange?: (facingMode: "user" | "environment" | "") => void,
 *   onMirrorChange?: (mirrored: boolean) => void,
 *   onFlagsChange?: (flags: { timerSec: number, flashMode: import("../../core/types.js").FlashMode, lang?: unknown }) => void
 * }} els
 */
export function createCameraTopControls(els) {
  const { header, bottom, viewport } = els;
  /** @type {import("../../core/types.js").FlashMode} */
  let flashMode = "off";
  let lastTimerSec = 0;
  /** @type {import("../../core/types.js").FlashMode | null} */
  let renderedFlashMode = null;
  let canSwitchCamera = false;
  let isSwitchingCamera = false;
  /** @type {"user" | "environment" | ""} */
  let activeFacingMode = "";
  let activeDeviceLabel = "";

  /** @param {boolean} mirrored @param {boolean} [notify] */
  function setCameraMirrored(mirrored, notify = true) {
    const prev = viewport.overlayCanvas.classList.contains("is-mirrored");
    viewport.video.classList.toggle("is-mirrored", mirrored);
    viewport.overlayCanvas.classList.toggle("is-mirrored", mirrored);
    if (notify && mirrored !== prev) els.onMirrorChange?.(mirrored);
  }

  /** @param {import("../../core/types.js").AppState} [state] @param {boolean} [notify] */
  function syncMirrorControl(state = getState(), notify = true) {
    const mirrorState = resolveCameraMirrorState({
      facingMode: activeFacingMode,
      deviceId: state.settings.activeDeviceId,
      deviceLabel: activeDeviceLabel,
      mirrorFrontCamera: state.settings.mirrorFrontCamera
    });
    setCameraMirrored(mirrorState.effectiveMirror, notify);
  }

  const uiLang = () => getState().settings.lang;

  /** @param {unknown} [lang] */
  function syncSwitchControl(lang = uiLang()) {
    const copy = getSwitchCameraCopy(activeFacingMode, canSwitchCamera, isSwitchingCamera, lang);
    bottom.btnSwitchCam.hidden = !canSwitchCamera;
    bottom.btnSwitchCam.disabled = !canSwitchCamera || isSwitchingCamera;
    bottom.btnSwitchCam.classList.toggle("is-spin", isSwitchingCamera);
    bottom.btnSwitchCam.setAttribute("aria-label", copy.ariaLabel);
    bottom.btnSwitchCam.title = copy.title;
  }

  /** @param {import("../../core/types.js").TimerSeconds} timerSec @param {unknown} [lang] */
  function syncTimerCapsule(timerSec, lang = uiLang()) {
    lastTimerSec = timerSec;
    header.btnTimer.classList.toggle("is-on", timerSec > 0);
    header.btnTimer.classList.toggle("has-lbl", timerSec > 0);
    header.timerLbl.textContent =
      timerSec > 0 ? t("common.secShort", lang, { n: timerSec }) : t("common.off", lang);
    header.btnTimer.setAttribute(
      "aria-label",
      timerSec > 0 ? t("cam.timerVal", lang, { n: timerSec }) : t("cam.timerOff", lang)
    );
    els.onFlagsChange?.({ timerSec: lastTimerSec, flashMode, lang });
  }

  /** @param {unknown} [lang] */
  function syncFlashCapsule(lang = uiLang()) {
    header.btnFlash.classList.toggle("is-on", flashMode === "auto");
    header.btnFlash.classList.toggle("has-lbl", flashMode !== "off");
    header.btnFlash.classList.toggle("is-flash-on", flashMode === "on");
    header.flashLbl.textContent =
      flashMode === "off"
        ? t("common.off", lang)
        : flashMode === "auto"
          ? t("common.auto", lang)
          : t("common.on", lang);
    if (renderedFlashMode !== flashMode) {
      renderedFlashMode = flashMode;
      header.flashIc.replaceChildren(
        createUiIcon(flashMode === "off" ? "flashOff" : "flash", 15, 1.9)
      );
    }
    const label =
      flashMode === "off"
        ? t("cam.flashOffLow", lang)
        : flashMode === "auto"
          ? t("cam.flashAutoLow", lang)
          : t("cam.flashOnLow", lang);
    header.btnFlash.setAttribute("aria-label", t("cam.flashAria", lang, { val: label }));
    els.onFlagsChange?.({ timerSec: lastTimerSec, flashMode, lang });
  }

  function cycleTimer() {
    AudioFX.playTick();
    Haptics.tick();
    const cur = getState().settings.timer;
    const idx = TIMER_CYCLE.indexOf(cur);
    updateSettings({ timer: TIMER_CYCLE[(idx + 1) % TIMER_CYCLE.length] });
  }

  function cycleFlash() {
    AudioFX.playTick();
    Haptics.tick();
    const idx = FLASH_CYCLE.indexOf(flashMode);
    flashMode = FLASH_CYCLE[(idx + 1) % FLASH_CYCLE.length];
    syncFlashCapsule();
    els.onFlashModeChange?.(flashMode);
  }

  /**
   * @param {MediaDeviceInfo[]} cams
   * @param {string} activeId
   * @param {string} [facingMode]
   */
  function setCameraList(cams, activeId, facingMode = "") {
    canSwitchCamera = cams.length >= 2;
    const prevFacing = activeFacingMode;
    if (facingMode === "user" || facingMode === "environment" || facingMode === "") {
      activeFacingMode = facingMode;
    }
    activeDeviceLabel = cams.find((c) => c.deviceId === activeId)?.label || "";
    syncSwitchControl();
    syncMirrorControl();
    if (activeFacingMode !== prevFacing) els.onFacingModeChange?.(activeFacingMode);
  }

  /** @param {{ canSwitch?: boolean, currentFacing?: string, isSwitching: boolean }} next */
  function setCameraSwitchState(next) {
    if (typeof next.canSwitch === "boolean") canSwitchCamera = next.canSwitch;
    const prevFacing = activeFacingMode;
    if (
      next.currentFacing === "user" ||
      next.currentFacing === "environment" ||
      next.currentFacing === ""
    ) {
      activeFacingMode = next.currentFacing;
    }
    isSwitchingCamera = next.isSwitching;
    viewport.viewportBox.classList.toggle("is-switching-camera", isSwitchingCamera);
    syncSwitchControl();
    syncMirrorControl();
    if (activeFacingMode !== prevFacing) els.onFacingModeChange?.(activeFacingMode);
  }

  return {
    setCameraMirrored,
    syncMirrorControl,
    syncSwitchControl,
    syncTimerCapsule,
    syncFlashCapsule,
    cycleTimer,
    cycleFlash,
    setCameraList,
    setCameraSwitchState,
    getActiveFacingMode: () => activeFacingMode
  };
}
