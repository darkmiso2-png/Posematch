/**
 * DOM-free JSDoc-контракты единого адаптера камеры (`CameraSessionAdapter`, Шаги 2–4 v1.5).
 * Укрывает привязки к `<video>`, `MediaStream`, `getActiveVideoTrack`, `devicechange` и `loadedmetadata`
 * так, чтобы Web (`WebCameraSessionAdapter`) и нативный `CameraX + MediaPipe GPU` разделяли один интерфейс.
 *
 * @typedef {"web" | "native"} CameraAdapterKind
 *
 * @typedef {"user" | "environment" | ""} CameraFacingMode
 *
 * @typedef {"face" | "pose" | "none"} CameraActiveVideoModel
 *
 * @typedef {Object} CameraFrameDims
 * @property {number} width
 * @property {number} height
 * @property {number} aspect
 *
 * @typedef {Object} NativeViewportBounds
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 * @property {number} dpr
 *
 * @typedef {Object} NativeFrameCropRect
 * @property {number} sx
 * @property {number} sy
 * @property {number} sw
 * @property {number} sh
 * @property {number} srcWidth
 * @property {number} srcHeight
 *
 * @typedef {Object} CameraLensStep
 * @property {string} id
 * @property {string} label
 * @property {number} ratio
 *
 * @typedef {Object} CameraZoomStateSnapshot
 * @property {number} zoomRatio
 * @property {number} minZoomRatio
 * @property {number} maxZoomRatio
 * @property {CameraFacingMode} facingMode
 * @property {number} [bindEpoch]
 * @property {number} [zoomSeq]
 * @property {number} [zoomEpoch]
 *
 * @typedef {Object} NativeCameraEngineDiagnostics
 * @property {string} [cameraStack]
 * @property {"gpu" | "cpu" | "error" | "unknown"} [mlDelegate]
 * @property {string | null} [gpuFallbackReason]
 * @property {boolean} [heavyModelReady]
 * @property {number} [heavyModelBytes]
 * @property {boolean} [heavyDownloading]
 * @property {string | null} [deviceModel]
 * @property {string | null} [androidVersion]
 * @property {string | null} [appVersionName]
 * @property {number | null} [appVersionCode]
 * @property {string | null} [glRenderer]
 * @property {readonly string[] | null} [availableLenses]
 * @property {string | null} [zoomRange]
 * @property {{ rear?: number, front?: number } | null} [cameraCount]
 *
 * @typedef {Object} CameraAdapterStartOptions
 * @property {number} [connectGen]
 * @property {string} [deviceId]
 * @property {CameraFacingMode} [preferredFacingMode]
 * @property {boolean} [hdQuality]
 * @property {boolean} [mirrorFrontCamera]
 * @property {NativeViewportBounds | null} [viewportBounds]
 * @property {import("./types.js").EngineProfile} [engineProfile]
 * @property {CameraActiveVideoModel} [activeModel]
 * @property {() => void} [onTrackEnded]
 *
 * @typedef {(status: "loading" | "gpu" | "cpu" | "error", msg: string) => void} CameraPoseEngineStatusCallback
 *
 * @typedef {Object} CameraTelemetryRequest
 * @property {import("./types.js").PoseReference | null} ref
 * @property {number} now
 * @property {CameraActiveVideoModel} activeModel
 * @property {import("./types.js").EngineProfile} engineProfile
 * @property {CameraFacingMode} facingMode
 * @property {number} videoAspect
 * @property {boolean} [wantAuxFace]
 * @property {boolean} [wantSharpness]
 *
 * @typedef {Object} CameraFaceDetectionSnapshot
 * @property {import("./faceTypes.js").FaceLandmarkerDetectResult} result
 * @property {number} timestampMs
 *
 * @typedef {Object} CameraTelemetryFrame
 * @property {CameraActiveVideoModel} activeModel
 * @property {boolean} fresh
 * @property {boolean} [stale]
 * @property {HTMLVideoElement | HTMLCanvasElement | null} preparedSource
 * @property {import("./types.js").JointPoint[][]} candidates
 * @property {import("./types.js").JointPoint[] | null} userLandmarks
 * @property {import("./types.js").JointPoint[] | null} userWorldLandmarks
 * @property {(pose: import("./types.js").JointPoint[] | null) => import("./types.js").JointPoint[] | null} resolveWorldLandmarks
 * @property {CameraFaceDetectionSnapshot | null} faceDetection
 * @property {number} timestampMs
 *
 * @typedef {Object} CameraQualityGateInput
 * @property {import("./types.js").JointPoint[] | null | undefined} userLandmarks
 * @property {import("./engineTypes.js").FaceBlendshapesInput | null} [blendshapes]
 * @property {number} score
 * @property {number} threshold
 * @property {boolean} autoEnabled
 * @property {boolean} isBlockedByState
 * @property {number} dtMs
 * @property {number} now
 *
 * @typedef {Object} CameraCaptureShotOptions
 * @property {number} [connectGen]
 * @property {boolean} mirrorCamera
 * @property {import("./types.js").CropAspectRatio | string} [aspectRatio]
 * @property {import("./types.js").FlashMode} [flashMode]
 * @property {CameraFacingMode} [facingMode]
 * @property {import("./engineTypes.js").FrameLightAnalysisResult | null} [lightAnalysis]
 * @property {(active: boolean) => void} [setScreenFlash]
 * @property {number} [delayMs]
 * @property {boolean} [skipFlash]
 * @property {() => boolean} [isStreamReady]
 *
 * @typedef {Object} CapturedFrameMedia
 * @property {Blob | null} imageBlob
 * @property {string} imageUrl
 * @property {string} [imageDataUrl]
 * @property {string} [nativeFilePath]
 * @property {NativeFrameCropRect | null} [frameCropRect]
 *
 * @typedef {Object} CameraAdapterDiagnosticsStatus
 * @property {string} camera
 * @property {import("./diagnosticsLogic.js").FlashDiagnosticsInfo | null} flash
 * @property {CameraAdapterKind} backend
 * @property {NativeCameraEngineDiagnostics | null} [nativeEngine]
 *
 * @typedef {Object} CameraGuidesAdapterBinding
 * @property {() => CameraFrameDims} getFrameDims
 * @property {(cb: () => void) => () => void} subscribeFrameDimsChange
 *
 * @typedef {Object} CameraSessionAdapter
 * @property {CameraAdapterKind} kind
 * @property {(onStatus: CameraPoseEngineStatusCallback) => Promise<unknown>} initPoseEngine
 * @property {(profile: import("./types.js").EngineProfile | unknown) => Promise<void>} setEngineProfile
 * @property {(options?: CameraAdapterStartOptions) => Promise<import("./cameraConstraintsLogic.js").StartCameraResult>} start
 * @property {() => void} stop
 * @property {() => boolean} isStreamReady
 * @property {() => CameraFrameDims} getFrameDims
 * @property {() => CameraFacingMode} getFacingMode
 * @property {() => Promise<MediaDeviceInfo[]>} listDevices
 * @property {(cb: () => void) => () => void} subscribeDeviceChange
 * @property {(cb: () => void) => () => void} subscribeFrameDimsChange
 * @property {(facingMode: CameraFacingMode, flashMode?: import("./types.js").FlashMode) => void} syncFlashDiagnostics
 * @property {() => import("./diagnosticsLogic.js").FlashDiagnosticsInfo} getFlashDiagnostics
 * @property {(force?: boolean) => Promise<boolean>} turnOffTorch
 * @property {(input: CameraTelemetryRequest) => CameraTelemetryFrame} readTelemetryFrame
 * @property {(now: number, preparedSource?: HTMLVideoElement | HTMLCanvasElement | null) => import("./faceTypes.js").FaceLandmarkerDetectResult} detectFaceForVideo
 * @property {(userLandmarks: import("./types.js").JointPoint[] | null | undefined, now: number) => import("./engineTypes.js").FrameLightSampleResult} sampleLight
 * @property {() => import("./engineTypes.js").FrameLightAnalysisResult | null} getLastLightAnalysis
 * @property {(input: CameraQualityGateInput) => import("./blinkBlurGateLogic.js").BlinkBlurGateResult} evaluateQualityGate
 * @property {(userLandmarks?: import("./types.js").JointPoint[] | null) => import("./blinkBlurGateLogic.js").LaplacianSharpnessResult} sampleBurstSharpness
 * @property {(options: CameraCaptureShotOptions) => Promise<CapturedFrameMedia | null>} captureShot
 * @property {() => Promise<CameraAdapterDiagnosticsStatus>} getDiagnosticsStatus
 * @property {(resetLock?: boolean) => void} resetDetection
 * @property {() => void} dispose
 * @property {(mirrored: boolean) => void} [setPreviewMirror]
 * @property {(bounds: NativeViewportBounds | null) => void} [setViewportBounds]
 * @property {(index: number) => void} [setSelectedCandidateIndex]
 * @property {() => boolean} [isAwaitingPermission]
 * @property {() => CameraZoomStateSnapshot | null} [getZoomState]
 * @property {(zoomRatio: number) => Promise<{ ok: boolean, zoomRatio?: number, aborted?: boolean, error?: string }>} [setZoomRatio]
 * @property {(cb: (state: CameraZoomStateSnapshot | null) => void) => () => void} [subscribeZoomState]
 *
 * @typedef {Object} CreateCameraAdapterOptions
 * @property {HTMLVideoElement | null} [video]
 * @property {() => Promise<MediaDeviceInfo[]>} [listDevices]
 * @property {(videoEl: HTMLVideoElement, deviceId?: string, onTrackEnded?: () => void, preferredFacingMode?: CameraFacingMode, options?: { hdQuality?: boolean }) => Promise<import("./cameraConstraintsLogic.js").StartCameraResult>} [startStream]
 * @property {(videoEl?: HTMLVideoElement | null) => void} [stopStream]
 * @property {import("./engineTypes.js").VideoPreRotateService} [preRotateService]
 * @property {import("./engineTypes.js").FrameLightSamplerService} [lightSamplerService]
 * @property {import("./engineTypes.js").FaceLandmarkerService} [faceLandmarkerService]
 * @property {{ evaluate: (input: any) => import("./blinkBlurGateLogic.js").BlinkBlurGateResult, reset: () => void, dispose: () => void }} [shutterQualityGateService]
 *
 * @typedef {(options?: CreateCameraAdapterOptions) => CameraSessionAdapter | null} NativeCameraBackendFactory
 */

export {};
