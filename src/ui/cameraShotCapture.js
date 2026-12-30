import { buildCapturedShotRecord } from "../core/cameraFramePipeline.js";
import { AudioFX } from "../services/audioFx.js";
import { playBurstTick } from "../services/audioFxBasket2.js";
import { withCaptureFlash } from "../services/cameraFlashService.js";
import { Haptics } from "../services/hapticsService.js";
import { captureVideoFrameBlob, revokeShotObjectUrl } from "../services/shotMediaService.js";
import { addCapturedShot, getState } from "../state/store.js";

/**
 * @typedef {Object} ShotFlashContext
 * @property {import("../core/types.js").FlashMode} [flashMode]
 * @property {"user" | "environment" | ""} [facingMode]
 * @property {MediaStreamTrack | null} [track]
 * @property {import("../core/engineTypes.js").FrameLightAnalysisResult | null} [lightAnalysis]
 * @property {number} [delayMs]
 * @property {boolean} [skipFlash]
 * @property {() => boolean} [isStreamReady]
 *
 * @typedef {Object} ShotCaptureMeta
 * @property {import("../core/runtimeTypes.js").BurstMetaInput | null} [burstMeta]
 * @property {(shot: import("../core/types.js").CapturedShot) => void} [onShotRecord]
 *
 * @typedef {Object} CameraShotCaptureOptions
 * @property {import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null} [cameraAdapter]
 * @property {() => import("../core/types.js").FlashMode} [getFlashMode]
 * @property {() => "user" | "environment" | ""} [getFacingMode]
 * @property {() => MediaStreamTrack | null} [getTrack]
 * @property {() => import("../core/engineTypes.js").FrameLightAnalysisResult | null} [getLightAnalysis]
 * @property {() => import("../core/runtimeTypes.js").ShotBreakdownContext | null} [getBreakdownContext]
 * @property {number} [delayMs]
 * @property {() => boolean} [isStreamReady]
 * @property {() => number} [getSessionToken]
 * @property {() => number} [getConnectGen]
 */

/**
 * Контроллер асинхронного захвата кадра видео в Blob + ObjectURL и сохранения снимка в Store.
 * Управляет вспышкой в момент съёмки через `withCaptureFlash`.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {() => import("../core/types.js").JointPoint[] | null} getUserLandmarks
 * @param {CameraShotCaptureOptions} [options]
 */
