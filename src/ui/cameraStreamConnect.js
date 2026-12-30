/**
 * Оркестратор подключения видеопотока, единого поколения `connectGen` (`openSeq`)
 * и отката при переключении камер (вынесено из `src/ui/cameraStreamActions.js` в Pre-Echelon Шага 4).
 */
import { formatCameraSwitchFallbackToast } from "../core/cameraConstraintsLogic.js";
import { classifyCameraError } from "../core/cameraHudLogic.js";
import { formatCameraSwitchError } from "../core/cameraSwitchLogic.js";
import { t } from "../core/i18n.js";
import { getMistCopy, resolveCameraMistText } from "../core/mistLoaderLogic.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { recordDiagnosticError } from "../services/diagnosticsService.js";
import { getState, updateRuntime } from "../state/store.js";

/**
 * @typedef {Object} CameraStreamConnectDeps
 * @property {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @property {(id: string, facing: "user" | "environment" | "", connectGen: number) => Promise<import("../core/cameraConstraintsLogic.js").StartCameraResult>} openStream
 * @property {() => void} stopActiveStream
 * @property {() => boolean} isActive
 * @property {() => number} getSessionToken
 * @property {(ses: number) => boolean} isSessionValid
 * @property {() => "user" | "environment"} getDefaultFacing
 * @property {() => string} getCurDeviceId
 * @property {() => "user" | "environment" | ""} getActiveFacingMode
 * @property {(res: import("../core/cameraConstraintsLogic.js").StartCameraResult, pref: "user" | "environment" | "", ses: number, mist: number | undefined, retryDevs: boolean) => Promise<void>} applyConnected
 * @property {() => void} cancelPending
 * @property {() => void} clearDetectionState
 * @property {() => void} [onConnectInactive]
 * @property {(msg: string) => void} emitErr
 * @property {(text: string, opts?: { tone?: "default" | "error", durationMs?: number }) => void} [onToast]
 * @property {import("../core/types.js").MistLoaderController | null} [mistLoader]
 */

/** @param {CameraStreamConnectDeps} deps */
export function createCameraStreamConnector(deps) {
  /** @type {Promise<void> | null} */
  let connectPromise = null;
  let connectingDeviceId = "";
  let connectSeq = 0;
  let openSeq = 0;
  let retryAbortedOnce = false;

  const uiLang = () => getState().settings.lang;
  const clearInFlight = (/** @type {number} */ seq) => {
    if (connectSeq === seq) {
      connectPromise = null;
      connectingDeviceId = "";
    }
  };

  /**
   * @param {string} id
   * @param {"user" | "environment" | ""} pref
   * @param {boolean} isSw
   * @param {"user" | "environment" | ""} target
   */
  function runConnect(id, pref, isSw, target) {
    if (!deps.isActive() || getState().currentScreen !== "camera") return Promise.resolve();
    if (!isSw && connectPromise && id === connectingDeviceId) return connectPromise;
    connectingDeviceId = id;
    const mySession = deps.getSessionToken();
    const prevCam =
      isSw && getState().runtime.cameraReady
        ? { deviceId: deps.getCurDeviceId(), facingMode: deps.getActiveFacingMode() }
        : null;
    const mist = deps.mistLoader?.start({
      mode: "camera",
      text: resolveCameraMistText(isSw, target || pref, uiLang())
    });

    const myOpenSeq = ++openSeq;
    connectSeq = myOpenSeq;
    const task = (async () => {
      deps.cameraView.setCameraErrorInfo(null);
      /** @type {import("../core/cameraConstraintsLogic.js").StartCameraResult} */
      let res;
      try {
        res = await deps.openStream(id, pref, myOpenSeq);
      } catch (err) {
        recordDiagnosticError("camera", err);
        playErrorThud(false);
        deps.mistLoader?.hideImmediate(mist);
        throw err;
      }
      if (myOpenSeq !== openSeq || !deps.isSessionValid(mySession)) {
        deps.mistLoader?.hideImmediate(mist);
        return void (!res.aborted && myOpenSeq === openSeq && deps.stopActiveStream());
      }
      if (res.aborted) {
        clearInFlight(myOpenSeq);
        deps.onConnectInactive?.();
        deps.mistLoader?.hideImmediate(mist);
        if (retryAbortedOnce) {
          retryAbortedOnce = false;
          queueMicrotask(() => {
            if (deps.isSessionValid(mySession) && !connectPromise) {
              void runConnect(id, pref, isSw, target);
            }
          });
        }
        return;
      }
      if (res.ok) {
        retryAbortedOnce = false;
        clearInFlight(myOpenSeq);
        await deps.applyConnected(res, pref, mySession, mist, !isSw);
        return;
      }

      recordDiagnosticError("camera", res.rawError || res.error || "Camera start failed");
      playErrorThud(false);
      deps.mistLoader?.hideImmediate(mist);
      const switchTarget = target || pref || deps.getDefaultFacing();
      if (prevCam) {
        const rbOpenSeq = ++openSeq;
        const rb = await deps
          .openStream(prevCam.deviceId, prevCam.facingMode, rbOpenSeq)
          .catch(() => null);
        if (rbOpenSeq !== openSeq || !deps.isSessionValid(mySession)) {
          return void (rb?.ok && rbOpenSeq === openSeq && deps.stopActiveStream());
        }
        if (rb?.aborted) {
          clearInFlight(myOpenSeq);
          deps.onConnectInactive?.();
          if (retryAbortedOnce) {
            retryAbortedOnce = false;
            queueMicrotask(() => {
              if (deps.isSessionValid(mySession) && !connectPromise) {
                void runConnect(prevCam.deviceId, prevCam.facingMode, false, prevCam.facingMode);
              }
            });
          }
          return;
        }
        if (rb?.ok) {
          retryAbortedOnce = false;
          clearInFlight(myOpenSeq);
          await deps.applyConnected(rb, prevCam.facingMode, mySession, undefined, false);
          if (rbOpenSeq !== openSeq || !deps.isSessionValid(mySession)) return;
          return void deps.emitErr(
            formatCameraSwitchFallbackToast(switchTarget, Boolean(res.timedOut), uiLang())
          );
        }
      }
      retryAbortedOnce = false;
      const lang = uiLang();
      const code = res.errorInfo?.code;
      const locInfo =
        lang === "EN" && (res.rawError || code === "insecure" || code === "unsupported")
          ? classifyCameraError(res.rawError, code !== "unsupported", code !== "insecure", lang)
          : res.errorInfo || null;
      const locErr = locInfo?.message || res.error;
      deps.cameraView.setCameraErrorInfo(locInfo);
      deps.onConnectInactive?.();
      updateRuntime({ cameraReady: false, cameraError: locErr });
      deps.cancelPending();
      deps.clearDetectionState();
      deps.cameraView.updateHud(0, t("cam.inactive", lang), 0);
      if (isSw) deps.emitErr(formatCameraSwitchError(switchTarget, locErr, lang));
      else if (res.timedOut && locErr) deps.onToast?.(locErr, { tone: "error" });
    })().finally(() => {
      clearInFlight(myOpenSeq);
    });
    connectPromise = task;
    return task;
  }

  function reset() {
    openSeq += 1;
    connectPromise = null;
    connectingDeviceId = "";
    retryAbortedOnce = false;
  }

  return {
    runConnect,
    reset,
    noteResumeWhilePending: () => {
      if (connectPromise) retryAbortedOnce = true;
    },
    getConnectGen: () => openSeq,
    hasPendingConnect: () => Boolean(connectPromise),
    getReadyText: () => getMistCopy("cameraReady", uiLang())
  };
}
