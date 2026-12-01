import { resolveCameraMirrorState } from "../../core/cameraMirrorLogic.js";
import { getSwitchCameraCopy } from "../../core/cameraSwitchLogic.js";
import { resolveCameraTrackingState } from "../../core/poseHints.js";
import { AudioFX } from "../../services/audioFx.js";
import {
  ensureAudioContext,
  setSpeechUnavailableHandler
} from "../../services/audioVoiceService.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, navigateTo, updateSettings } from "../../state/store.js";
import { createScreenNotice } from "../screenNotice.js";
import { createUiIcon } from "../uiIcons.js";
import { mountCameraDeniedOverlay } from "./cameraDeniedOverlay.js";
import { createCameraDock } from "./cameraDock.js";
import {
  mountCameraHeader,
  mountCameraViewport,
  mountShutterRow,
  updateShutterAndHeaderHud
} from "./cameraViewHelpers.js";

const SHUTTER_RING_RADIUS = 33;
/** @type {readonly import("../../core/types.js").TimerSeconds[]} */
const TIMER_CYCLE = [0, 3, 5, 10];
/** @type {readonly ("off" | "auto" | "on")[]} */
const FLASH_CYCLE = ["off", "auto", "on"];

/**
 * Экран 3: Полноэкранная Камера v1.2, компактная шапка `⊞ · ◯ % · [⏱|⚡|⚙]`,
 * морфинг-док «Режим съёмки» и состояние «Нет доступа к камере».
 * @param {HTMLElement} root
 * @param {{
 *   onSelectCamera?: (id: string) => void,
 *   onSwitchCamera: () => void,
 *   onRetryCamera: () => void,
 *   onManualShutter: () => void,
 *   onRecordPose?: () => void,
 *   onCancelRecordPose: () => void,
 *   onResetSmoothing?: () => void,
 *   onDockOpenChange?: (open: boolean) => void
 * }} actions
 */
