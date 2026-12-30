import { t } from "../../core/i18n.js";
import {
  isSilhouetteTrackingMode,
  resolveEffectiveCameraOverlayStyle,
  resolvePoseTrackingBadge
} from "../../core/trackingModeLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, navigateTo } from "../../state/store.js";
import { updateShutterAndHeaderHud } from "./cameraViewHelpers.js";

/**
 * Привязывает DOM-обработчики кнопок экрана Камеры и выполняет стартовую синхронизацию капсул.
 * @param {{
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   denied: ReturnType<import("./cameraDeniedOverlay.js").mountCameraDeniedOverlay>,
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   topControls: ReturnType<import("./cameraTopControls.js").createCameraTopControls>,
 *   moreMenu?: ReturnType<import("./cameraHeaderRoleAndPip.js").createCameraMoreMenuController>,
 *   actions: {
 *     onSwitchCamera: () => void,
 *     onRetryCamera: () => void,
 *     onManualShutter: () => void
 *   },
 *   clearNotice: () => void,
 *   onBeforeShutterTimer?: (state: import("../../core/types.js").AppState) => boolean,
 *   hasTimerCountdownStarted?: () => boolean,
 *   onDisarmTimerHide?: () => void
 * }} deps
 */
export function bindCameraScreenControls(deps) {
  const { header, bottom, denied, dock, topControls, moreMenu, actions, clearNotice } = deps;

  function openHub() {
    clearNotice();
    moreMenu?.close();
    dock.close();
    navigateTo("hub");
  }

  header.btnHub.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    openHub();
  });
  denied.btnFallbackHub.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    openHub();
  });
  denied.btnRetryCam.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    actions.onRetryCamera();
  });
  header.btnSettings.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    clearNotice();
    moreMenu?.close();
    dock.close();
    navigateTo("settings");
  });
  header.btnTimer.addEventListener("click", topControls.cycleTimer);
  header.btnFlash.addEventListener("click", topControls.cycleFlash);
  bottom.btnSwitchCam.addEventListener("click", () => {
    if (!bottom.btnSwitchCam.disabled) {
      AudioFX.tabClick();
      Haptics.tick();
      actions.onSwitchCamera();
    }
  });
  bottom.btnShutter.addEventListener("click", () => {
    const armed = Boolean(deps.onBeforeShutterTimer?.(getState()));
    actions.onManualShutter();
    if (armed && !deps.hasTimerCountdownStarted?.()) {
      deps.onDisarmTimerHide?.();
    }
  });
  bottom.btnGallery.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    clearNotice();
    dock.close();
    navigateTo("gallery");
  });

  topControls.syncSwitchControl();
  topControls.syncMirrorControl(getState(), false);
  topControls.syncFlashCapsule();
}

/**
 * Применяет состояние HUD-капсулы, парящей подсказки и дуги удержания затвора.
 * @param {{
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   captureFx: ReturnType<import("./cameraCaptureFx.js").createCameraCaptureFx>,
 *   state: import("../../core/types.js").AppState,
 *   lastTrackingState: import("../../core/types.js").CameraTrackingState,
 *   score: number,
 *   hint: string,
 *   holdMs: number,
 *   ringRadius: number
 * }} p
 */
export function applyCameraScreenHud(p) {
  const hasCameraError = Boolean(p.state.runtime.cameraError);
  const isSilhouette = isSilhouetteTrackingMode(p.state.activeReference);
  const trackingState = p.state.activeReference && !isSilhouette ? p.lastTrackingState : "free";
  updateShutterAndHeaderHud(
    {
      hudPill: p.header.hudPill,
      fgCircle: p.header.fgCircle,
      tickGroup: p.header.tickGroup,
      tickBg: p.header.tickBg,
      tickFg: p.header.tickFg,
      hudScore: p.header.hudScore,
      hudStatusLabel: p.header.hudStatusLabel,
      hudHint: p.header.hudHint,
      ringProgress: p.bottom.ringProgress,
      btnShutter: p.bottom.btnShutter
    },
    {
      trackingState,
      score: isSilhouette ? 0 : p.score,
      hint: isSilhouette ? "" : p.hint,
      holdMs: 0,
      threshold: p.state.settings.threshold,
      captureMode: p.state.settings.captureMode,
      shootingRole: p.state.settings.shootingRole,
      hasCameraError,
      ringRadius: p.ringRadius,
      lang: p.state.settings.lang,
      skipShutterRing: Boolean(p.captureFx)
    }
  );
  p.captureFx?.updateHoldArc({
    holdMs: isSilhouette ? 0 : p.holdMs,
    trackingState,
    captureMode: p.state.settings.captureMode,
    hasCameraError
  });
}

