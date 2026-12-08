import { buildCapturedShotRecord } from "../core/cameraFramePipeline.js";
import { AudioFX } from "../services/audioFx.js";
import { withCaptureFlash } from "../services/cameraFlashService.js";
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
 * @typedef {Object} CameraShotCaptureOptions
 * @property {() => import("../core/types.js").FlashMode} [getFlashMode]
 * @property {() => "user" | "environment" | ""} [getFacingMode]
 * @property {() => MediaStreamTrack | null} [getTrack]
 * @property {() => import("../core/engineTypes.js").FrameLightAnalysisResult | null} [getLightAnalysis]
 * @property {number} [delayMs]
 * @property {() => boolean} [isStreamReady]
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
   * @returns {Promise<boolean>}
   */
  async function takeShot(score, mirrorCamera, fromGesture = true, flashCtx = null) {
    const st = getState();
    const activeRef = st.activeReference;
    const mirrorRefSetting = st.settings.mirrorRef;
    const overlayFlipX = st.overlayTransform?.flipX;
    const snapUserLandmarks = getUserLandmarks();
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

    isCapturing = true;
    let saved = false;
    /** @type {Awaited<ReturnType<typeof captureVideoFrameBlob>>} */
    let frame = null;
    try {
      frame = await withCaptureFlash(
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
          if (isStreamReady && !isStreamReady()) return null;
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
      if (isStreamReady && !isStreamReady()) {
        revokeShotObjectUrl(frame);
        return false;
      }

      AudioFX.shutter(fromGesture);
      cameraView.triggerFlash();

      const shot = buildCapturedShotRecord({
        activeRef,
        mirrorRefSetting,
        overlayFlipX,
        userLandmarks: snapUserLandmarks,
        mirrorCamera,
        score,
        frame
      });
      addCapturedShot(shot);
      saved = true;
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
