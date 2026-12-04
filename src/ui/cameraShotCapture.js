import { buildCapturedShotRecord } from "../core/cameraFramePipeline.js";
import { AudioFX } from "../services/audioFx.js";
import { captureVideoFrameBlob } from "../services/shotMediaService.js";
import { addCapturedShot, getState } from "../state/store.js";

/**
 * Контроллер асинхронного захвата кадра видео в Blob + ObjectURL и сохранения снимка в Store.
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} cameraView
 * @param {() => import("../core/types.js").JointPoint[] | null} getUserLandmarks
 */
export function createCameraShotCapture(cameraView, getUserLandmarks) {
  let isCapturing = false;

  /**
   * Асинхронно захватывает текущий кадр видео в Blob + ObjectURL и сохраняет снимок в Store.
   * Поддерживает свободную съёмку без активного эталона (`referenceId: ""`, `score: 0`).
   * @param {number} score
   * @param {boolean} mirrorCamera
   * @param {boolean} [fromGesture]
   * @returns {Promise<boolean>}
   */
  async function takeShot(score, mirrorCamera, fromGesture = true) {
    const st = getState();
    const activeRef = st.activeReference;
    const mirrorRefSetting = st.settings.mirrorRef;
    const overlayFlipX = st.overlayTransform?.flipX;
    const snapUserLandmarks = getUserLandmarks();
    if (isCapturing) return false;

    isCapturing = true;
    try {
      const frame = await captureVideoFrameBlob(
        cameraView.video,
        mirrorCamera,
        "image/jpeg",
        0.92,
        st.settings.aspectRatio
      );
      if (!frame) return false;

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
      cameraView.onShotCaptured?.(shot, getState().shots);
      return true;
    } catch (err) {
      console.warn("Failed to capture video frame:", err);
      return false;
    } finally {
      isCapturing = false;
    }
  }

  return { takeShot };
}