export function createCameraShotCapture(cameraView, getUserLandmarks, options = {}) {
  let isCapturing = false;

  /**
   * Асинхронно захватывает текущий кадр видео в Blob + ObjectURL и сохраняет снимок в Store.
   * Поддерживает свободную съёмку без активного эталона (`referenceId: ""`, `score: 0`).
   * @param {number} score
   * @param {boolean} mirrorCamera
   * @param {boolean} [fromGesture]
   * @param {ShotFlashContext | null} [flashCtx]
   * @param {ShotCaptureMeta | null} [captureMeta]
   * @returns {Promise<boolean>}
   */
  async function takeShot(
    score,
    mirrorCamera,
    fromGesture = true,
    flashCtx = null,
    captureMeta = null
  ) {
    const st = getState();
    const activeRef = st.activeReference;
    const mirrorRefSetting = st.settings.mirrorRef;
    const overlayFlipX = st.overlayTransform?.flipX;
    const snapUserLandmarks = getUserLandmarks();
    const snapBreakdown = options.getBreakdownContext?.() ?? null;
    const pitchSnap =
      /** @type {{ getPitchSnapshot?: () => import("../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot | null }} */ (
        cameraView
      ).getPitchSnapshot?.() ?? null;
    const cameraPitchDiffDeg =
      pitchSnap?.active && pitchSnap.hasData && typeof pitchSnap.deltaDeg === "number"
        ? pitchSnap.deltaDeg
        : (snapBreakdown?.cameraPitchDiffDeg ?? null);
    if (isCapturing) return false;

    const flashMode = flashCtx?.flashMode ?? options.getFlashMode?.() ?? "off";
    const facingMode = flashCtx?.facingMode ?? options.getFacingMode?.() ?? "";
    const track = flashCtx?.track !== undefined ? flashCtx.track : (options.getTrack?.() ?? null);
    const lightAnalysis =
      flashCtx?.lightAnalysis !== undefined
        ? flashCtx.lightAnalysis
        : (options.getLightAnalysis?.() ?? null);
    const delayMs = flashCtx?.delayMs ?? options.delayMs;
    const isStreamReady = flashCtx?.isStreamReady ?? options.isStreamReady;
    const startSessionToken = options.getSessionToken?.();
    const startConnectGen = options.getConnectGen?.();
    const isCaptureStillValid = () =>
      (isStreamReady ? isStreamReady() : true) &&
      (startSessionToken === undefined || options.getSessionToken?.() === startSessionToken) &&
      (startConnectGen === undefined || options.getConnectGen?.() === startConnectGen);

    const adapter = options.cameraAdapter || null;
    isCapturing = true;
    let saved = false;
    /** @type {Awaited<ReturnType<typeof captureVideoFrameBlob>>} */
    let frame = null;
    try {
      frame = adapter
        ? await adapter.captureShot({
            ...(startConnectGen !== undefined ? { connectGen: startConnectGen } : {}),
            mirrorCamera,
            aspectRatio: st.settings.aspectRatio,
            flashMode,
            facingMode,
            lightAnalysis,
            setScreenFlash: (active) => cameraView.setScreenFlash?.(active),
            delayMs,
            skipFlash: Boolean(flashCtx?.skipFlash),
            isStreamReady: isCaptureStillValid
          })
        : await withCaptureFlash(
            {
              flashMode,
              facingMode,
              track,
              video: cameraView.video,
              lightAnalysis,
              setScreenFlash: (active) => cameraView.setScreenFlash?.(active),
              delayMs,
              skipFlash: Boolean(flashCtx?.skipFlash)
            },
            async () => {
              if (!isCaptureStillValid()) return null;
              return captureVideoFrameBlob(
                cameraView.video,
                mirrorCamera,
                "image/jpeg",
                0.92,
                st.settings.aspectRatio
              );
            }
          );
      if (!frame) return false;
      if (!isCaptureStillValid()) {
        revokeShotObjectUrl(frame);
        return false;
      }

      const burstMeta = captureMeta?.burstMeta ?? null;
      if (burstMeta) {
        const rawIdx =
          typeof burstMeta.burstIndex === "number" && Number.isFinite(burstMeta.burstIndex)
            ? Math.trunc(burstMeta.burstIndex)
            : 1;
        playBurstTick(Math.max(0, Math.min(2, rawIdx - 1)), fromGesture);
        Haptics.tick();
      } else {
        AudioFX.shutter(fromGesture);
        Haptics.shutter();
      }
      cameraView.triggerFlash();

      const shot = buildCapturedShotRecord({
        activeRef,
        mirrorRefSetting,
        overlayFlipX,
        userLandmarks: snapUserLandmarks,
        mirrorCamera,
        score,
        frame,
        burstMeta: captureMeta?.burstMeta ?? null,
        breakdownContext: snapBreakdown
          ? { ...snapBreakdown, cameraPitchDiffDeg }
          : cameraPitchDiffDeg !== null
            ? { cameraPitchDiffDeg }
            : null
      });
      addCapturedShot(shot);
      saved = true;
      captureMeta?.onShotRecord?.(shot);
      cameraView.onShotCaptured?.(shot, getState().shots);
      return true;
    } catch (err) {
      if (!saved && frame) revokeShotObjectUrl(frame);
      console.warn("Failed to capture video frame:", err);
      return false;
    } finally {
      isCapturing = false;
    }
  }

  return { takeShot };
}
