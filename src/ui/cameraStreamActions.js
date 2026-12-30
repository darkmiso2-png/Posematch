import {
  resolveConnectCameraPlan,
  resolveSelectCameraPlan
} from "../core/cameraConstraintsLogic.js";
import { resolveActiveCameraFacing, resolveCameraMirrorState } from "../core/cameraMirrorLogic.js";
import { resolveDeviceFacing, resolveNextCameraTarget } from "../core/cameraSwitchLogic.js";
import { resolveCameraFacingFromDefault } from "../core/engineProfileLogic.js";
import { t } from "../core/i18n.js";
import { getState, updateRuntime, updateSettings } from "../state/store.js";
import { createCameraDeviceListSync } from "./cameraDeviceListSync.js";
import { createCameraStreamConnector } from "./cameraStreamConnect.js";

/**
 * Фабрика управления видеопотоком и переключением камер.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   listDevices?: typeof import("../services/cameraService.js").listVideoDevices,
 *   startStream?: typeof import("../services/cameraService.js").startCameraStream,
 *   stopStream?: typeof import("../services/cameraService.js").stopCameraStream,
 *   isActive: () => boolean, getSessionToken: () => number, deactivate: () => void,
 *   clearDetectionState: () => void,
 *   onCancelBurst?: () => void, onCancelTimer?: () => void,
 *   onStreamReady?: (info: { facingMode: "user" | "environment" | "" }) => void,
 *   onStreamInactive?: () => void,
 *   getInitialViewportBounds?: () => import("../core/cameraAdapterTypes.js").NativeViewportBounds | null,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", durationMs?: number }) => void,
 *   mistLoader?: import("../core/types.js").MistLoaderController | null
 * }} deps
 */