/**
 * Синхронизирует фото-оверлей и PiP-миниатюру с актуальным зеркалом камеры и `AppState`.
 * @param {{
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   photoOverlay: ReturnType<import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   refPip?: ReturnType<import("./cameraHeaderRoleAndPip.js").createCameraRefPipCard>
 * }} deps
 * @param {import("../../core/types.js").AppState} state
 */
export function syncCameraMirrorOverlays(deps, state) {
  const hasCameraError = Boolean(state.runtime.cameraError);
  const effectiveCameraMirror = deps.viewport.overlayCanvas.classList.contains("is-mirrored");
  deps.photoOverlay.sync({
    ref: state.activeReference,
    overlayStyle: resolveEffectiveCameraOverlayStyle(
      state.activeReference,
      state.settings.overlayStyle
    ),
    overlayOpacity: state.settings.overlayOpacity,
    mirrorRef: state.settings.mirrorRef,
    effectiveCameraMirror,
    hasCameraError,
    overlayTransform: state.overlayTransform
  });
  deps.refPip?.sync({
    ref: state.activeReference,
    showRefPip: Boolean(state.settings.showRefPip),
    hasCameraError,
    mirrorRef: state.settings.mirrorRef,
    effectiveCameraMirror,
    flipX: Boolean(state.overlayTransform?.flipX),
    lang: state.settings.lang
  });
}

/**
 * Синхронизирует DOM экрана Камеры с текущим `AppState`.
 * @param {{
 *   viewport: ReturnType<import("./cameraViewHelpers.js").mountCameraViewport>,
 *   header: ReturnType<import("./cameraViewHelpers.js").mountCameraHeader>,
 *   bottom: ReturnType<import("./cameraViewHelpers.js").mountShutterRow>,
 *   denied: ReturnType<import("./cameraDeniedOverlay.js").mountCameraDeniedOverlay>,
 *   dock: ReturnType<import("./cameraDock.js").createCameraDock>,
 *   photoOverlay: ReturnType<import("../cameraPhotoOverlay.js").createCameraPhotoOverlay>,
 *   guides: ReturnType<import("./cameraGuidesOverlay.js").createCameraGuidesOverlay>,
 *   seriesBar: ReturnType<import("./cameraSeriesBar.js").createCameraSeriesBar>,
 *   captureFx: ReturnType<import("./cameraCaptureFx.js").createCameraCaptureFx>,
 *   topControls: ReturnType<import("./cameraTopControls.js").createCameraTopControls>,
 *   waveB?: ReturnType<import("./cameraWaveBSlot.js").createCameraWaveBSlot>,
 *   hudMentor?: ReturnType<import("./cameraHudMentor.js").createCameraHudMentor> | null,
 *   moreMenu?: ReturnType<import("./cameraHeaderRoleAndPip.js").createCameraMoreMenuController>,
 *   refPip?: ReturnType<import("./cameraHeaderRoleAndPip.js").createCameraRefPipCard>,
 *   syncNoPoseUi: (state: import("../../core/types.js").AppState) => import("../../core/cameraFreeShotLogic.js").CameraNoPoseUiState,
 *   getGestures: () => ReturnType<import("../cameraOverlayGestures.js").createCameraOverlayGestures> | null,
 *   getCameraErrorInfo: () => import("../../core/cameraHudLogic.js").CameraErrorInfo | null,
 *   clearCanvasNow: () => void,
 *   applyHudState: () => void
 * }} deps
 * @param {import("../../core/types.js").AppState} state
 */
