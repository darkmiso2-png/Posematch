import {
  CAMERA_DEVICE_REFRESH_DELAY_MS,
  formatCameraSwitchFallbackToast,
  resolveConnectCameraPlan,
  resolveSelectCameraPlan
} from "../core/cameraConstraintsLogic.js";
import { resolveActiveCameraFacing, resolveCameraMirrorState } from "../core/cameraMirrorLogic.js";
import {
  formatCameraSwitchError,
  resolveDeviceFacing,
  resolveNextCameraTarget
} from "../core/cameraSwitchLogic.js";
import { resolveCameraFacingFromDefault } from "../core/engineProfileLogic.js";
import { MIST_COPY, resolveCameraMistText } from "../core/mistLoaderLogic.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { recordDiagnosticError } from "../services/diagnosticsService.js";
import { getState, updateRuntime, updateSettings } from "../state/store.js";

/**
 * Фабрика управления видеопотоком и переключением камер.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   listDevices: typeof import("../services/cameraService.js").listVideoDevices,
 *   startStream: typeof import("../services/cameraService.js").startCameraStream,
 *   stopStream: typeof import("../services/cameraService.js").stopCameraStream,
 *   isActive: () => boolean, getSessionToken: () => number, deactivate: () => void,
 *   clearDetectionState: () => void, clearRecorderPending: () => void,
 *   onCancelBurst?: () => void, onCancelTimer?: () => void,
 *   onStreamReady?: (info: { facingMode: "user" | "environment" | "" }) => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", durationMs?: number }) => void,
 *   mistLoader?: import("../core/types.js").MistLoaderController | null
 * }} deps
 */
