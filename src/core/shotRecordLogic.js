import { transformShotLandmarksForCapture } from "./cameraMirrorLogic.js";
import { resolveEffectiveMirrorRef, transformReferenceLandmarks } from "./overlayTransformLogic.js";
import { cloneLandmarks } from "./poseMath.js";
import { resolvePoseTrackingMode } from "./trackingModeLogic.js";

/**
 * @typedef {Object} ShotRecordInput
 * @property {import("./types.js").PoseReference | null} activeRef
 * @property {boolean} mirrorRefSetting
 * @property {boolean | undefined} overlayFlipX
 * @property {import("./types.js").JointPoint[] | null} userLandmarks
 * @property {boolean} mirrorCamera
 * @property {number} score
 * @property {{ imageBlob: Blob | null, imageUrl: string, imageDataUrl?: string }} frame
 * @property {number} [now]
 * @property {string} [randomSuffix]
 */

/**
 * Собирает объект CapturedShot из захваченного кадра и снимка состояния позы.
 * Поддерживает свободную съёмку без активного эталона (`referenceId: ""`, `score: 0`)
 * и пробрасывает `trackingMode` для режимов `skeleton` / `silhouette`.
 * @param {ShotRecordInput} input
 * @returns {import("./types.js").CapturedShot}
 */
export function buildCapturedShotRecord(input) {
  const {
    activeRef,
    mirrorRefSetting,
    overlayFlipX,
    userLandmarks,
    mirrorCamera,
    score,
    frame,
    now = Date.now(),
    randomSuffix = Math.random().toString(36).slice(2, 6)
  } = input;

  const mirrorRef = Boolean(
    activeRef && resolveEffectiveMirrorRef(mirrorRefSetting, Boolean(overlayFlipX))
  );
  const trackingMode = activeRef ? resolvePoseTrackingMode(activeRef) : undefined;
  const isSilhouette = trackingMode === "silhouette";
  const refLms = activeRef
    ? cloneLandmarks(transformReferenceLandmarks(activeRef.landmarks, mirrorRef))
    : null;
  const capturedUserLms = isSilhouette
    ? null
    : transformShotLandmarksForCapture(userLandmarks, mirrorCamera);

  return {
    id: `shot-${now}-${randomSuffix}`,
    referenceId: activeRef ? activeRef.id : "",
    referenceName: activeRef ? activeRef.name : "Свободный кадр",
    referenceImageDataUrl: activeRef ? activeRef.imageDataUrl : "",
    refMirrored: mirrorRef,
    cameraMirrored: mirrorCamera,
    imageBlob: frame.imageBlob,
    imageUrl: frame.imageUrl,
    ...(frame.imageDataUrl ? { imageDataUrl: frame.imageDataUrl } : {}),
    score: activeRef && !isSilhouette ? score : 0,
    userLandmarks: capturedUserLms,
    refLandmarks: refLms,
    ...(trackingMode ? { trackingMode } : {}),
    createdAt: now
  };
}
