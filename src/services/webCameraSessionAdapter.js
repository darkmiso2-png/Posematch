/**
 * Web-реализация единого контракта `CameraSessionAdapter` (браузерный `<video>`, `MediaStream`,
 * `MediaPipe WASM` и offscreen-сэмплеры). Все вызовы сервисов идут через namespace-импорты
 * внутри методов для 100% совместимости с `vi.spyOn` и legacy DI.
 */

import { getEngineProfileCapabilities } from "../core/engineProfileLogic.js";
import { INVALID_LIGHT_RESULT } from "../core/frameLightAnalyzer.js";
import { unrotateVideoPoses } from "../core/videoPreRotateLogic.js";
import * as burstSharpnessService from "./burstSharpnessService.js";
import * as cameraFlashService from "./cameraFlashService.js";
import * as cameraService from "./cameraService.js";
import { createFaceLandmarkerService } from "./faceLandmarkerService.js";
import { createFrameLightSamplerService } from "./frameLightSamplerService.js";
import * as mediapipeService from "./mediapipeService.js";
import * as shotMediaService from "./shotMediaService.js";
import { createShutterQualityGateService } from "./shutterQualityGateService.js";
import { createVideoPreRotateService } from "./videoPreRotateService.js";

/** @param {string | null | undefined} value @returns {import("../core/cameraAdapterTypes.js").CameraFacingMode} */
function normalizeFacingMode(value) {
  return value === "user" || value === "environment" ? value : "";
}

/** @returns {Promise<string>} */
async function detectWebCameraPermissionStatus() {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return "unavailable";
  }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query(
        /** @type {PermissionDescriptor} */ ({ name: /** @type {PermissionName} */ ("camera") })
      );
      if (typeof status?.state === "string") return `available (permission: ${status.state})`;
    }
  } catch {
    // permissions.query({ name: "camera" }) не поддерживается в части браузеров
  }
  return "available (permission: unknown)";
}

/**
 * Создаёт Web-адаптер сессии камеры поверх `<video>`, MediaPipe WASM и браузерных сервисов.
 * @param {import("../core/cameraAdapterTypes.js").CreateCameraAdapterOptions} [options]
 * @returns {import("../core/cameraAdapterTypes.js").CameraSessionAdapter}
 */
