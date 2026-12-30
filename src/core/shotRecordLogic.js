import { transformShotLandmarksForCapture } from "./cameraMirrorLogic.js";
import { t } from "./i18n.js";
import { remapLandmarksToAspectCrop } from "./nativeCameraLogic.js";
import { resolveEffectiveMirrorRef, transformReferenceLandmarks } from "./overlayTransformLogic.js";
import { cloneLandmarks } from "./poseMath.js";
import { computeShotBreakdown } from "./shotBreakdownLogic.js";
import { resolvePoseTrackingMode } from "./trackingModeLogic.js";

/**
 * @typedef {Object} ShotRecordInput
 * @property {import("./types.js").PoseReference | null} activeRef
 * @property {boolean} mirrorRefSetting
 * @property {boolean | undefined} overlayFlipX
 * @property {import("./types.js").JointPoint[] | null} userLandmarks - Сырые (pre-flip) точки скелета пользователя
 * @property {boolean} mirrorCamera
 * @property {number} score
 * @property {{ imageBlob: Blob | null, imageUrl: string, imageDataUrl?: string, nativeFilePath?: string, frameCropRect?: import("./cameraAdapterTypes.js").NativeFrameCropRect | null }} frame
 * @property {import("./runtimeTypes.js").BurstMetaInput | null} [burstMeta]
 * @property {import("./runtimeTypes.js").ShotBreakdownContext | null} [breakdownContext]
 * @property {number} [now]
 * @property {string} [randomSuffix]
 * @property {unknown} [lang]
 */

/**
 * Собирает объект CapturedShot из захваченного кадра и снимка состояния позы.
 * Поддерживает свободную съёмку (`referenceId: ""`, `score: 0`), режимы
 * `skeleton` / `silhouette` / `face`, метаданные серии (`[2.2]`) и разбор потерь (`[2.10]`).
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
    burstMeta = null,
    breakdownContext = null,
    now = Date.now(),
    randomSuffix = Math.random().toString(36).slice(2, 6)
  } = input;

  const mirrorRef = Boolean(
    activeRef && resolveEffectiveMirrorRef(mirrorRefSetting, Boolean(overlayFlipX))
  );
  const trackingMode = activeRef ? resolvePoseTrackingMode(activeRef) : undefined;
  const isSilhouette = trackingMode === "silhouette";
  const isFace = trackingMode === "face";
  const refLms =
    activeRef && !isFace
      ? cloneLandmarks(transformReferenceLandmarks(activeRef.landmarks, mirrorRef))
      : null;
  const remappedUserLms =
    !isSilhouette && !isFace && userLandmarks && frame.frameCropRect
      ? remapLandmarksToAspectCrop(userLandmarks, frame.frameCropRect)
      : userLandmarks;
  const capturedUserLms =
    isSilhouette || isFace ? null : transformShotLandmarksForCapture(remappedUserLms, mirrorCamera);
  const finalScore = activeRef && !isSilhouette ? score : 0;
  const breakdown =
    activeRef && !isSilhouette
      ? computeShotBreakdown({
          score: finalScore,
          trackingMode,
          framing: activeRef.framing,
          userLandmarks: isFace ? null : userLandmarks,
          refLandmarks: refLms,
          videoAspect: breakdownContext?.videoAspect ?? 0.75,
          refAspect: activeRef.aspect || 0.75,
          cameraMirrored: mirrorCamera,
          evaluation: breakdownContext?.evaluation ?? null,
          analysis3d: breakdownContext?.analysis3d ?? null,
          cameraPitchDiffDeg: breakdownContext?.cameraPitchDiffDeg ?? null,
          faceBreakdownFactors: breakdownContext?.faceBreakdownFactors ?? null,
          faceMetrics: breakdownContext?.faceMetrics ?? null
        })
      : null;

  return {
    id: `shot-${now}-${randomSuffix}`,
    referenceId: activeRef ? activeRef.id : "",
    referenceName: activeRef ? activeRef.name : t("gal.freeShot", input.lang),
    referenceImageDataUrl: activeRef ? activeRef.imageDataUrl : "",
    refMirrored: mirrorRef,
    cameraMirrored: mirrorCamera,
    imageBlob: frame.imageBlob,
    imageUrl: frame.imageUrl,
    ...(frame.imageDataUrl ? { imageDataUrl: frame.imageDataUrl } : {}),
    ...(frame.nativeFilePath ? { nativeFilePath: frame.nativeFilePath } : {}),
    score: finalScore,
    userLandmarks: capturedUserLms,
    refLandmarks: refLms,
    ...(trackingMode ? { trackingMode } : {}),
    ...(burstMeta
      ? {
          burstGroupId: burstMeta.burstGroupId,
          burstIndex: burstMeta.burstIndex,
          burstCount: burstMeta.burstCount
        }
      : {}),
    ...(breakdown ? { breakdown } : {}),
    createdAt: now
  };
}
