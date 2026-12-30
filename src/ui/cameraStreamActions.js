import {
  formatCameraSwitchFallbackToast,
  resolveConnectCameraPlan,
  resolveSelectCameraPlan
} from "../core/cameraConstraintsLogic.js";
import { classifyCameraError } from "../core/cameraHudLogic.js";
import { resolveActiveCameraFacing, resolveCameraMirrorState } from "../core/cameraMirrorLogic.js";
import {
  formatCameraSwitchError,
  resolveDeviceFacing,
  resolveNextCameraTarget
} from "../core/cameraSwitchLogic.js";
import { resolveCameraFacingFromDefault } from "../core/engineProfileLogic.js";
import { t } from "../core/i18n.js";
import { getMistCopy, resolveCameraMistText } from "../core/mistLoaderLogic.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { recordDiagnosticError } from "../services/diagnosticsService.js";
import { getState, updateRuntime, updateSettings } from "../state/store.js";
import { createCameraDeviceListSync } from "./cameraDeviceListSync.js";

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
  let lastDefaultCamera = getState().settings.defaultCamera;
  let forceDefaultFacingOnConnect = false;
  /** @type {Promise<void> | null} */
  let connectPromise = null;
  let connectingDeviceId = "";
  let openSeq = 0;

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
  /** @param {string} id @param {"user" | "environment" | ""} facing */
  const openStream = (id, facing) => {
    const hdQuality = getState().settings.hdQuality;
    if (adapter) {
      return adapter.start({
        deviceId: id,
        preferredFacingMode: facing,
        hdQuality,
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
    if (mist !== undefined)
      deps.mistLoader?.complete(mist, { readyText: getMistCopy("cameraReady", uiLang()) });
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
    cameraView.setCameraMirrored(getEffectiveMirrorCamera());
    deps.onStreamReady?.({ facingMode: activeFacingMode });
    await deviceSync.refresh(ses, retryDevs);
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
        ? { deviceId: curDeviceId(), facingMode: activeFacingMode }
        : null;
    const mist = deps.mistLoader?.start({
      mode: "camera",
      text: resolveCameraMistText(isSw, target || pref, uiLang())
    });

    const task = (async () => {
      cameraView.setCameraErrorInfo(null);
      const myOpenSeq = ++openSeq;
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
        return void (myOpenSeq === openSeq && stopActiveStream());
      }
      if (res.ok) return void (await applyConnected(res, pref, mySession, mist, !isSw));

      recordDiagnosticError("camera", res.rawError || res.error || "Camera start failed");
      playErrorThud(false);
      deps.mistLoader?.hideImmediate(mist);
      const switchTarget = target || pref || getDefaultFacing();
      if (prevCam) {
        const rbOpenSeq = ++openSeq;
        const rb = await openStream(prevCam.deviceId, prevCam.facingMode).catch(() => null);
        if (!isSessionValid(mySession)) {
          return void (rb?.ok && rbOpenSeq === openSeq && stopActiveStream());
        }
        if (rb?.ok) {
          await applyConnected(rb, prevCam.facingMode, mySession, undefined, false);
          if (rbOpenSeq !== openSeq || !isSessionValid(mySession)) return;
          return void emitErr(
            formatCameraSwitchFallbackToast(switchTarget, Boolean(res.timedOut), uiLang())
          );
        }
      }
      const lang = uiLang();
      const code = res.errorInfo?.code;
      const locInfo =
        lang === "EN" && (res.rawError || code === "insecure" || code === "unsupported")
          ? classifyCameraError(res.rawError, code !== "unsupported", code !== "insecure", lang)
          : res.errorInfo || null;
      const locErr = locInfo?.message || res.error;
      cameraView.setCameraErrorInfo(locInfo);
      updateRuntime({ cameraReady: false, cameraError: locErr });
      cancelPending();
      deps.clearDetectionState();
      cameraView.updateHud(0, t("cam.inactive", lang), 0);
      if (isSw) emitErr(formatCameraSwitchError(switchTarget, locErr, lang));
      else if (res.timedOut && locErr) deps.onToast?.(locErr, { tone: "error" });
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
          canSwitch: deviceSync.getDevices().length >= 2,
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
    cameraView.updateHud(0, t("cam.switching", uiLang()), 0);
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
      if (deviceSync.getDevices().length < 2 && !(await deviceSync.fetchCached(mySession))) return;
      const match = deviceSync
        .getDevices()
        .find((d) => resolveDeviceFacing(d, "", "") === targetFacing);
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
    getActiveFacingMode: getFacingMode,
    isSwitching: () => isSwitchingCamera,
    hasPendingConnect: () => Boolean(connectPromise)
  };
}