export function renderCameraScreenState(deps, state) {
  const {
    viewport,
    header,
    bottom,
    denied,
    dock,
    photoOverlay,
    guides,
    seriesBar,
    captureFx,
    topControls,
    waveB,
    hudMentor,
    moreMenu,
    refPip,
    syncNoPoseUi,
    getGestures,
    getCameraErrorInfo,
    clearCanvasNow,
    applyHudState
  } = deps;
  const r = state.runtime;
  const lang = state.settings.lang;
  const hasCameraError = Boolean(r.cameraError);
  const streamReady = r.cameraReady && !hasCameraError;
  const cameraErrorInfo = getCameraErrorInfo();

  const isSilhouette = isSilhouetteTrackingMode(state.activeReference);
  topControls.syncMirrorControl(state, false);
  syncCameraMirrorOverlays({ viewport, photoOverlay, refPip }, state);
  if (hasCameraError || !state.activeReference) clearCanvasNow();
  topControls.syncTimerCapsule(state.settings.timer, lang);
  topControls.syncFlashCapsule(lang);
  dock.render(state);
  const noPoseUi = syncNoPoseUi(state);
  dock.setHidden(!noPoseUi.showDock);
  getGestures()?.syncHint();
  seriesBar.render(state);
  waveB?.syncFromState(state);
  captureFx.syncGalleryThumb(state.shots, lang);
  if (state.currentScreen === "camera") {
    captureFx.ensureListeners?.();
    hudMentor?.attach();
  }
  if (state.currentScreen !== "camera") {
    dock.close();
    moreMenu?.close();
  }
  if (hasCameraError || state.currentScreen !== "camera" || !state.activeReference) {
    hudMentor?.hide();
  }
  if (hasCameraError || state.currentScreen !== "camera") captureFx.setFocusMode(false);

  bottom.btnShutter.disabled = !streamReady;
  topControls.syncSwitchControl(lang);
  if (waveB) {
    waveB.syncGuidesPitch(state);
  } else {
    guides.sync({
      grid: state.settings.grid,
      horizonLevel: state.settings.horizonLevel,
      aspectRatio: state.settings.aspectRatio,
      hasCameraError,
      isCameraScreen: state.currentScreen === "camera",
      targetPitchDeg: state.activeReference?.targetPitchDeg ?? null,
      facingMode: topControls.getActiveFacingMode?.() || "",
      hidePermissionPill: dock.isOpen() || seriesBar.hasBurstStatus(),
      lang
    });
  }

  denied.overlay.hidden = !hasCameraError;
  denied.mascot.update({ active: hasCameraError && state.currentScreen === "camera" });
  viewport.viewportBox.classList.toggle("is-stream-ready", streamReady);
  viewport.viewportBox.classList.toggle("has-camera-error", hasCameraError);
  if (hasCameraError) {
    const isPermErr = !cameraErrorInfo || cameraErrorInfo.code === "permission";
    denied.title.textContent =
      cameraErrorInfo && cameraErrorInfo.code !== "permission" && cameraErrorInfo.title
        ? cameraErrorInfo.title
        : t("cam.deniedTitle", lang);
    denied.msg.textContent = isPermErr
      ? t("cam.deniedSub", lang)
      : r.cameraError || t("cam.deniedSub", lang);
    if (denied.steps) denied.steps.hidden = !isPermErr;
    denied.btnRetryCam.hidden = cameraErrorInfo ? !cameraErrorInfo.canRetry : false;
  } else if (denied.steps) {
    denied.steps.hidden = true;
  }

  const showSilhouettePill = Boolean(state.activeReference) && isSilhouette && !hasCameraError;
  if (header.silhouettePill) {
    const silLabel = resolvePoseTrackingBadge({ trackingMode: "silhouette" }, lang).cameraPillLabel;
    if (header.silText) header.silText.textContent = silLabel;
    header.silhouettePill.setAttribute?.(
      "aria-label",
      t("cam.silPillAria", lang, { label: silLabel })
    );
    const wasPressed = header.silhouettePill.getAttribute?.("aria-pressed") === "true";
    header.silhouettePill.hidden = !showSilhouettePill;
    header.silhouettePill.classList?.toggle("is-show", showSilhouettePill);
    header.silhouettePill.tabIndex = showSilhouettePill ? 0 : -1;
    header.silhouettePill.setAttribute?.("aria-hidden", String(!showSilhouettePill));
    if (!showSilhouettePill) {
      header.silhouettePill.setAttribute?.("aria-pressed", "false");
      if (wasPressed) hudMentor?.hide();
    }
  }

  const showParkMuted =
    Boolean(state.activeReference) &&
    !isSilhouette &&
    !state.settings.parktronic &&
    !hasCameraError;
  header.parkMuted.classList.toggle("is-show", showParkMuted);
  header.parkMuted.tabIndex = showParkMuted ? 0 : -1;
  header.parkMuted.setAttribute("aria-hidden", String(!showParkMuted));
  applyHudState();
}
