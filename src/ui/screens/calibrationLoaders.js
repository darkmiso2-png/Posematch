import { computeCalibrationCanvasSize } from "../../core/calibrationLogic.js";
import { getState } from "../../state/store.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createCalibrationCutoutLoader } from "./calibrationCutoutLoader.js";
import { createCalibrationImageLoader } from "./calibrationDraftSession.js";
import { createCalibrationFaceLoader } from "./calibrationFaceLoader.js";

/**
 * Координатор загрузчиков фото, вырезки силуэта и лица на экране Калибровки.
 * Выделено из `calibrationScreen.js` для соблюдения бюджета строк.
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   callbacks: import("./calibrationScreen.js").CalibrationScreenCallbacks,
 *   getTrackingMode: () => import("../../core/types.js").TrackingMode,
 *   getLayerMode: () => import("./calibrationDraftSession.js").InitialCalibrationSessionState["currentLayerMode"],
 *   onFaceDetected: (detected: import("../../core/faceTypes.js").FaceReferencePose | null, status: import("./calibrationFaceLoader.js").FaceLoadStatus) => void,
 *   draw: () => void
 * }} deps
 */
export function createCalibrationLoaders(deps) {
  const { canvas, callbacks, draw } = deps;

  const cutoutLoader = createCalibrationCutoutLoader({
    getCutoutUrl: callbacks.getCutoutUrl,
    mistLoader: callbacks.mistLoader,
    mistDeferMs: callbacks.mistDeferMs,
    onChange: () => {
      if (getState().draftCalibration) draw();
    }
  });

  const faceLoader = createCalibrationFaceLoader({
    detectFaceOnImage: callbacks.detectFaceOnImage,
    disposeFaceImageLandmarker: callbacks.disposeFaceImageLandmarker,
    mistLoader: callbacks.mistLoader,
    mistDeferMs: callbacks.mistDeferMs,
    onChange: (detected, status) => {
      deps.onFaceDetected(detected, status);
      if (getState().draftCalibration) draw();
    }
  });

  const imageLoader = createCalibrationImageLoader({
    onResizeAndDraw: (w, h) => {
      const size = computeCalibrationCanvasSize(w, h);
      canvas.width = size.width;
      canvas.height = size.height;
      ensureFaceLoaded();
      draw();
    },
    onDraw: () => draw()
  });

  /** @param {import("../../core/types.js").PoseReference | null} [draftOverride] */
  function ensureCutoutLoaded(draftOverride = null) {
    const draft = draftOverride || getState().draftCalibration;
    if (!draft) return;
    if (deps.getTrackingMode() !== "silhouette" && deps.getLayerMode() !== "ghost") {
      if (cutoutLoader.getStatus() === "loading") cutoutLoader.cancel();
      return;
    }
    cutoutLoader.load(draft.id, resolvePosePhotoSrc(draft));
  }

  /** @param {import("../../core/types.js").PoseReference | null} [draftOverride] */
  function ensureFaceLoaded(draftOverride = null) {
    const draft = draftOverride || getState().draftCalibration;
    if (!draft) return;
    if (deps.getTrackingMode() !== "face") {
      if (faceLoader.getStatus() === "loading") faceLoader.cancel();
      return;
    }
    faceLoader.ensureLoaded(draft, imageLoader.getImage(), {
      imagePending: imageLoader.isLoading(),
      imageFailed: imageLoader.hasFailed()
    });
  }

  function cancelActive() {
    cutoutLoader.cancel();
    faceLoader.cancel();
  }

  /** @param {import("../../core/types.js").PoseReference} draft */
  function loadForDraft(draft) {
    ensureCutoutLoaded(draft);
    const startedImg = imageLoader.load(resolvePosePhotoSrc(draft));
    ensureFaceLoaded(draft);
    return startedImg;
  }

  function getRenderAssets() {
    return {
      loadedImg: imageLoader.getImage(),
      cutoutImg: cutoutLoader.getImage(),
      cutoutStatus: cutoutLoader.getStatus(),
      faceStatus: faceLoader.getStatus()
    };
  }

  function cleanup() {
    imageLoader.cleanup();
    cutoutLoader.cancel();
    void faceLoader.dispose();
  }

  return {
    ensureCutoutLoaded,
    ensureFaceLoaded,
    cancelActive,
    loadForDraft,
    getRenderAssets,
    getLoadedImg: () => imageLoader.getImage(),
    cleanup
  };
}