export function createWebCameraSessionAdapter(options = {}) {
  const video = options.video ?? null;
  const customListDevices = options.listDevices || null;
  const customStartStream = options.startStream || null;
  const customStopStream = options.stopStream || null;

  const preRotator = options.preRotateService || createVideoPreRotateService();
  const lightSampler = options.lightSamplerService || createFrameLightSamplerService();
  const faceLandmarker = options.faceLandmarkerService || createFaceLandmarkerService();
  const qualityGate = options.shutterQualityGateService || createShutterQualityGateService();

  /** @type {import("../core/cameraAdapterTypes.js").CameraFacingMode} */
  let activeFacingMode = "";
  let lastVideoTime = -1;
  let lastTimestamp = 0;
  let wasFaceMode = false;
  let startSeq = 0;
  let stopped = false;
  /** @type {MediaProvider | null} */
  let activeVideoSrc = null;

  /** @param {import("../core/cameraAdapterTypes.js").CameraActiveVideoModel} activeModel @returns {import("../core/cameraAdapterTypes.js").CameraTelemetryFrame} */
  const createIdleFrame = (activeModel) => ({
    activeModel,
    fresh: false,
    preparedSource: null,
    candidates: [],
    userLandmarks: null,
    userWorldLandmarks: null,
    resolveWorldLandmarks: () => null,
    faceDetection: null,
    timestampMs: lastTimestamp
  });

  function releaseOffscreenBuffers() {
    lastVideoTime = -1;
    wasFaceMode = false;
    faceLandmarker.dispose();
    lightSampler.dispose();
    qualityGate.dispose();
    preRotator.dispose();
  }

  return {
    kind: "web",
    initPoseEngine: (onStatus) => mediapipeService.initPoseLandmarker(onStatus),
    setEngineProfile: (profile) => mediapipeService.setVideoEngineProfile(profile),

    async start(startOpts = {}) {
      const mySeq = ++startSeq;
      stopped = false;
      const deviceId = startOpts.deviceId || "";
      const preferredFacing = startOpts.preferredFacingMode || "";
      const hdQuality = Boolean(startOpts.hdQuality);
      const vid = /** @type {HTMLVideoElement} */ (video);
      const guardedTrackEnded = startOpts.onTrackEnded
        ? () => {
            if (mySeq === startSeq && !stopped) startOpts.onTrackEnded?.();
          }
        : undefined;
      const res = await (customStartStream
        ? customStartStream(vid, deviceId, guardedTrackEnded, preferredFacing, { hdQuality })
        : cameraService.startCameraStream(vid, deviceId, guardedTrackEnded, preferredFacing, {
            hdQuality
          }));
      if (mySeq !== startSeq) {
        if (stopped && res?.ok) {
          if (customStopStream) customStopStream(video);
          else cameraService.stopCameraStream(video);
        } else if (
          !stopped &&
          res?.ok &&
          video &&
          video.srcObject &&
          video.srcObject !== activeVideoSrc
        ) {
          if (typeof video.srcObject === "object" && "getTracks" in video.srcObject) {
            cameraService.stopStreamTracks(/** @type {MediaStream} */ (video.srcObject));
          }
          video.srcObject = activeVideoSrc;
        }
        return { ...res, ok: false, aborted: true };
      }
      if (res?.ok) {
        activeVideoSrc = video?.srcObject ?? null;
        activeFacingMode =
          normalizeFacingMode(res.facingMode) || normalizeFacingMode(preferredFacing);
      } else {
        activeVideoSrc = video?.srcObject ?? null;
      }
      return res;
    },

    stop() {
      startSeq += 1;
      stopped = true;
      activeVideoSrc = null;
      if (customStopStream) customStopStream(video);
      else cameraService.stopCameraStream(video);
      releaseOffscreenBuffers();
    },

    isStreamReady: () => Boolean(video && video.videoWidth > 0 && video.videoHeight > 0),

    getFrameDims() {
      const width = video?.videoWidth || 0;
      const height = video?.videoHeight || 0;
      return { width, height, aspect: height > 0 ? width / height : 1 };
    },

    getFacingMode: () => activeFacingMode,
    listDevices: () => (customListDevices ? customListDevices() : cameraService.listVideoDevices()),

    subscribeDeviceChange(cb) {
      const media = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
      if (!media?.addEventListener) return () => {};
      let active = true;
      media.addEventListener("devicechange", cb);
      return () => {
        if (!active) return;
        active = false;
        media.removeEventListener?.("devicechange", cb);
      };
    },

    subscribeFrameDimsChange(cb) {
      if (!video || typeof video.addEventListener !== "function") return () => {};
      let active = true;
      video.addEventListener("loadedmetadata", cb);
      return () => {
        if (!active) return;
        active = false;
        video.removeEventListener?.("loadedmetadata", cb);
      };
    },

    syncFlashDiagnostics(facingMode, flashMode) {
      activeFacingMode = normalizeFacingMode(facingMode);
      cameraFlashService.syncFlashDiagnostics(
        cameraService.getActiveVideoTrack(),
        facingMode,
        flashMode
      );
    },

    getFlashDiagnostics: () =>
      cameraFlashService.getFlashDiagnosticsSnapshot(cameraService.getActiveVideoTrack()),

    turnOffTorch: (force = false) =>
      cameraFlashService.turnOffTorchSafe(cameraService.getActiveVideoTrack(), force),

    readTelemetryFrame({ now, activeModel, engineProfile, facingMode }) {
      if (wasFaceMode && activeModel !== "face") {
        if (!getEngineProfileCapabilities(engineProfile).useFaceLandmarker) {
          faceLandmarker.dispose();
        }
        wasFaceMode = false;
      }
      if (activeModel === "none") return createIdleFrame(activeModel);
      const isFresh = Boolean(
        video &&
        video.videoWidth > 0 &&
        video.readyState >= 2 &&
        video.currentTime !== lastVideoTime
      );
      if (!isFresh || !video) return createIdleFrame(activeModel);

      lastVideoTime = video.currentTime;
      lastTimestamp = Math.max(lastTimestamp + 1, Math.round(now));
      const prepared = preRotator.prepareFrame(video, {
        facingMode: facingMode || activeFacingMode
      });

      if (activeModel === "face") {
        wasFaceMode = true;
        const result = faceLandmarker.detectForVideo(prepared.source, lastTimestamp);
        return {
          activeModel,
          fresh: true,
          preparedSource: prepared.source,
          candidates: [],
          userLandmarks: null,
          userWorldLandmarks: null,
          resolveWorldLandmarks: () => null,
          faceDetection: { result, timestampMs: lastTimestamp },
          timestampMs: lastTimestamp
        };
      }

      const rawCandidates = mediapipeService.detectPosesOnVideo(
        /** @type {HTMLVideoElement} */ (prepared.source),
        lastTimestamp
      );
      const { poses: candidates, resolveWorldLandmarks } = unrotateVideoPoses(
        rawCandidates,
        prepared.angleDeg,
        mediapipeService.getWorldLandmarksForPose
      );
      return {
        activeModel,
        fresh: true,
        preparedSource: prepared.source,
        candidates,
        userLandmarks: null,
        userWorldLandmarks: null,
        resolveWorldLandmarks,
        faceDetection: null,
        timestampMs: lastTimestamp
      };
    },

    detectFaceForVideo(now, preparedSource = null) {
      const source = preparedSource || video;
      if (!source) {
        return {
          blendshapes: null,
          faceLandmarks: null,
          transformationMatrix: null,
          attempted: false,
          status: faceLandmarker.getStatus()
        };
      }
      return faceLandmarker.detectForVideo(source, now);
    },

    sampleLight(userLandmarks, now) {
      if (!video) {
        return {
          analysis: lightSampler.getLastAnalysis() || INVALID_LIGHT_RESULT,
          sampled: false,
          sampledAt: -Infinity
        };
      }
      return lightSampler.sample(video, userLandmarks, now);
    },

    getLastLightAnalysis: () => lightSampler.getLastAnalysis(),
    evaluateQualityGate: (input) => qualityGate.evaluate({ ...input, video }),
    sampleBurstSharpness: (userLandmarks = null) =>
      burstSharpnessService.sampleVideoBurstSharpness(video, userLandmarks),

    captureShot(shotOpts) {
      return cameraFlashService.withCaptureFlash(
        {
          flashMode: shotOpts.flashMode || "off",
          facingMode: shotOpts.facingMode ?? activeFacingMode,
          track: cameraService.getActiveVideoTrack(),
          video,
          lightAnalysis: shotOpts.lightAnalysis ?? lightSampler.getLastAnalysis(),
          setScreenFlash: shotOpts.setScreenFlash,
          delayMs: shotOpts.delayMs,
          skipFlash: Boolean(shotOpts.skipFlash)
        },
        async () => {
          if (!video) return null;
          if (shotOpts.isStreamReady && !shotOpts.isStreamReady()) return null;
          return shotMediaService.captureVideoFrameBlob(
            video,
            shotOpts.mirrorCamera,
            "image/jpeg",
            0.92,
            shotOpts.aspectRatio || "full"
          );
        }
      );
    },

    async getDiagnosticsStatus() {
      return {
        camera: await detectWebCameraPermissionStatus(),
        flash: cameraFlashService.getFlashDiagnosticsSnapshot(cameraService.getActiveVideoTrack()),
        backend: "web"
      };
    },

    resetDetection(resetLock = true) {
      lastVideoTime = -1;
      qualityGate.reset();
      if (resetLock) {
        preRotator.reset();
        lightSampler.reset();
      }
    },

    dispose: () => releaseOffscreenBuffers()
  };
}
