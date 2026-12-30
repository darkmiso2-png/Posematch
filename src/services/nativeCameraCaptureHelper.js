/**
 * Помощник захвата нативного снимка (`PozyNativeCamera.captureShot`, Шаг 4 v1.5):
 * аппаратная vs экранная вспышка (вкл. `auto` в профиле `basic`), защита `connectGen`
 * и гарантированная очистка `nativeFilePath` при срыве сессии или пустом `convertFileSrc`.
 */
import { convertNativeFileSrc } from "./capacitorRuntime.js";
import { cleanupNativeShotFile } from "./nativeMediaBridge.js";

const [FLASH_MS, DARK_LUMA] = [180, 46];

const asFlash = (/** @type {unknown} */ v) =>
  v === "hardware" || v === "torch" || v === "screen" ? v : "none";

const safe = (/** @type {(() => void) | undefined} */ fn) => {
  try {
    fn?.();
  } catch {}
};

/** @param {any} l */
const isDark = (l) =>
  Boolean(
    l?.valid &&
    (l.status === "too_dark" || l.rawStatus === "too_dark" || l.metrics.globalLuma < DARK_LUMA)
  );

/**
 * Выполняет нативный захват кадра через `PozyNativeCamera.captureShot`.
 * @param {{
 *   plugin: import("./capacitorRuntime.js").PozyNativeCameraPlugin | null,
 *   opts: import("../core/cameraAdapterTypes.js").CameraCaptureShotOptions,
 *   activeGen: number,
 *   flashState: import("../core/diagnosticsLogic.js").FlashDiagnosticsInfo,
 *   lastLight: any,
 *   rawLightMetrics: { globalLuma: number } | null,
 *   isCaptureBad: (connectGen: number, isStreamReady?: () => boolean) => boolean
 * }} ctx
 */
export async function captureNativeShot(ctx) {
  const { plugin, opts, activeGen, flashState, lastLight, rawLightMetrics, isCaptureBad } = ctx;
  if (!plugin?.captureShot) return null;
  const connectGen = opts.connectGen && opts.connectGen > 0 ? opts.connectGen : activeGen;
  const facingMode = opts.facingMode || flashState.facingMode;
  const flashMode = opts.flashMode || "off";
  const skip = Boolean(opts.skipFlash);
  const knownLight = opts.lightAnalysis ?? lastLight;
  const dark =
    isDark(knownLight) ||
    Boolean(!knownLight && rawLightMetrics && rawLightMetrics.globalLuma < DARK_LUMA);
  const wantFlash = !skip && (flashMode === "on" || (flashMode === "auto" && dark));
  const useScr = wantFlash && (facingMode === "user" || !flashState.torchSupported);
  const waitMs = Number.isFinite(opts.delayMs) ? Math.max(0, Number(opts.delayMs)) : FLASH_MS;
  const skipFlash = skip || useScr;

  if (!skip) flashState.lastFlashMode = flashMode;
  if (useScr) {
    flashState.lastFlashMethod = "screen";
    safe(() => opts.setScreenFlash?.(true));
  }
  try {
    if (useScr && waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
      if (isCaptureBad(connectGen, opts.isStreamReady)) return null;
    }
    const mirrorCamera = Boolean(opts.mirrorCamera);
    const aspectRatio = String(opts.aspectRatio || "full");
    const res = await plugin.captureShot({
      connectGen,
      mirrorCamera,
      aspectRatio,
      flashMode,
      facingMode,
      skipFlash
    });
    if (!res?.ok) return null;
    const bad = isCaptureBad(connectGen, opts.isStreamReady);
    const imageUrl = !bad && res.fileUri ? convertNativeFileSrc(res.fileUri) : "";
    if (bad || !imageUrl) {
      cleanupNativeShotFile(res.nativeFilePath);
      return null;
    }
    if (!skipFlash) flashState.lastFlashMethod = asFlash(res.flashMethod);
    return {
      imageBlob: null,
      imageUrl,
      nativeFilePath: res.nativeFilePath || "",
      frameCropRect: res.frameCropRect ?? null
    };
  } catch {
    return null;
  } finally {
    if (useScr) safe(() => opts.setScreenFlash?.(false));
  }
}
