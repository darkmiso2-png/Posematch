package app.pozy.posematch

import android.content.Context
import android.os.SystemClock
import androidx.camera.core.ImageProxy
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.google.mediapipe.framework.image.ByteBufferImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.components.containers.Landmark
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.ImageProcessingOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarkerResult
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult
import org.json.JSONObject
import java.nio.ByteBuffer

typealias EngineInitResult = NativeMlFrameProcessor.EngineInitResult
typealias MlConfig = NativeMlFrameProcessor.MlConfig

class NativeMlFrameProcessor(
    private val context: Context,
    private val delegateGuard: MlDelegateGuard,
    private val onStatusChanged: (status: String, fallbackReason: String?, message: String) -> Unit
) {

    data class EngineInitResult(
        val status: String,
        val delegate: String,
        val fallbackReason: String?,
        val message: String
    )

    data class MlConfig(
        val engineProfile: String = "basic",
        val activeModel: String = "pose",
        val wantAuxFace: Boolean = false,
        val wantSharpness: Boolean = false,
        val configRevision: Long = 0L
    )

    companion object {
        private const val POSE_LITE_ASSET = "models/pose_landmarker_lite.task"
        private const val FACE_MODEL_ASSET = "models/face_landmarker.task"
        private const val VIDEO_POSE_CONFIDENCE = 0.68f
        private const val VIDEO_FACE_CONFIDENCE = 0.5f
        private const val AUX_FACE_INTERVAL_MS = 180L
        private const val GPU_PROBE_FRAME_COUNT = 3
        private const val POSE_LANDMARK_COUNT = 33
        private const val MAX_VIDEO_POSES = 3
        private val AI29_EYE_INDICES = intArrayOf(468, 33, 133, 159, 145, 473, 362, 263, 386, 374)

        /**
         * MediaPipe Tasks Vision возвращает 2D landmarks в координатах исходного (неповёрнутого) кадра
         * даже при `ImageProcessingOptions.setRotationDegrees(rotationDegrees)`.
         * Переводим точку `(rx, ry)` поворотом на `rotationDegrees` по часовой стрелке в upright `[0..1]`.
         */
        internal fun rotateNormalizedToUpright(rx: Float, ry: Float, rotationDeg: Int): Pair<Float, Float> {
            return when (NativeFrameMetrics.normalizeRotation(rotationDeg)) {
                90 -> Pair(1f - ry, rx)
                180 -> Pair(1f - rx, 1f - ry)
                270 -> Pair(ry, 1f - rx)
                else -> Pair(rx, ry)
            }
        }

        /**
         * Переводит 3D world-координаты MediaPipe (`+X` вправо, `+Y` вниз, центр в тазе)
         * из исходного кадра в upright-систему поворотом на `rotationDegrees` по часовой стрелке.
         */
        internal fun rotateWorldToUpright(wx: Float, wy: Float, rotationDeg: Int): Pair<Float, Float> {
            return when (NativeFrameMetrics.normalizeRotation(rotationDeg)) {
                90 -> Pair(-wy, wx)
                180 -> Pair(-wx, -wy)
                270 -> Pair(wy, -wx)
                else -> Pair(wx, wy)
            }
        }

        /**
         * Переводит column-major 4×4 матрицу `facialTransformationMatrixes` (OpenGL `+X` вправо, `+Y` вверх)
         * в upright-систему левым умножением на `R_z(-rotationDegrees)`.
         */
        internal fun rotateFaceMatrixToUpright(raw: FloatArray, rotationDeg: Int): FloatArray {
            if (raw.size < 16) return raw
            val rot = NativeFrameMetrics.normalizeRotation(rotationDeg)
            if (rot == 0) return raw.copyOf(16)
            val out = raw.copyOf(16)
            for (c in 0 until 4) {
                val off = c * 4
                val x = raw[off]
                val y = raw[off + 1]
                when (rot) {
                    90 -> { out[off] = y; out[off + 1] = -x }
                    180 -> { out[off] = -x; out[off + 1] = -y }
                    270 -> { out[off] = -y; out[off + 1] = x }
                }
            }
            return out
        }

        /** Округляет float до 4 знаков после запятой для компактной JSON-телеметрии по мосту. */
        internal fun roundTelemetryDouble(v: Float): Double {
            if (!v.isFinite()) return 0.0
            return if (kotlin.math.abs(v) < 1e9f) {
                kotlin.math.round(v.toDouble() * 10000.0) / 10000.0
            } else {
                v.toDouble()
            }
        }
    }

    private val appContext: Context = context.applicationContext
    private val modelLock = Any()
    private val frameMetrics = NativeFrameMetrics()
    private val candidateFlatPool = Array(MAX_VIDEO_POSES) { FloatArray(POSE_LANDMARK_COUNT * 4) }

    @Volatile
    private var desiredConfig: MlConfig = MlConfig()

    @Volatile
    private var activeDelegate: String = MlDelegateGuard.DELEGATE_CPU

    @Volatile
    private var fallbackReason: String? = null

    @Volatile
    private var initialized: Boolean = false

    @Volatile
    private var shutDown: Boolean = false

    private var appliedEngineProfile: String = "basic"
    private var poseLandmarker: PoseLandmarker? = null
    private var faceLandmarker: FaceLandmarker? = null
    private var reusableRgbaBuffer: ByteBuffer? = null
    private var poseGpuProbeFramesRemaining: Int = 0
    private var faceGpuProbeFramesRemaining: Int = 0
    private var frameIdCounter: Long = 0L
    private var lastPoseTimestampMs: Long = 0L
    private var lastFaceTimestampMs: Long = 0L
    private var lastAuxFaceRunMs: Long = 0L

    fun initEngine(): EngineInitResult {
        onStatusChanged("loading", null, "Loading ML engine")
        val result = synchronized(modelLock) {
            initEngineLocked()
        }
        onStatusChanged(result.status, result.fallbackReason, result.message)
        return result
    }

    private fun initEngineLocked(): EngineInitResult {
        if (shutDown) {
            return EngineInitResult("error", "error", "shut_down", "ML processor shut down")
        }
        closePoseLandmarker()
        closeFaceLandmarker()
        lastPoseTimestampMs = 0L
        lastFaceTimestampMs = 0L
        lastAuxFaceRunMs = 0L

        val cfg = desiredConfig
        val numPoses = resolveNumPoses(cfg.engineProfile)
        val decision = delegateGuard.resolveDelegate()

        if (decision.delegate == MlDelegateGuard.DELEGATE_GPU) {
            val gpuAttempt = tryCreatePoseLandmarker(Delegate.GPU, numPoses, bracketProbe = true)
            if (gpuAttempt != null) {
                poseLandmarker = gpuAttempt
                appliedEngineProfile = cfg.engineProfile
                activeDelegate = MlDelegateGuard.DELEGATE_GPU
                fallbackReason = null
                val probeCount = if (decision.shouldBracketGpu) GPU_PROBE_FRAME_COUNT else 0
                poseGpuProbeFramesRemaining = probeCount
                faceGpuProbeFramesRemaining = probeCount
                initialized = true
                return EngineInitResult("gpu", "gpu", null, "Native GPU")
            }
            delegateGuard.recordGpuRuntimeFailure("gpu_init_error")
            val cpuFallback = tryCreatePoseLandmarker(Delegate.CPU, numPoses, bracketProbe = false)
            if (cpuFallback != null) {
                poseLandmarker = cpuFallback
                appliedEngineProfile = cfg.engineProfile
                activeDelegate = MlDelegateGuard.DELEGATE_CPU
                fallbackReason = "gpu_init_error"
                poseGpuProbeFramesRemaining = 0
                faceGpuProbeFramesRemaining = 0
                initialized = true
                return EngineInitResult("cpu", "cpu", "gpu_init_error", "Native CPU fallback")
            }
            activeDelegate = "error"
            fallbackReason = "gpu_init_error"
            initialized = false
            return EngineInitResult("error", "error", "gpu_init_error", "ML engine init failed")
        }

        val cpuAttempt = tryCreatePoseLandmarker(Delegate.CPU, numPoses, bracketProbe = false)
        if (cpuAttempt != null) {
            poseLandmarker = cpuAttempt
            appliedEngineProfile = cfg.engineProfile
            activeDelegate = MlDelegateGuard.DELEGATE_CPU
            fallbackReason = decision.fallbackReason
            poseGpuProbeFramesRemaining = 0
            faceGpuProbeFramesRemaining = 0
            initialized = true
            return EngineInitResult("cpu", "cpu", decision.fallbackReason, "Native CPU")
        }

        activeDelegate = "error"
        fallbackReason = decision.fallbackReason ?: "init_error"
        initialized = false
        return EngineInitResult("error", "error", fallbackReason, "ML engine init failed")
    }

    fun updateConfig(config: MlConfig) {
        if (shutDown) return
        if (config.configRevision > 0L && config.configRevision < desiredConfig.configRevision) return
        desiredConfig = config
        if (initialized) {
            synchronized(modelLock) {
                if (!shutDown && initialized && activeDelegate != "error") {
                    syncModelsForConfig(config)
                }
            }
        }
    }

    fun markShutDown() {
        shutDown = true
    }

    fun getDiagnostics(): Pair<String, String?> {
        return if (initialized || activeDelegate == "error") {
            Pair(activeDelegate, fallbackReason)
        } else {
            delegateGuard.getCurrentStatus()
        }
    }

    fun resetTimestamps() {
        lastAuxFaceRunMs = 0L
    }

    fun shutdown() {
        shutDown = true
        synchronized(modelLock) {
            closePoseLandmarker()
            closeFaceLandmarker()
            reusableRgbaBuffer = null
            initialized = false
            poseGpuProbeFramesRemaining = 0
            faceGpuProbeFramesRemaining = 0
            lastPoseTimestampMs = 0L
            lastFaceTimestampMs = 0L
            lastAuxFaceRunMs = 0L
        }
    }

    fun processFrame(imageProxy: ImageProxy, sessionId: Long, connectGen: Long): JSObject? {
        var mpImage: MPImage? = null
        try {
            if (shutDown) return null
            return synchronized(modelLock) {
                val cfg = desiredConfig
                if (shutDown || !initialized || activeDelegate == "error") return@synchronized null

                syncModelsForConfig(cfg)
                if (cfg.activeModel == "none") return@synchronized null

                val rawW = imageProxy.width
                val rawH = imageProxy.height
                if (rawW <= 0 || rawH <= 0 || imageProxy.planes.isEmpty()) return@synchronized null

                val plane = imageProxy.planes[0]
                if (plane.pixelStride != 4 || plane.rowStride < rawW * 4) return@synchronized null

                val crop = imageProxy.cropRect
                val left = crop.left.coerceIn(0, rawW)
                val top = crop.top.coerceIn(0, rawH)
                val right = crop.right.coerceIn(left, rawW)
                val bottom = crop.bottom.coerceIn(top, rawH)
                val cropW = right - left
                val cropH = bottom - top
                if (cropW <= 0 || cropH <= 0) return@synchronized null

                val rgbaBuf = copyCroppedRgba(plane, rawW, left, top, right, bottom, cropW, cropH)
                    ?: return@synchronized null

                val rotationDegrees = NativeFrameMetrics.normalizeRotation(imageProxy.imageInfo.rotationDegrees)
                val (uprightW, uprightH) = NativeFrameMetrics.uprightDimensions(cropW, cropH, rotationDegrees)
                val sensorTsMs = resolveSensorTimestampMs(imageProxy)
                val processingOptions = ImageProcessingOptions.builder()
                    .setRotationDegrees(rotationDegrees)
                    .build()

                mpImage = ByteBufferImageBuilder(rgbaBuf, cropW, cropH, MPImage.IMAGE_FORMAT_RGBA).build()
                frameIdCounter += 1L

                frameMetrics.prepareLightGrid(rgbaBuf, cropW, cropH, rotationDegrees)
                if (cfg.wantSharpness) {
                    frameMetrics.prepareSharpnessGrid(rgbaBuf, cropW, cropH, rotationDegrees)
                }

                when (cfg.activeModel) {
                    "face" -> buildFaceTelemetry(
                        mpImage!!, processingOptions, sensorTsMs, sessionId, connectGen, cfg, uprightW, uprightH, rotationDegrees
                    )
                    "pose" -> buildPoseTelemetry(
                        mpImage!!, processingOptions, sensorTsMs, sessionId, connectGen, cfg, uprightW, uprightH, rotationDegrees
                    )
                    else -> null
                }
            }
        } catch (_: Throwable) {
            return null
        } finally {
            try {
                mpImage?.close()
            } catch (_: Throwable) {
                // Игнорируем ошибку закрытия MPImage
            }
            try {
                imageProxy.close()
            } catch (_: Throwable) {
                // Игнорируем ошибку закрытия ImageProxy
            }
        }
    }

    private fun buildPoseTelemetry(
        mpImage: MPImage,
        processingOptions: ImageProcessingOptions,
        sensorTsMs: Long,
        sessionId: Long,
        connectGen: Long,
        cfg: MlConfig,
        uprightW: Int,
        uprightH: Int,
        rotationDegrees: Int
    ): JSObject {
        val poseTs = nextPoseTimestamp(sensorTsMs)
        val poseResult = detectPoseWithGuard(mpImage, processingOptions, poseTs)

        val candidatesFlat = JSArray()
        val worldCandidatesFlat = JSArray()
        val lightByCandidate = JSArray()
        val sharpnessByCandidate = if (cfg.wantSharpness) JSArray() else null

        val poses = poseResult?.landmarks().orEmpty()
        val worlds = poseResult?.worldLandmarks().orEmpty()
        val count = minOf(poses.size, MAX_VIDEO_POSES)

        for (i in 0 until count) {
            val lms = poses[i]
            val poolArr = candidateFlatPool[i]
            val encodedPose = encodeNormalizedLandmarks(lms, poolArr, rotationDegrees)
            candidatesFlat.put(encodedPose)

            val worldLms = if (i < worlds.size) worlds[i] else emptyList()
            worldCandidatesFlat.put(encodeWorldLandmarks(worldLms, rotationDegrees))

            val validPool = if (lms.size >= POSE_LANDMARK_COUNT) poolArr else null
            lightByCandidate.put(frameMetrics.computeLightFromPreparedGrid(validPool).toJSObject())
            if (sharpnessByCandidate != null) {
                sharpnessByCandidate.put(
                    frameMetrics.computeSharpnessFromPreparedGrid(validPool).toJSObject()
                )
            }
        }

        val frameLightFallback = frameMetrics.computeLightFromPreparedGrid(null).toJSObject()
        val frameSharpnessFallback = if (cfg.wantSharpness) {
            frameMetrics.computeSharpnessFromPreparedGrid(null).toJSObject()
        } else {
            null
        }

        var auxFaceObj: JSObject? = null
        if (cfg.wantAuxFace && (lastAuxFaceRunMs == 0L || sensorTsMs - lastAuxFaceRunMs >= AUX_FACE_INTERVAL_MS)) {
            lastAuxFaceRunMs = sensorTsMs
            val faceTs = nextFaceTimestamp(sensorTsMs)
            val faceRes = detectFaceWithGuard(mpImage, processingOptions, faceTs)
            auxFaceObj = encodeFaceResult(faceRes, mode = "aux", timestampMs = faceTs, rotationDegrees = rotationDegrees)
        }

        val packet = JSObject()
            .put("sessionId", sessionId)
            .put("connectGen", connectGen)
            .put("frameId", frameIdCounter)
            .put("configRevision", cfg.configRevision)
            .put("sensorTimestampMs", sensorTsMs)
            .put("activeModel", "pose")
            .put("frameDims", JSObject().put("width", uprightW).put("height", uprightH))
            .put("candidatesFlat", candidatesFlat)
            .put("worldCandidatesFlat", worldCandidatesFlat)
            .put("face", auxFaceObj ?: JSONObject.NULL)
            .put("lightByCandidate", lightByCandidate)
            .put("frameLightFallback", frameLightFallback)

        if (sharpnessByCandidate != null && frameSharpnessFallback != null) {
            packet.put("sharpnessByCandidate", sharpnessByCandidate)
            packet.put("frameSharpnessFallback", frameSharpnessFallback)
        }
        return packet
    }

    private fun buildFaceTelemetry(
        mpImage: MPImage,
        processingOptions: ImageProcessingOptions,
        sensorTsMs: Long,
        sessionId: Long,
        connectGen: Long,
        cfg: MlConfig,
        uprightW: Int,
        uprightH: Int,
        rotationDegrees: Int
    ): JSObject {
        val faceTs = nextFaceTimestamp(sensorTsMs)
        val faceRes = detectFaceWithGuard(mpImage, processingOptions, faceTs)
        val faceObj = encodeFaceResult(faceRes, mode = "full", timestampMs = faceTs, rotationDegrees = rotationDegrees)
        val frameLightFallback = frameMetrics.computeLightFromPreparedGrid(null).toJSObject()

        val packet = JSObject()
            .put("sessionId", sessionId)
            .put("connectGen", connectGen)
            .put("frameId", frameIdCounter)
            .put("configRevision", cfg.configRevision)
            .put("sensorTimestampMs", sensorTsMs)
            .put("activeModel", "face")
            .put("frameDims", JSObject().put("width", uprightW).put("height", uprightH))
            .put("candidatesFlat", JSArray())
            .put("worldCandidatesFlat", JSArray())
            .put("face", faceObj ?: JSONObject.NULL)
            .put("lightByCandidate", JSArray())
            .put("frameLightFallback", frameLightFallback)

        if (cfg.wantSharpness) {
            packet.put("sharpnessByCandidate", JSArray())
            packet.put(
                "frameSharpnessFallback",
                frameMetrics.computeSharpnessFromPreparedGrid(null).toJSObject()
            )
        }
        return packet
    }

    private fun syncModelsForConfig(cfg: MlConfig) {
        if (cfg.activeModel != "face" && !cfg.wantAuxFace && cfg.engineProfile == "basic") {
            if (faceLandmarker != null) {
                closeFaceLandmarker()
                lastFaceTimestampMs = 0L
                lastAuxFaceRunMs = 0L
            }
        }
        if (cfg.engineProfile != appliedEngineProfile) {
            recreatePoseLandmarkerForProfile(cfg.engineProfile)
        }
    }

    private fun recreatePoseLandmarkerForProfile(engineProfile: String) {
        closePoseLandmarker()
        val numPoses = resolveNumPoses(engineProfile)
        val wantGpu = activeDelegate == MlDelegateGuard.DELEGATE_GPU && !delegateGuard.isGpuBlocked()
        if (wantGpu) {
            val gpuInstance = tryCreatePoseLandmarker(Delegate.GPU, numPoses, bracketProbe = true)
            if (gpuInstance != null) {
                poseLandmarker = gpuInstance
                appliedEngineProfile = engineProfile
                return
            }
            handleGpuRuntimeFallback("gpu_init_error", engineProfile)
            return
        }
        poseLandmarker = tryCreatePoseLandmarker(Delegate.CPU, numPoses, bracketProbe = false)
        appliedEngineProfile = engineProfile
    }

    private fun ensureFaceLandmarker(): FaceLandmarker? {
        faceLandmarker?.let { return it }
        val wantGpu = activeDelegate == MlDelegateGuard.DELEGATE_GPU && !delegateGuard.isGpuBlocked()
        if (wantGpu) {
            val gpuFace = tryCreateFaceLandmarker(Delegate.GPU, bracketProbe = true)
            if (gpuFace != null) {
                faceLandmarker = gpuFace
                return gpuFace
            }
            handleGpuRuntimeFallback("gpu_init_error", desiredConfig.engineProfile)
        }
        return tryCreateFaceLandmarker(Delegate.CPU, bracketProbe = false)?.also {
            faceLandmarker = it
        }
    }

    private fun detectPoseWithGuard(
        mpImage: MPImage,
        options: ImageProcessingOptions,
        timestampMs: Long
    ): PoseLandmarkerResult? {
        val landmarker = poseLandmarker ?: return null
        var probeMarked = activeDelegate == MlDelegateGuard.DELEGATE_GPU && poseGpuProbeFramesRemaining > 0
        if (probeMarked) delegateGuard.markProbeInFlight(true)
        return try {
            val res = landmarker.detectForVideo(mpImage, options, timestampMs)
            if (probeMarked) poseGpuProbeFramesRemaining -= 1
            res
        } catch (_: Throwable) {
            if (activeDelegate == MlDelegateGuard.DELEGATE_GPU) {
                probeMarked = false
                handleGpuRuntimeFallback("gpu_runtime_error", desiredConfig.engineProfile)
                val retryTs = nextPoseTimestamp(timestampMs)
                try {
                    poseLandmarker?.detectForVideo(mpImage, options, retryTs)
                } catch (_: Throwable) {
                    null
                }
            } else {
                null
            }
        } finally {
            if (probeMarked) delegateGuard.markProbeInFlight(false)
        }
    }

    private fun detectFaceWithGuard(
        mpImage: MPImage,
        options: ImageProcessingOptions,
        timestampMs: Long
    ): FaceLandmarkerResult? {
        val landmarker = ensureFaceLandmarker() ?: return null
        var probeMarked = activeDelegate == MlDelegateGuard.DELEGATE_GPU && faceGpuProbeFramesRemaining > 0
        if (probeMarked) delegateGuard.markProbeInFlight(true)
        return try {
            val res = landmarker.detectForVideo(mpImage, options, timestampMs)
            if (probeMarked) faceGpuProbeFramesRemaining -= 1
            res
        } catch (_: Throwable) {
            if (activeDelegate == MlDelegateGuard.DELEGATE_GPU) {
                probeMarked = false
                handleGpuRuntimeFallback("gpu_runtime_error", desiredConfig.engineProfile)
                val retryFace = ensureFaceLandmarker() ?: return null
                val retryTs = nextFaceTimestamp(timestampMs)
                try {
                    retryFace.detectForVideo(mpImage, options, retryTs)
                } catch (_: Throwable) {
                    null
                }
            } else {
                null
            }
        } finally {
            if (probeMarked) delegateGuard.markProbeInFlight(false)
        }
    }

    private fun handleGpuRuntimeFallback(reason: String, targetProfile: String) {
        delegateGuard.recordGpuRuntimeFailure(reason)
        poseGpuProbeFramesRemaining = 0
        faceGpuProbeFramesRemaining = 0
        fallbackReason = reason
        closePoseLandmarker()
        closeFaceLandmarker()
        val cpuPose = tryCreatePoseLandmarker(
            Delegate.CPU,
            resolveNumPoses(targetProfile),
            bracketProbe = false
        )
        if (cpuPose == null) {
            activeDelegate = "error"
            initialized = false
            onStatusChanged("error", reason, "ML engine CPU fallback failed")
            return
        }
        poseLandmarker = cpuPose
        activeDelegate = MlDelegateGuard.DELEGATE_CPU
        appliedEngineProfile = targetProfile
        onStatusChanged("cpu", reason, "Native CPU fallback")
    }

    private fun tryCreatePoseLandmarker(
        delegate: Delegate,
        numPoses: Int,
        bracketProbe: Boolean
    ): PoseLandmarker? {
        if (bracketProbe) delegateGuard.markProbeInFlight(true)
        return try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath(POSE_LITE_ASSET)
                .setDelegate(delegate)
                .build()
            val options = PoseLandmarker.PoseLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.VIDEO)
                .setNumPoses(numPoses)
                .setMinPoseDetectionConfidence(VIDEO_POSE_CONFIDENCE)
                .setMinPosePresenceConfidence(VIDEO_POSE_CONFIDENCE)
                .setOutputSegmentationMasks(false)
                .build()
            PoseLandmarker.createFromOptions(appContext, options)
        } catch (_: Throwable) {
            null
        } finally {
            if (bracketProbe) delegateGuard.markProbeInFlight(false)
        }
    }

    private fun tryCreateFaceLandmarker(delegate: Delegate, bracketProbe: Boolean): FaceLandmarker? {
        if (bracketProbe) delegateGuard.markProbeInFlight(true)
        return try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath(FACE_MODEL_ASSET)
                .setDelegate(delegate)
                .build()
            val options = FaceLandmarker.FaceLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.VIDEO)
                .setNumFaces(1)
                .setMinFaceDetectionConfidence(VIDEO_FACE_CONFIDENCE)
                .setMinFacePresenceConfidence(VIDEO_FACE_CONFIDENCE)
                .setMinTrackingConfidence(VIDEO_FACE_CONFIDENCE)
                .setOutputFaceBlendshapes(true)
                .setOutputFacialTransformationMatrixes(true)
                .build()
            FaceLandmarker.createFromOptions(appContext, options)
        } catch (_: Throwable) {
            null
        } finally {
            if (bracketProbe) delegateGuard.markProbeInFlight(false)
        }
    }

    private fun copyCroppedRgba(
        plane: ImageProxy.PlaneProxy,
        rawW: Int,
        left: Int,
        top: Int,
        right: Int,
        bottom: Int,
        cropW: Int,
        cropH: Int
    ): ByteBuffer? {
        val requiredBytes = cropW * cropH * 4
        val rowBytes = cropW * 4
        val rowStride = plane.rowStride
        val src = plane.buffer
        val savedPos = src.position()
        val savedLimit = src.limit()
        val maxNeeded = savedPos + (bottom - 1) * rowStride + left * 4 + rowBytes
        if (maxNeeded > savedLimit || requiredBytes <= 0) return null

        var dst = reusableRgbaBuffer
        if (dst == null || dst.capacity() != requiredBytes) {
            dst = ByteBuffer.allocateDirect(requiredBytes)
            reusableRgbaBuffer = dst
        }
        dst.clear()
        try {
            if (cropW == rawW && left == 0 && rowStride == rowBytes) {
                val start = savedPos + top * rowStride
                src.limit(start + requiredBytes)
                src.position(start)
                dst.put(src)
            } else {
                for (row in top until bottom) {
                    val rowStart = savedPos + row * rowStride + left * 4
                    src.limit(rowStart + rowBytes)
                    src.position(rowStart)
                    dst.put(src)
                }
            }
        } finally {
            src.limit(savedLimit)
            src.position(savedPos)
        }
        dst.rewind()
        return dst
    }

    private fun encodeNormalizedLandmarks(
        landmarks: List<NormalizedLandmark>,
        poolOut: FloatArray?,
        rotationDegrees: Int
    ): JSArray {
        val arr = JSArray()
        for ((idx, lm) in landmarks.withIndex()) {
            val (x, y) = rotateNormalizedToUpright(safeFloat(lm.x()), safeFloat(lm.y()), rotationDegrees)
            val z = safeFloat(lm.z())
            val optVis = lm.visibility()
            val vis = safeFloat(if (optVis.isPresent) optVis.get() else 1f)
            arr.put(roundTelemetryDouble(x))
            arr.put(roundTelemetryDouble(y))
            arr.put(roundTelemetryDouble(z))
            arr.put(roundTelemetryDouble(vis))
            if (poolOut != null && idx < POSE_LANDMARK_COUNT) {
                val off = idx * 4
                poolOut[off] = x
                poolOut[off + 1] = y
                poolOut[off + 2] = z
                poolOut[off + 3] = vis
            }
        }
        return arr
    }

    private fun encodeWorldLandmarks(landmarks: List<Landmark>, rotationDegrees: Int): JSArray {
        val arr = JSArray()
        for (lm in landmarks) {
            val (x, y) = rotateWorldToUpright(safeFloat(lm.x()), safeFloat(lm.y()), rotationDegrees)
            val optVis = lm.visibility()
            val vis = safeFloat(if (optVis.isPresent) optVis.get() else 1f)
            arr.put(roundTelemetryDouble(x))
            arr.put(roundTelemetryDouble(y))
            arr.put(roundTelemetryDouble(safeFloat(lm.z())))
            arr.put(roundTelemetryDouble(vis))
        }
        return arr
    }

    private fun encodeFaceResult(
        result: FaceLandmarkerResult?,
        mode: String,
        timestampMs: Long,
        rotationDegrees: Int
    ): JSObject? {
        if (result == null) return null
        val faceLms = result.faceLandmarks().firstOrNull()
        val optBs = result.faceBlendshapes()
        val blendshapesList = if (optBs.isPresent) optBs.get().firstOrNull() else null
        val optMat = result.facialTransformationMatrixes()
        val matrix = if (optMat.isPresent) optMat.get().firstOrNull() else null
        if (faceLms.isNullOrEmpty() && blendshapesList.isNullOrEmpty() && (matrix == null || matrix.size < 16)) {
            return null
        }

        val obj = JSObject()
            .put("mode", mode)
            .put("timestampMs", timestampMs)

        if (!faceLms.isNullOrEmpty()) {
            if (mode == "full") {
                obj.put("landmarksFlat", encodeNormalizedLandmarks(faceLms, null, rotationDegrees))
            } else {
                val eyeArr = JSArray()
                for (idx in AI29_EYE_INDICES) {
                    if (idx !in faceLms.indices) continue
                    val pt = faceLms[idx]
                    val (ux, uy) = rotateNormalizedToUpright(safeFloat(pt.x()), safeFloat(pt.y()), rotationDegrees)
                    eyeArr.put(
                        JSObject()
                            .put("index", idx)
                            .put("x", roundTelemetryDouble(ux))
                            .put("y", roundTelemetryDouble(uy))
                            .put("z", roundTelemetryDouble(safeFloat(pt.z())))
                    )
                }
                obj.put("eyeLandmarks", eyeArr)
            }
        }

        if (!blendshapesList.isNullOrEmpty()) {
            val bsArr = JSArray()
            for (cat in blendshapesList) {
                bsArr.put(
                    JSObject()
                        .put("categoryName", cat.categoryName())
                        .put("score", roundTelemetryDouble(safeFloat(cat.score())))
                )
            }
            obj.put("blendshapes", bsArr)
        }

        if (matrix != null && matrix.size >= 16) {
            val uprightMat = rotateFaceMatrixToUpright(matrix, rotationDegrees)
            val matArr = JSArray()
            for (i in 0 until 16) {
                matArr.put(roundTelemetryDouble(safeFloat(uprightMat[i])))
            }
            obj.put("transformationMatrix", matArr)
        }
        return obj
    }

    private fun resolveNumPoses(engineProfile: String): Int =
        if (engineProfile == "advanced") MAX_VIDEO_POSES else 1

    private fun resolveSensorTimestampMs(imageProxy: ImageProxy): Long {
        val fromSensor = imageProxy.imageInfo.timestamp / 1_000_000L
        return if (fromSensor > 0L) fromSensor else SystemClock.elapsedRealtime()
    }

    private fun nextPoseTimestamp(sensorTsMs: Long): Long {
        val next = maxOf(lastPoseTimestampMs + 1L, sensorTsMs)
        lastPoseTimestampMs = next
        return next
    }

    private fun nextFaceTimestamp(sensorTsMs: Long): Long {
        val next = maxOf(lastFaceTimestampMs + 1L, sensorTsMs)
        lastFaceTimestampMs = next
        return next
    }

    private fun safeFloat(v: Float): Float = if (v.isFinite()) v else 0f

    private fun closePoseLandmarker() {
        try {
            poseLandmarker?.close()
        } catch (_: Throwable) {
            // Игнорируем ошибку закрытия PoseLandmarker
        } finally {
            poseLandmarker = null
        }
    }

    private fun closeFaceLandmarker() {
        try {
            faceLandmarker?.close()
        } catch (_: Throwable) {
            // Игнорируем ошибку закрытия FaceLandmarker
        } finally {
            faceLandmarker = null
        }
    }
}