export function createCameraScreen(root, actions) {
  const viewport = mountCameraViewport(root);
  const { show: showNotice, clear: clearNotice } = createScreenNotice(root, "cam", {
    defaultTone: "info"
  });
  const header = mountCameraHeader();
  const dock = createCameraDock({
    onOpenChange: (open) => actions.onDockOpenChange?.(open)
  });
  const bottom = mountShutterRow(dock.el);
  const denied = mountCameraDeniedOverlay();
  viewport.viewportBox.append(header.header, denied.overlay, bottom.bottom);

  /** @type {import("../../core/cameraHudLogic.js").CameraErrorInfo | null} */
  let cameraErrorInfo = null;
  let canSwitchCamera = false;
  let isSwitchingCamera = false;
  /** @type {"user" | "environment" | ""} */
  let activeFacingMode = "";
  let activeDeviceLabel = "";
  /** @type {"off" | "auto" | "on"} */
  let flashMode = "off";
  /** @type {"off" | "auto" | "on" | null} */
  let renderedFlashMode = null;
  let missingRuVoiceNotified = false;
  let lastHudScore = 0;
  let lastHudHint = "";
  let lastHoldMs = 0;
  /** @type {import("../../core/types.js").CameraTrackingState} */
  let lastTrackingState = getState().activeReference ? "waiting" : "free";

  function notifyMissingRuVoice() {
    if (missingRuVoiceNotified) return;
    missingRuVoiceNotified = true;
    showNotice(
      "Озвучка речи недоступна в этом браузере или не установлен русский TTS (включён звуковой сигнал)",
      "info"
    );
  }

  setSpeechUnavailableHandler(() => {
    if (getState().settings.voice) notifyMissingRuVoice();
  });

  function syncSwitchControl() {
    const r = getState().runtime;
    const copy = getSwitchCameraCopy(activeFacingMode, canSwitchCamera, isSwitchingCamera);
    bottom.btnSwitchCam.hidden = !canSwitchCamera;
    bottom.btnSwitchCam.disabled = !canSwitchCamera || isSwitchingCamera || r.isRecordingPose;
    bottom.btnSwitchCam.classList.toggle("is-spin", isSwitchingCamera);
    bottom.btnSwitchCam.setAttribute("aria-label", copy.ariaLabel);
    bottom.btnSwitchCam.title = copy.title;
  }

  /** @param {boolean} mirrored */
  function setCameraMirrored(mirrored) {
    viewport.video.classList.toggle("is-mirrored", mirrored);
    viewport.overlayCanvas.classList.toggle("is-mirrored", mirrored);
  }

  /** @param {import("../../core/types.js").AppState} [state] */
  function syncMirrorControl(state = getState()) {
    const mirrorState = resolveCameraMirrorState({
      facingMode: activeFacingMode,
      deviceId: state.settings.activeDeviceId,
      deviceLabel: activeDeviceLabel,
      mirrorFrontCamera: state.settings.mirrorFrontCamera
    });
    setCameraMirrored(mirrorState.effectiveMirror);
  }

  /** @param {import("../../core/types.js").TimerSeconds} timerSec */
  function syncTimerCapsule(timerSec) {
    header.btnTimer.classList.toggle("is-on", timerSec > 0);
    header.btnTimer.classList.toggle("has-lbl", timerSec > 0);
    header.timerLbl.textContent = timerSec > 0 ? `${timerSec}с` : "";
    header.btnTimer.setAttribute(
      "aria-label",
      timerSec > 0 ? `Таймер ${timerSec}с` : "Таймер выкл"
    );
  }

  function syncFlashCapsule() {
    header.btnFlash.classList.toggle("is-on", flashMode === "auto");
    header.btnFlash.classList.toggle("has-lbl", flashMode === "auto");
    header.btnFlash.classList.toggle("is-flash-on", flashMode === "on");
    header.flashLbl.textContent = flashMode === "auto" ? "А" : "";
    if (renderedFlashMode !== flashMode) {
      renderedFlashMode = flashMode;
      header.flashIc.replaceChildren(
        createUiIcon(flashMode === "off" ? "flashOff" : "flash", 15, 1.9)
      );
    }
    const label = flashMode === "off" ? "выкл" : flashMode === "auto" ? "авто" : "вкл";
    header.btnFlash.setAttribute("aria-label", `Вспышка: ${label}`);
  }

  function applyHudState() {
    const st = getState();
    const hasCameraError = Boolean(st.runtime.cameraError);
    updateShutterAndHeaderHud(
      {
        hudPill: header.hudPill,
        fgCircle: header.fgCircle,
        tickGroup: header.tickGroup,
        tickBg: header.tickBg,
        tickFg: header.tickFg,
        hudScore: header.hudScore,
        hudHint: header.hudHint,
        ringProgress: bottom.ringProgress,
        btnShutter: bottom.btnShutter
      },
      {
        trackingState: st.activeReference ? lastTrackingState : "free",
        score: lastHudScore,
        hint: lastHudHint,
        holdMs: lastHoldMs,
        threshold: st.settings.threshold,
        captureMode: st.settings.captureMode,
        hasCameraError,
        ringRadius: SHUTTER_RING_RADIUS
      }
    );
  }

  function openHub() {
    clearNotice();
    dock.close();
    navigateTo("hub");
  }

  header.btnHub.addEventListener("click", openHub);
  denied.btnFallbackHub.addEventListener("click", openHub);
  denied.btnRetryCam.addEventListener("click", () => actions.onRetryCamera());
  header.btnSettings.addEventListener("click", () => {
    clearNotice();
    dock.close();
    navigateTo("settings");
  });
  header.btnTimer.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    const cur = getState().settings.timer;
    const idx = TIMER_CYCLE.indexOf(cur);
    updateSettings({ timer: TIMER_CYCLE[(idx + 1) % TIMER_CYCLE.length] });
  });
  header.btnFlash.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    const idx = FLASH_CYCLE.indexOf(flashMode);
    flashMode = FLASH_CYCLE[(idx + 1) % FLASH_CYCLE.length];
    syncFlashCapsule();
  });
  bottom.btnSwitchCam.addEventListener("click", () => {
    if (!bottom.btnSwitchCam.disabled) actions.onSwitchCamera();
  });
  bottom.btnShutter.addEventListener("click", () => {
    ensureAudioContext();
    actions.onManualShutter();
  });
  bottom.btnGallery.addEventListener("click", () => {
    clearNotice();
    dock.close();
    navigateTo("gallery");
  });
  viewport.btnCancelRecord.addEventListener("click", () => actions.onCancelRecordPose());

  syncSwitchControl();
  syncMirrorControl();
  syncFlashCapsule();

  /**
   * @param {MediaDeviceInfo[]} cams
   * @param {string} activeId
   * @param {string} [facingMode]
   */
  function setCameraList(cams, activeId, facingMode = "") {
    canSwitchCamera = cams.length >= 2;
    if (facingMode === "user" || facingMode === "environment" || facingMode === "") {
      activeFacingMode = facingMode;
    }
    activeDeviceLabel = cams.find((c) => c.deviceId === activeId)?.label || "";
    syncSwitchControl();
    syncMirrorControl();
  }

  /** @param {{ canSwitch?: boolean, currentFacing?: string, isSwitching: boolean }} next */
  function setCameraSwitchState(next) {
    if (typeof next.canSwitch === "boolean") canSwitchCamera = next.canSwitch;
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
  }

  /**
   * @param {number} score
   * @param {string} hint
   * @param {number} holdMs
   * @param {import("../../core/types.js").CameraTrackingState} [trackingState]
   */
  function updateHud(score, hint, holdMs, trackingState) {
    const st = getState();
    lastHudScore = score;
    lastHudHint = hint;
    lastHoldMs = holdMs;
    lastTrackingState =
      trackingState ||
      resolveCameraTrackingState({
        hasPose: Boolean(st.activeReference),
        hasPerson: score > 0,
        score,
        threshold: st.settings.threshold
      });
    applyHudState();
  }

  function triggerFlash() {
    viewport.flashEl.classList.add("flash");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => viewport.flashEl.classList.remove("flash"))
    );
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const r = state.runtime;
    const hasCameraError = Boolean(r.cameraError);
    const streamReady = r.cameraReady && !hasCameraError;

    syncMirrorControl(state);
    syncTimerCapsule(state.settings.timer);
    syncFlashCapsule();
    dock.render(state);
    dock.setHidden(hasCameraError);
    if (state.currentScreen !== "camera") dock.close();

    bottom.btnShutter.disabled = !streamReady || r.isRecordingPose;
    syncSwitchControl();

    denied.overlay.hidden = !hasCameraError;
    denied.mascot.update({ active: hasCameraError && state.currentScreen === "camera" });
    viewport.viewportBox.classList.toggle("has-camera-error", hasCameraError);
    if (hasCameraError) {
      denied.title.textContent = "Нет доступа к камере";
      denied.msg.textContent =
        cameraErrorInfo?.code === "permission"
          ? "Дай заглянуть в камеру — без неё не поймаю позу"
          : r.cameraError || "Дай заглянуть в камеру — без неё не поймаю позу";
      denied.btnRetryCam.hidden = cameraErrorInfo ? !cameraErrorInfo.canRetry : false;
    }

    header.parkMuted.classList.toggle(
      "is-show",
      Boolean(state.activeReference) && !state.settings.parktronic && !hasCameraError
    );
    applyHudState();

    viewport.countdownEl.classList.toggle("active", r.isRecordingPose);
    viewport.countdownNum.textContent = r.countdownSec > 0 ? String(r.countdownSec) : "";
  }

  return {
    video: viewport.video,
    overlayCanvas: viewport.overlayCanvas,
    render,
    setCameraList,
    setCameraSwitchState,
    setCameraMirrored,
    /** @param {import("../../core/cameraHudLogic.js").CameraErrorInfo | null} info */
    setCameraErrorInfo(info) {
      cameraErrorInfo = info;
    },
    showNotice,
    clearNotice,
    notifyMissingRuVoice,
    updateHud,
    triggerFlash,
    cleanup() {
      dock.close();
      denied.mascot.update({ active: false });
    }
  };
}