export function createCameraStreamActions(deps) {
  const { cameraView, listDevices, startStream, stopStream } = deps;
  /** @type {"user" | "environment" | ""} */
  let activeFacingMode = "";
  let activeDeviceLabel = "";
  let isSwitchingCamera = false;
  let lastDefaultCamera = getState().settings.defaultCamera;
  let forceDefaultFacingOnConnect = false;
  /** @type {MediaDeviceInfo[]} */
  let cachedDevices = [];
  /** @type {Promise<void> | null} */
  let connectPromise = null;
  let connectingDeviceId = "";
  /** @type {ReturnType<typeof setTimeout> | null} */
  let deviceRefreshTimer = null;
  /** @type {(() => void) | null} */
  let cleanupDeviceChange = null;

  const getDefaultFacing = () => resolveCameraFacingFromDefault(getState().settings.defaultCamera);
  const isSessionValid = (/** @type {number} */ s) =>
    deps.isActive() && s === deps.getSessionToken() && getState().currentScreen === "camera";
  const emitErr = (/** @type {string} */ msg) =>
    deps.onToast
      ? deps.onToast(msg, { tone: "error", durationMs: 3200 })
      : cameraView.showNotice(msg, "error");
  const cancelPending = () => (deps.onCancelTimer?.(), deps.onCancelBurst?.());
  const openStream = (
    /** @type {string} */ id,
    /** @type {"user" | "environment" | ""} */ facing
  ) =>
    startStream(cameraView.video, id, handleTrackEnded, facing, {
      hdQuality: getState().settings.hdQuality
    });

  function clearDeviceRefresh() {
    if (deviceRefreshTimer !== null) clearTimeout(deviceRefreshTimer);
    deviceRefreshTimer = null;
    cleanupDeviceChange?.();
    cleanupDeviceChange = null;
  }

  /** @param {MediaDeviceInfo[]} cams */
  function applyDeviceList(cams) {
    cachedDevices = cams;
    cameraView.setCameraList(cams, getState().settings.activeDeviceId, activeFacingMode);
    cameraView.setCameraSwitchState({
      canSwitch: cams.length >= 2,
      currentFacing: activeFacingMode || getDefaultFacing(),
      isSwitching: isSwitchingCamera
    });
  }

  /** @param {number} mySession @param {boolean} allowRetry */
  async function refreshCameraDevices(mySession, allowRetry) {
    const cams = await listDevices().catch(() => cachedDevices);
    if (!isSessionValid(mySession)) return;
    applyDeviceList(cams);
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
    if (!cleanupDeviceChange && media?.addEventListener) {
      const onChange = () => {
        const t = deps.getSessionToken();
        if (isSessionValid(t)) void refreshCameraDevices(t, false);
      };
      media.addEventListener("devicechange", onChange);
      cleanupDeviceChange = () => media.removeEventListener?.("devicechange", onChange);
    }
    if (!allowRetry || cams.length >= 2) return;
    if (deviceRefreshTimer !== null) clearTimeout(deviceRefreshTimer);
    deviceRefreshTimer = setTimeout(async () => {
      deviceRefreshTimer = null;
      if (!isSessionValid(mySession)) return;
      const fresh = await listDevices().catch(() => cachedDevices);
      if (!isSessionValid(mySession)) return;
      if (fresh.length >= 2 || fresh.length !== cachedDevices.length) applyDeviceList(fresh);
    }, CAMERA_DEVICE_REFRESH_DELAY_MS);
  }

  /** @param {number} mySession @returns {Promise<boolean>} */
  async function fetchCachedDevices(mySession) {
    const fresh = await listDevices().catch(() => cachedDevices);
    if (!isSessionValid(mySession)) return false;
    cachedDevices = fresh;
    return true;
  }

  function getEffectiveMirrorCamera() {
    const st = getState();
    return resolveCameraMirrorState({
      facingMode: activeFacingMode,
      deviceId: st.settings.activeDeviceId,
      deviceLabel: activeDeviceLabel,
      mirrorFrontCamera: st.settings.mirrorFrontCamera
    }).effectiveMirror;
  }

  function handleTrackEnded() {
    if (!deps.isActive() || isSwitchingCamera || getState().currentScreen !== "camera") return;
    cancelPending();
    deps.clearDetectionState();
    if (typeof document !== "undefined" && document.hidden) return void deps.deactivate();
    updateRuntime({ cameraReady: false, cameraError: null });
    void connectCamera();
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
    if (mist !== undefined) deps.mistLoader?.complete(mist, { readyText: MIST_COPY.cameraReady });
    activeDeviceLabel = res.deviceLabel || "";
    activeFacingMode = resolveActiveCameraFacing(
      res.facingMode,
      res.deviceId,
      activeDeviceLabel,
      pref
    );
    if (res.deviceId && res.deviceId !== getState().settings.activeDeviceId) {
      updateSettings({ activeDeviceId: res.deviceId });
    }
    cameraView.setCameraMirrored(getEffectiveMirrorCamera());
    deps.onStreamReady?.({ facingMode: activeFacingMode });
    await refreshCameraDevices(ses, retryDevs);
  }

  /**
   * @param {string} id @param {"user" | "environment" | ""} pref
   * @param {boolean} isSw @param {"user" | "environment" | ""} target
   */
  function runConnect(id, pref, isSw, target) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return Promise.resolve();
    if (!isSw && connectPromise && id === connectingDeviceId) return connectPromise;
    connectingDeviceId = id;
    const mySession = deps.getSessionToken();
    const prevCam =
      isSw && getState().runtime.cameraReady
        ? { deviceId: getState().settings.activeDeviceId, facingMode: activeFacingMode }
        : null;
    const mist = deps.mistLoader?.start({
      mode: "camera",
      text: resolveCameraMistText(isSw, target || pref)
    });

    const task = (async () => {
      cameraView.setCameraErrorInfo(null);
      /** @type {import("../core/cameraConstraintsLogic.js").StartCameraResult} */
      let res;
      try {
        res = await openStream(id, pref);
      } catch (err) {
        recordDiagnosticError("camera", err);
        playErrorThud(false);
        deps.mistLoader?.hideImmediate(mist);
        throw err;
      }
      if (res.aborted) return void deps.mistLoader?.hideImmediate(mist);
      if (!isSessionValid(mySession)) {
        deps.mistLoader?.hideImmediate(mist);
        return void stopStream(cameraView.video);
      }
      if (res.ok) return void (await applyConnected(res, pref, mySession, mist, !isSw));

      recordDiagnosticError("camera", res.rawError || res.error || "Camera start failed");
      playErrorThud(false);
      deps.mistLoader?.hideImmediate(mist);
      const switchTarget = target || pref || getDefaultFacing();
      if (prevCam) {
        const rb = await openStream(prevCam.deviceId, prevCam.facingMode).catch(() => null);
        if (!isSessionValid(mySession)) return void (rb?.ok && stopStream(cameraView.video));
        if (rb?.ok) {
          await applyConnected(rb, prevCam.facingMode, mySession, undefined, false);
          return void emitErr(formatCameraSwitchFallbackToast(switchTarget, Boolean(res.timedOut)));
        }
      }
      cameraView.setCameraErrorInfo(res.errorInfo || null);
      updateRuntime({ cameraReady: false, cameraError: res.error });
      cancelPending();
      deps.clearRecorderPending();
      deps.clearDetectionState();
      cameraView.updateHud(0, "Камера не активна", 0);
      if (isSw) emitErr(formatCameraSwitchError(switchTarget, res.error));
      else if (res.timedOut && res.error) deps.onToast?.(res.error, { tone: "error" });
    })().finally(() => {
      if (connectPromise === task) {
        connectPromise = null;
        connectingDeviceId = "";
      }
    });
    connectPromise = task;
    return task;
  }

  /** @param {number} mySession @param {() => Promise<void>} work @param {string} [fallbackFacing] */
  async function runSwitchGuard(mySession, work, fallbackFacing) {
    isSwitchingCamera = true;
    cancelPending();
    cameraView.setCameraSwitchState({ isSwitching: true });
    try {
      await work();
    } finally {
      if (mySession === deps.getSessionToken()) {
        isSwitchingCamera = false;
        cameraView.setCameraSwitchState({
          canSwitch: cachedDevices.length >= 2,
          currentFacing: activeFacingMode || fallbackFacing || getDefaultFacing(),
          isSwitching: false
        });
      }
    }
  }

  /** @param {string} id @param {"user" | "environment" | ""} pref @param {"user" | "environment" | ""} target */
  function performHudSwitch(id, pref, target) {
    cameraView.clearNotice();
    deps.clearDetectionState();
    cameraView.updateHud(0, "Переключение камеры...", 0);
    return runConnect(id, pref, true, target);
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
    return runConnect(plan.targetDeviceId, plan.preferredFacing, false, plan.preferredFacing);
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
      if (cachedDevices.length < 2 && !(await fetchCachedDevices(mySession))) return;
      const match = cachedDevices.find((d) => resolveDeviceFacing(d, "", "") === targetFacing);
      deps.clearDetectionState();
      await runConnect(match?.deviceId || "", targetFacing, true, targetFacing);
    };
    await runSwitchGuard(mySession, run, targetFacing);
  }

  /** @param {string} deviceId */
  async function selectCamera(deviceId) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return;
    if (isSwitchingCamera) {
      return void cameraView.setCameraList(
        cachedDevices,
        getState().settings.activeDeviceId,
        activeFacingMode
      );
    }
    const { preferredFacing, targetFacing } = resolveSelectCameraPlan(
      cachedDevices,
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
      if (cachedDevices.length < 2 && !(await fetchCachedDevices(mySession))) return;
      const target = resolveNextCameraTarget(
        cachedDevices,
        getState().settings.activeDeviceId,
        activeFacingMode
      );
      if (target) await performHudSwitch(target.deviceId, target.targetFacing, target.targetFacing);
    });
  }

  function resetSession() {
    clearDeviceRefresh();
    isSwitchingCamera = false;
    connectPromise = null;
    connectingDeviceId = "";
    cameraView.setCameraSwitchState({ isSwitching: false });
  }

  return {
    connectCamera,
    selectCamera,
    switchCamera,
    syncDefaultCamera,
    resetSession,
    getEffectiveMirrorCamera,
    getActiveFacingMode: () => activeFacingMode,
    isSwitching: () => isSwitchingCamera,
    hasPendingConnect: () => Boolean(connectPromise)
  };
}