export function createCameraStreamActions(deps) {
  const { cameraView, listDevices, startStream, stopStream } = deps;
  const adapter = deps.cameraAdapter || null;
  /** @type {"user" | "environment" | ""} */
  let activeFacingMode = "";
  let [activeDeviceLabel, liveDeviceId] = ["", ""];
  let isSwitchingCamera = false;
  let trackEndedWhileSwitching = false;
  let lastDefaultCamera = getState().settings.defaultCamera;
  let forceDefaultFacingOnConnect = false;

  const uiLang = () => getState().settings.lang;
  const getDefaultFacing = () => resolveCameraFacingFromDefault(getState().settings.defaultCamera);
  const curDeviceId = () => liveDeviceId || getState().settings.activeDeviceId;
  const isSessionValid = (/** @type {number} */ s) =>
    deps.isActive() && s === deps.getSessionToken() && getState().currentScreen === "camera";
  const emitErr = (/** @type {string} */ msg) =>
    deps.onToast
      ? deps.onToast(msg, { tone: "error", durationMs: 3200 })
      : cameraView.showNotice(msg, "error");
  const cancelPending = () => (deps.onCancelTimer?.(), deps.onCancelBurst?.());

  /**
   * @param {string} id
   * @param {"user" | "environment" | ""} facing
   * @param {number} connectGen
   */
  const openStream = (id, facing, connectGen) => {
    const st = getState();
    const hdQuality = st.settings.hdQuality;
    if (adapter) {
      const viewportBounds = deps.getInitialViewportBounds?.() ?? undefined;
      return adapter.start({
        connectGen,
        deviceId: id,
        preferredFacingMode: facing,
        hdQuality,
        mirrorFrontCamera: st.settings.mirrorFrontCamera,
        ...(viewportBounds ? { viewportBounds } : {}),
        engineProfile: st.settings.engineProfile,
        onTrackEnded: handleTrackEnded
      });
    }
    return startStream
      ? startStream(cameraView.video, id, handleTrackEnded, facing, { hdQuality })
      : Promise.resolve({
          ok: false,
          deviceId: "",
          facingMode: "",
          deviceLabel: "",
          error: t("cam.unavailable", uiLang()),
          errorInfo: null
        });
  };
  const stopActiveStream = () => (adapter ? adapter.stop() : stopStream?.(cameraView.video));
  const listAllDevices = () =>
    adapter ? adapter.listDevices() : listDevices ? listDevices() : Promise.resolve([]);
  const getFacingMode = () => activeFacingMode || adapter?.getFacingMode?.() || "";

  const deviceSync = createCameraDeviceListSync({
    cameraView,
    listDevices: listAllDevices,
    subscribeDeviceChange: adapter ? (cb) => adapter.subscribeDeviceChange(cb) : undefined,
    getSessionToken: deps.getSessionToken,
    isSessionValid,
    getCurDeviceId: curDeviceId,
    getActiveFacingMode: getFacingMode,
    getDefaultFacing,
    isSwitching: () => isSwitchingCamera
  });

  function getEffectiveMirrorCamera() {
    const st = getState();
    return resolveCameraMirrorState({
      facingMode: activeFacingMode,
      deviceId: curDeviceId(),
      deviceLabel: activeDeviceLabel,
      mirrorFrontCamera: st.settings.mirrorFrontCamera
    }).effectiveMirror;
  }

  /**
   * @param {import("../core/cameraConstraintsLogic.js").StartCameraResult} res
   * @param {"user" | "environment" | ""} pref
   * @param {number} ses
   * @param {number | undefined} mist
   * @param {boolean} retryDevs
   */
  async function applyConnected(res, pref, ses, mist, retryDevs) {
    cameraView.setCameraErrorInfo(null);
    updateRuntime({ cameraReady: true, cameraError: null });
    if (mist !== undefined)
      deps.mistLoader?.complete(mist, { readyText: connector.getReadyText() });
    activeDeviceLabel = res.deviceLabel || "";
    activeFacingMode = resolveActiveCameraFacing(
      res.facingMode,
      res.deviceId,
      activeDeviceLabel,
      pref
    );
    if (res.deviceId) liveDeviceId = res.deviceId;
    if (res.deviceId && res.deviceId !== getState().settings.activeDeviceId) {
      updateSettings({ activeDeviceId: res.deviceId });
    }
    const effectiveMirror = getEffectiveMirrorCamera();
    cameraView.setCameraMirrored(effectiveMirror);
    adapter?.setPreviewMirror?.(effectiveMirror);
    deps.onStreamReady?.({ facingMode: activeFacingMode });
    await deviceSync.refresh(ses, retryDevs);
  }

  const connector = createCameraStreamConnector({
    cameraView,
    openStream,
    stopActiveStream,
    isActive: deps.isActive,
    getSessionToken: deps.getSessionToken,
    isSessionValid,
    getDefaultFacing,
    getCurDeviceId: curDeviceId,
    getActiveFacingMode: () => activeFacingMode,
    applyConnected,
    cancelPending,
    clearDetectionState: deps.clearDetectionState,
    onConnectInactive: deps.onStreamInactive,
    emitErr,
    onToast: deps.onToast,
    mistLoader: deps.mistLoader
  });

  function handleTrackEnded() {
    if (!deps.isActive() || getState().currentScreen !== "camera") return;
    if (isSwitchingCamera) {
      trackEndedWhileSwitching = true;
      return;
    }
    cancelPending();
    deps.clearDetectionState();
    deps.onStreamInactive?.();
    if (typeof document !== "undefined" && document.hidden) return void deps.deactivate();
    updateRuntime({ cameraReady: false, cameraError: null });
    void connectCamera();
  }

  /** @param {number} mySession @param {() => Promise<void>} work @param {string} [fallbackFacing] */
  async function runSwitchGuard(mySession, work, fallbackFacing) {
    isSwitchingCamera = true;
    trackEndedWhileSwitching = false;
    cancelPending();
    cameraView.setCameraSwitchState({ isSwitching: true });
    try {
      await work();
    } finally {
      if (mySession === deps.getSessionToken()) {
        const needReconnect = trackEndedWhileSwitching;
        trackEndedWhileSwitching = false;
        isSwitchingCamera = false;
        cameraView.setCameraSwitchState({
          canSwitch: deviceSync.getDevices().length >= 2,
          currentFacing: activeFacingMode || fallbackFacing || getDefaultFacing(),
          isSwitching: false
        });
        if (
          needReconnect &&
          deps.isActive() &&
          getState().currentScreen === "camera" &&
          adapter &&
          !adapter.isStreamReady()
        ) {
          deps.onStreamInactive?.();
          updateRuntime({ cameraReady: false, cameraError: null });
          void connectCamera();
        }
      }
    }
  }

  /** @param {string} id @param {"user" | "environment" | ""} pref @param {"user" | "environment" | ""} target */
  function performHudSwitch(id, pref, target) {
    cameraView.clearNotice();
    deps.clearDetectionState();
    cameraView.updateHud(0, t("cam.switching", uiLang()), 0);
    return connector.runConnect(id, pref, true, target);
  }

  /** @param {string} [explicitDeviceId] */
  function connectCamera(explicitDeviceId) {
    const st = getState();
    const plan = resolveConnectCameraPlan({
      explicitDeviceId,
      settingsActiveDeviceId: st.settings.activeDeviceId,
      defaultCamera: st.settings.defaultCamera,
      lastDefaultCamera,
      forceDefaultFacing: forceDefaultFacingOnConnect,
      activeDeviceLabel,
      activeFacingMode
    });
    if (typeof explicitDeviceId !== "string") {
      forceDefaultFacingOnConnect = false;
      lastDefaultCamera = plan.nextDefaultCamera;
    }
    return connector.runConnect(
      plan.targetDeviceId,
      plan.preferredFacing,
      false,
      plan.preferredFacing
    );
  }

  /** @param {import("../core/types.js").DefaultCameraFacing} nextDefaultCamera */
  async function syncDefaultCamera(nextDefaultCamera) {
    if (nextDefaultCamera === lastDefaultCamera) return;
    lastDefaultCamera = nextDefaultCamera;
    const targetFacing = resolveCameraFacingFromDefault(nextDefaultCamera);
    if (!deps.isActive() || getState().currentScreen !== "camera") {
      return void (forceDefaultFacingOnConnect = true);
    }
    if (isSwitchingCamera || activeFacingMode === targetFacing) return;
    const mySession = deps.getSessionToken();
    const run = async () => {
      if (deviceSync.getDevices().length < 2 && !(await deviceSync.fetchCached(mySession))) return;
      const match = deviceSync
        .getDevices()
        .find((d) => resolveDeviceFacing(d, "", "") === targetFacing);
      deps.clearDetectionState();
      await connector.runConnect(match?.deviceId || "", targetFacing, true, targetFacing);
    };
    await runSwitchGuard(mySession, run, targetFacing);
  }

  /** @param {string} deviceId */
  async function selectCamera(deviceId) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return;
    if (isSwitchingCamera) {
      return void cameraView.setCameraList(
        deviceSync.getDevices(),
        curDeviceId(),
        activeFacingMode
      );
    }
    const { preferredFacing, targetFacing } = resolveSelectCameraPlan(
      deviceSync.getDevices(),
      deviceId,
      activeFacingMode
    );
    const run = () => performHudSwitch(deviceId, preferredFacing, targetFacing);
    await runSwitchGuard(deps.getSessionToken(), run);
  }

  async function switchCamera() {
    if (!deps.isActive() || isSwitchingCamera || getState().currentScreen !== "camera") return;
    const mySession = deps.getSessionToken();
    await runSwitchGuard(mySession, async () => {
      if (deviceSync.getDevices().length < 2 && !(await deviceSync.fetchCached(mySession))) return;
      const target = resolveNextCameraTarget(
        deviceSync.getDevices(),
        curDeviceId(),
        activeFacingMode
      );
      if (target) await performHudSwitch(target.deviceId, target.targetFacing, target.targetFacing);
    });
  }

  function resetSession() {
    deviceSync.clear();
    isSwitchingCamera = false;
    trackEndedWhileSwitching = false;
    connector.reset();
    cameraView.setCameraSwitchState({ isSwitching: false });
  }

  return {
    connectCamera,
    selectCamera,
    switchCamera,
    syncDefaultCamera,
    resetSession,
    getEffectiveMirrorCamera,
    getActiveFacingMode: getFacingMode,
    getConnectGen: connector.getConnectGen,
    noteResumeWhilePending: connector.noteResumeWhilePending,
    isSwitching: () => isSwitchingCamera,
    hasPendingConnect: connector.hasPendingConnect
  };
}
