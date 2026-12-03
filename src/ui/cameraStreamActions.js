import { resolveActiveCameraFacing, resolveCameraMirrorState } from "../core/cameraMirrorLogic.js";
import {
  formatCameraSwitchError,
  resolveDeviceFacing,
  resolveNextCameraTarget
} from "../core/cameraSwitchLogic.js";
import { MIST_COPY, resolveCameraMistText } from "../core/mistLoaderLogic.js";
import { getState, updateRuntime, updateSettings } from "../state/store.js";

/**
 * Фабрика управления видеопотоком и переключением камер.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   listDevices: typeof import("../services/cameraService.js").listVideoDevices,
 *   startStream: typeof import("../services/cameraService.js").startCameraStream,
 *   stopStream: typeof import("../services/cameraService.js").stopCameraStream,
 *   isActive: () => boolean,
 *   getSessionToken: () => number,
 *   deactivate: () => void,
 *   clearDetectionState: () => void,
 *   clearRecorderPending: () => void,
 *   onCancelBurst?: () => void,
 *   onCancelTimer?: () => void,
 *   onStreamReady?: (info: { facingMode: "user" | "environment" | "" }) => void,
 *   mistLoader?: import("../core/types.js").MistLoaderController | null
 * }} deps
 */
export function createCameraStreamActions(deps) {
  const { cameraView, listDevices, startStream, stopStream } = deps;

  /** @type {"user" | "environment" | ""} */
  let activeFacingMode = "";
  let activeDeviceLabel = "";
  let isSwitchingCamera = false;
  /** @type {MediaDeviceInfo[]} */
  let cachedDevices = [];
  /** @type {Promise<void> | null} */
  let connectPromise = null;
  let connectingDeviceId = "";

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
    deps.onCancelTimer?.();
    deps.onCancelBurst?.();
    deps.clearDetectionState();
    if (typeof document !== "undefined" && document.hidden) {
      deps.deactivate();
      return;
    }
    updateRuntime({ cameraReady: false, cameraError: null });
    void connectCamera();
  }

  /**
   * @param {string} deviceId
   * @param {"user" | "environment" | ""} preferredFacingMode
   * @param {boolean} isSwitch
   * @param {"user" | "environment" | ""} targetFacing
   */
  function runConnect(deviceId, preferredFacingMode, isSwitch, targetFacing) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return Promise.resolve();
    if (!isSwitch && connectPromise && deviceId === connectingDeviceId) return connectPromise;
    connectingDeviceId = deviceId;
    const mySession = deps.getSessionToken();
    const mistToken = deps.mistLoader?.start({
      mode: "camera",
      text: resolveCameraMistText(isSwitch, targetFacing || preferredFacingMode)
    });

    const task = (async () => {
      cameraView.setCameraErrorInfo(null);
      /** @type {Awaited<ReturnType<typeof startStream>>} */
      let res;
      try {
        res = await startStream(cameraView.video, deviceId, handleTrackEnded, preferredFacingMode, {
          hdQuality: getState().settings.hdQuality
        });
      } catch (err) {
        deps.mistLoader?.hideImmediate(mistToken);
        throw err;
      }
      if (res.aborted) {
        deps.mistLoader?.hideImmediate(mistToken);
        return;
      }
      if (
        !deps.isActive() ||
        mySession !== deps.getSessionToken() ||
        getState().currentScreen !== "camera"
      ) {
        deps.mistLoader?.hideImmediate(mistToken);
        stopStream(cameraView.video);
        return;
      }

      cameraView.setCameraErrorInfo(res.errorInfo || null);
      updateRuntime({ cameraReady: res.ok, cameraError: res.error });

      if (res.ok) {
        if (mistToken !== undefined) {
          deps.mistLoader?.complete(mistToken, { readyText: MIST_COPY.cameraReady });
        }
        activeDeviceLabel = res.deviceLabel || "";
        activeFacingMode = resolveActiveCameraFacing(
          res.facingMode,
          res.deviceId,
          activeDeviceLabel,
          preferredFacingMode
        );

        if (res.deviceId && res.deviceId !== getState().settings.activeDeviceId) {
          updateSettings({ activeDeviceId: res.deviceId });
        }
        cameraView.setCameraMirrored(getEffectiveMirrorCamera());
        deps.onStreamReady?.({ facingMode: activeFacingMode });

        const cams = await listDevices().catch(() => cachedDevices);
        if (
          !deps.isActive() ||
          mySession !== deps.getSessionToken() ||
          getState().currentScreen !== "camera"
        ) {
          return;
        }
        cachedDevices = cams;
        cameraView.setCameraList(cams, getState().settings.activeDeviceId, activeFacingMode);
        cameraView.setCameraSwitchState({
          canSwitch: cams.length >= 2,
          currentFacing: activeFacingMode || "user",
          isSwitching: isSwitchingCamera
        });
      } else {
        deps.mistLoader?.hideImmediate(mistToken);
        deps.onCancelTimer?.();
        deps.onCancelBurst?.();
        deps.clearRecorderPending();
        deps.clearDetectionState();
        cameraView.updateHud(0, "Камера не активна", 0);
        if (isSwitch) {
          cameraView.showNotice(
            formatCameraSwitchError(targetFacing || preferredFacingMode || "user", res.error),
            "error"
          );
        }
      }
    })().finally(() => {
      if (connectPromise === task) {
        connectPromise = null;
        connectingDeviceId = "";
      }
    });

    connectPromise = task;
    return task;
  }

  /** @param {string} [deviceId] */
  function connectCamera(deviceId = getState().settings.activeDeviceId) {
    return runConnect(deviceId, "", false, "");
  }

  /** @param {string} deviceId */
  async function selectCamera(deviceId) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return;
    if (isSwitchingCamera) {
      cameraView.setCameraList(cachedDevices, getState().settings.activeDeviceId, activeFacingMode);
      return;
    }

    const mySession = deps.getSessionToken();
    const selectedDev = cachedDevices.find((d) => d.deviceId === deviceId);
    const preferredFacing = resolveDeviceFacing(selectedDev, "", "") || "";
    const targetFacing =
      preferredFacing || (activeFacingMode === "environment" ? "user" : "environment");

    isSwitchingCamera = true;
    deps.onCancelTimer?.();
    deps.onCancelBurst?.();
    cameraView.setCameraSwitchState({ isSwitching: true });
    cameraView.clearNotice();
    deps.clearDetectionState();
    cameraView.updateHud(0, "Переключение камеры...", 0);

    try {
      await runConnect(deviceId, preferredFacing, true, targetFacing);
    } finally {
      if (mySession === deps.getSessionToken()) {
        isSwitchingCamera = false;
        cameraView.setCameraSwitchState({
          canSwitch: cachedDevices.length >= 2,
          currentFacing: activeFacingMode || "user",
          isSwitching: false
        });
      }
    }
  }

  async function switchCamera() {
    if (!deps.isActive() || isSwitchingCamera || getState().currentScreen !== "camera") return;
    const mySession = deps.getSessionToken();
    isSwitchingCamera = true;
    deps.onCancelTimer?.();
    deps.onCancelBurst?.();
    cameraView.setCameraSwitchState({ isSwitching: true });

    try {
      if (cachedDevices.length < 2) {
        const fresh = await listDevices().catch(() => cachedDevices);
        if (
          !deps.isActive() ||
          mySession !== deps.getSessionToken() ||
          getState().currentScreen !== "camera"
        ) {
          return;
        }
        cachedDevices = fresh;
      }

      const target = resolveNextCameraTarget(
        cachedDevices,
        getState().settings.activeDeviceId,
        activeFacingMode
      );
      if (!target) return;

      cameraView.clearNotice();
      deps.clearDetectionState();
      cameraView.updateHud(0, "Переключение камеры...", 0);
      await runConnect(target.deviceId, target.targetFacing, true, target.targetFacing);
    } finally {
      if (mySession === deps.getSessionToken()) {
        isSwitchingCamera = false;
        cameraView.setCameraSwitchState({
          canSwitch: cachedDevices.length >= 2,
          currentFacing: activeFacingMode || "user",
          isSwitching: false
        });
      }
    }
  }

  function resetSession() {
    isSwitchingCamera = false;
    connectPromise = null;
    connectingDeviceId = "";
    cameraView.setCameraSwitchState({ isSwitching: false });
  }

  return {
    connectCamera,
    selectCamera,
    switchCamera,
    resetSession,
    getEffectiveMirrorCamera,
    getActiveFacingMode: () => activeFacingMode,
    isSwitching: () => isSwitchingCamera,
    hasPendingConnect: () => Boolean(connectPromise)
  };
}
