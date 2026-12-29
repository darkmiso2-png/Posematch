import { FRAMING_LABELS } from "../core/constants.js";
import { t } from "../core/i18n.js";
import { createDefaultOverlayTransform } from "../core/overlayTransformLogic.js";
import {
  TARGET_PORTRAIT_ASPECT,
  adaptLandmarksToAspect,
  autoTagPose
} from "../core/poseAutoTagger.js";
import { applyFavoriteOverrides, resolvePoseFraming } from "../core/poseCatalogLogic.js";
import { cloneLandmarks } from "../core/poseMath.js";
import {
  isFaceTrackingMode,
  isSilhouetteTrackingMode,
  resolvePoseTrackingMode
} from "../core/trackingModeLogic.js";
import {
  sanitizeFaceGuideStyle,
  sanitizeFaceReferencePose,
  sanitizeTargetPitchDeg
} from "../core/waveBSanitizerHelpers.js";
import { buildInitialPresets } from "../ui/presetRenderer.js";
import { loadMyPacks } from "../services/myPacksService.js";
import {
  loadPresetFavoriteOverrides,
  loadSavedCalibrations,
  loadSettings
} from "../services/storageService.js";

/**
 * Глубокое клонирование эталона для защиты состояния от мутаций.
 * @param {import("../core/types.js").PoseReference | null} ref
 * @returns {import("../core/types.js").PoseReference | null}
 */
export function cloneReference(ref) {
  if (!ref) return null;
  return {
    ...ref,
    landmarks: cloneLandmarks(ref.landmarks),
    autoLandmarks: cloneLandmarks(ref.autoLandmarks),
    ...(ref.worldLandmarks ? { worldLandmarks: cloneLandmarks(ref.worldLandmarks) } : {}),
    ...(ref.faceData ? { faceData: { ...ref.faceData } } : {})
  };
}

/**
 * Создание начального состояния AppState (Camera-First v2).
 * @returns {import("../core/types.js").AppState}
 */
export function createInitialState() {
  const presets = applyFavoriteOverrides(buildInitialPresets(), loadPresetFavoriteOverrides());
  const savedCalibrations = loadSavedCalibrations();
  const myPacks = loadMyPacks();
  const settings = loadSettings();

  return {
    currentScreen: "camera",
    activeFilter: "all",
    hubFilter: "all",
    hubFavOnly: false,
    seriesMode: false,
    seriesIds: [],
    poseQueue: [],
    poseQueueIndex: 0,
    presets,
    savedCalibrations,
    myPacks,
    ideaSetIds: [],
    activeReference: null,
    draftCalibration: null,
    shots: [],
    selectedShotId: null,
    showSkeletonOverlay: true,
    settings,
    overlayTransform: createDefaultOverlayTransform(),
    cameraFaceGuideStyle: null,
    runtime: {
      mpStatus: "loading",
      mpMessage: t("mp.loading", settings.lang),
      cameraReady: false,
      cameraError: null,
      holdMs: 0,
      shutterCooldownMs: 0
    }
  };
}

/**
 * Сборка нормализованного объекта калибровки перед сохранением.
 * @param {import("../core/types.js").PoseReference} confirmedRef
 * @param {string} cleanName
 * @param {boolean} saveToLibrary
 * @returns {import("../core/types.js").PoseReference}
 */
export function buildCommittedCalibration(confirmedRef, cleanName, saveToLibrary) {
  const isPreset = confirmedRef.source === "preset";
  const nextId = isPreset
    ? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    : confirmedRef.id;
  const trackingMode = resolvePoseTrackingMode(confirmedRef);
  const framing =
    trackingMode === "face"
      ? "closeup"
      : confirmedRef.framing
        ? resolvePoseFraming(confirmedRef)
        : autoTagPose(confirmedRef.landmarks, {
            aspect: confirmedRef.aspect,
            worldLandmarks: confirmedRef.worldLandmarks
          }).framing;
  const faceData = sanitizeFaceReferencePose(confirmedRef.faceData);
  const faceGuideStyle =
    trackingMode === "face" || confirmedRef.faceGuideStyle !== undefined
      ? sanitizeFaceGuideStyle(confirmedRef.faceGuideStyle)
      : undefined;
  const targetPitchDeg = sanitizeTargetPitchDeg(confirmedRef.targetPitchDeg);

  const { faceData: _ignoredFaceData, noHumanDetected: _ignoredNoHuman, ...restRef } = confirmedRef;
  void _ignoredFaceData;
  void _ignoredNoHuman;
  return {
    ...restRef,
    id: nextId,
    name: cleanName,
    source: saveToLibrary ? "custom" : confirmedRef.source,
    category: saveToLibrary ? "saved" : confirmedRef.category,
    framing,
    framingLabel: FRAMING_LABELS[framing] || confirmedRef.framingLabel || FRAMING_LABELS.full,
    favorite: Boolean(confirmedRef.favorite),
    isCustom: saveToLibrary ? true : Boolean(confirmedRef.isCustom),
    trackingMode,
    ...(faceData ? { faceData } : {}),
    ...(faceGuideStyle ? { faceGuideStyle } : {}),
    targetPitchDeg,
    landmarks: cloneLandmarks(confirmedRef.landmarks),
    autoLandmarks: cloneLandmarks(confirmedRef.autoLandmarks),
    ...(confirmedRef.worldLandmarks
      ? { worldLandmarks: cloneLandmarks(confirmedRef.worldLandmarks) }
      : {})
  };
}

