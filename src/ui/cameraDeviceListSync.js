import { CAMERA_DEVICE_REFRESH_DELAY_MS } from "../core/cameraConstraintsLogic.js";

/**
 * Управляет кэшем списка видеоустройств, повторным опросом и подпиской `devicechange`.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   listDevices: () => Promise<MediaDeviceInfo[]>,
 *   subscribeDeviceChange?: (cb: () => void) => () => void,
 *   getSessionToken: () => number,
 *   isSessionValid: (session: number) => boolean,
 *   getCurDeviceId: () => string,
 *   getActiveFacingMode: () => "user" | "environment" | "",
 *   getDefaultFacing: () => "user" | "environment",
 *   isSwitching: () => boolean
 * }} deps
 */
export function createCameraDeviceListSync(deps) {
  /** @type {MediaDeviceInfo[]} */
  let cachedDevices = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let deviceRefreshTimer = null;
  /** @type {(() => void) | null} */
  let cleanupDeviceChange = null;

  function clear() {
    if (deviceRefreshTimer !== null) clearTimeout(deviceRefreshTimer);
    deviceRefreshTimer = null;
    cleanupDeviceChange?.();
    cleanupDeviceChange = null;
  }

  /** @param {MediaDeviceInfo[]} cams */
  function applyDeviceList(cams) {
    cachedDevices = cams;
    const facing = deps.getActiveFacingMode();
    deps.cameraView.setCameraList(cams, deps.getCurDeviceId(), facing);
    deps.cameraView.setCameraSwitchState({
      canSwitch: cams.length >= 2,
      currentFacing: facing || deps.getDefaultFacing(),
      isSwitching: deps.isSwitching()
    });
  }

  /** @param {number} mySession @param {boolean} allowRetry */
  async function refresh(mySession, allowRetry) {
    const cams = await deps.listDevices().catch(() => cachedDevices);
    if (!deps.isSessionValid(mySession)) return;
    applyDeviceList(cams);

    if (!cleanupDeviceChange) {
      const onChange = () => {
        const t = deps.getSessionToken();
        if (deps.isSessionValid(t)) void refresh(t, false);
      };
      if (deps.subscribeDeviceChange) {
        const unsub = deps.subscribeDeviceChange(onChange);
        cleanupDeviceChange = typeof unsub === "function" ? unsub : null;
      } else {
        const media = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
        if (media?.addEventListener) {
          media.addEventListener("devicechange", onChange);
          cleanupDeviceChange = () => media.removeEventListener?.("devicechange", onChange);
        }
      }
    }

    if (!allowRetry || cams.length >= 2) return;
    if (deviceRefreshTimer !== null) clearTimeout(deviceRefreshTimer);
    deviceRefreshTimer = setTimeout(async () => {
      deviceRefreshTimer = null;
      if (!deps.isSessionValid(mySession)) return;
      const fresh = await deps.listDevices().catch(() => cachedDevices);
      if (!deps.isSessionValid(mySession)) return;
      if (fresh.length >= 2 || fresh.length !== cachedDevices.length) applyDeviceList(fresh);
    }, CAMERA_DEVICE_REFRESH_DELAY_MS);
  }

  /** @param {number} mySession @returns {Promise<boolean>} */
  async function fetchCached(mySession) {
    const fresh = await deps.listDevices().catch(() => cachedDevices);
    if (!deps.isSessionValid(mySession)) return false;
    cachedDevices = fresh;
    return true;
  }

  return {
    getDevices: () => cachedDevices,
    applyDeviceList,
    refresh,
    fetchCached,
    clear
  };
}