/**
 * Объединяет импортированные позы с существующими пресетами и пользовательскими калибровками.
 * @param {readonly import("../core/types.js").PoseReference[]} presets
 * @param {readonly import("../core/types.js").PoseReference[]} savedCalibrations
 * @param {readonly import("../core/types.js").PoseReference[]} importedPoses
 * @returns {{ nextPresets: import("../core/types.js").PoseReference[], nextSaved: import("../core/types.js").PoseReference[] }}
 */
export function mergeImportedPoses(presets, savedCalibrations, importedPoses) {
  const presetMap = new Map(presets.map((p) => [p.id, p]));
  const savedMap = new Map(savedCalibrations.map((c) => [c.id, c]));

  for (const item of importedPoses) {
    if (presetMap.has(item.id)) {
      const base = presetMap.get(item.id);
      if (base) {
        presetMap.set(item.id, {
          ...base,
          ...item,
          source: "preset",
          photoUrl: item.photoUrl ?? base.photoUrl,
          photoPosition: item.photoPosition ?? base.photoPosition
        });
      }
    } else {
      const prev = savedMap.get(item.id);
      savedMap.set(item.id, {
        ...item,
        source: "custom",
        category: "saved",
        photoUrl: item.photoUrl ?? prev?.photoUrl,
        photoPosition: item.photoPosition ?? prev?.photoPosition
      });
    }
  }

  return {
    nextPresets: Array.from(presetMap.values()),
    nextSaved: Array.from(savedMap.values())
  };
}

/**
 * Автозаполнение `framing`/`framingLabel` (`AI-03`) и `photoPosition` (`AI-37`) без перезаписи ручных правок.
 * @param {import("../core/types.js").PoseReference} pose
 * @param {{ overrideUploadDefault?: boolean }} [options]
 * @returns {import("../core/types.js").PoseReference}
 */
export function enrichPoseWithAutoTags(pose, options = {}) {
  if (isSilhouetteTrackingMode(pose)) {
    const framing = pose.framing || "full";
    const framingLabel = pose.framingLabel || FRAMING_LABELS[framing] || FRAMING_LABELS.full;
    return { ...pose, trackingMode: "silhouette", framing, framingLabel };
  }
  if (isFaceTrackingMode(pose)) {
    return {
      ...pose,
      trackingMode: "face",
      framing: "closeup",
      framingLabel: FRAMING_LABELS.closeup
    };
  }
  const auto = autoTagPose(pose.landmarks, {
    aspect: pose.aspect,
    worldLandmarks: pose.worldLandmarks
  });
  const shouldTag =
    !pose.framing ||
    Boolean(
      options.overrideUploadDefault &&
      pose.source === "upload" &&
      pose.autoDetected &&
      pose.framing === "full"
    );
  const framing = shouldTag && auto.isValid ? auto.framing : pose.framing || "full";
  const framingLabel = shouldTag
    ? FRAMING_LABELS[framing] || FRAMING_LABELS.full
    : pose.framingLabel || FRAMING_LABELS[framing] || FRAMING_LABELS.full;
  let photoPosition = pose.photoPosition;
  if (!photoPosition) {
    const adapted = adaptLandmarksToAspect(pose.landmarks, pose.aspect, TARGET_PORTRAIT_ASPECT);
    if (adapted.applied) photoPosition = adapted.photoPosition;
  }
  return { ...pose, framing, framingLabel, ...(photoPosition ? { photoPosition } : {}) };
}
