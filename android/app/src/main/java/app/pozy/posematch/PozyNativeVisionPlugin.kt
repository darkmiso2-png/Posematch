package app.pozy.posematch

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.components.containers.Landmark
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

@CapacitorPlugin(name = "PozyNativeVision")
class PozyNativeVisionPlugin : Plugin() {

    private data class ImageSession(
        val sessionId: String,
        val attemptId: String,
        val bitmap: Bitmap,
        var lastAccessMs: Long
    )

    private data class CropRectNorm(
        val sx: Double,
        val sy: Double,
        val sw: Double,
        val sh: Double
    )

    companion object {
        private const val POSE_LITE_ASSET = "models/pose_landmarker_lite.task"
        private const val FACE_MODEL_ASSET = "models/face_landmarker.task"
        private const val IMAGE_POSE_CONFIDENCE = 0.2f
        private const val IMAGE_FACE_CONFIDENCE = 0.4f
        private const val MAX_SESSIONS = 2
        private const val SESSION_TTL_MS = 60_000L
        private const val MAX_DATA_BYTES = 20 * 1024 * 1024
        private const val MAX_IMAGE_PIXELS = 24_000_000L
        private const val MAX_SESSION_DIM = 2048
        private const val MAX_STEP_DIM = 1024
        private val ALPHA_RESCUE_COLOR = Color.rgb(158, 158, 158)
        private val SAFE_SEGMENT_RE = Regex("^[A-Za-z0-9._-]{1,128}$")

        private val SHADOW_BOOST_LUT: IntArray by lazy {
            val gamma = 0.72
            val shadowLift = 0.08
            val guard = 0.78
            val span = 1.0 - guard
            IntArray(256) { i ->
                val t = i / 255.0
                val lifted = t.pow(gamma) + shadowLift * (1.0 - t).pow(2.0)
                var out = lifted
                if (t > guard) {
                    val f = ((t - guard) / span).coerceIn(0.0, 1.0)
                    val s = f * f * (3.0 - 2.0 * f)
                    out = lifted * (1.0 - s) + t * s
                }
                (out.coerceIn(0.0, 1.0) * 255.0).roundToInt().coerceIn(0, 255)
            }
        }
    }

    private val visionExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val sessions = LinkedHashMap<String, ImageSession>(4, 0.75f, true)
    private var litePose: PoseLandmarker? = null
    private var heavyPose: PoseLandmarker? = null
    private var faceImage: FaceLandmarker? = null
    private var cutoutEngine: NativeCutoutEngine? = null

    override fun handleOnDestroy() {
        runVision {
            disposeAllResourcesOnExecutor()
        }
        visionExecutor.shutdown()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun openImageSession(call: PluginCall) {
        val attemptId = call.getString("attemptId")?.trim().orEmpty()
        val sourceType = call.getString("sourceType")?.trim().orEmpty()
        val source = call.getString("source").orEmpty()
        val maxDim = (call.getInt("maxDim") ?: MAX_SESSION_DIM).coerceIn(64, MAX_SESSION_DIM)
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(JSObject().put("ok", false).put("error", "no_context"))
            return
        }

        runVision(onRejected = {
            call.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
        }) {
            pruneExpiredSessions()
            val bmp = loadSourceBitmap(appCtx, sourceType, source, maxDim, fillAlphaGray = true)
            if (bmp == null) {
                call.resolve(JSObject().put("ok", false).put("error", "invalid_source"))
                return@runVision
            }
            if (attemptId.isNotEmpty()) {
                evictSessionsByAttempt(attemptId)
            }
            while (sessions.size >= MAX_SESSIONS) {
                evictEldestSession()
            }
            val sessionId = "vs_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 8)}"
            sessions[sessionId] = ImageSession(
                sessionId = sessionId,
                attemptId = attemptId,
                bitmap = bmp,
                lastAccessMs = SystemClock.elapsedRealtime()
            )
            call.resolve(
                JSObject()
                    .put("ok", true)
                    .put("sessionId", sessionId)
                    .put("width", bmp.width)
                    .put("height", bmp.height)
            )
        }
    }

    @PluginMethod
    fun detectPoseStep(call: PluginCall) {
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val requestedModel = if (call.getString("model") == "heavy") "heavy" else "lite"
        val rotationDeg = NativeFrameMetrics.normalizeRotation(call.getInt("rotationDeg") ?: 0)
        val flipHorizontal = call.getBoolean("flipHorizontal") ?: false
        val padRatio = (call.getDouble("padRatio") ?: 0.0).coerceIn(0.0, 0.5)
        val shadowBoost = call.getBoolean("shadowBoost") ?: false
        val cropRect = parseCropRect(call.getObject("cropRect"))
        val triggerHeavyDl = call.getBoolean("triggerBackgroundHeavyDownload") ?: false
        val timeoutMs = (call.getInt("timeoutMs") ?: 0).toLong()
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(JSObject().put("ok", false).put("usedModel", requestedModel).put("error", "no_context"))
            return
        }

        runVision(onRejected = {
            call.resolve(JSObject().put("ok", false).put("usedModel", requestedModel).put("error", "plugin_destroyed"))
        }) {
            pruneExpiredSessions()
            val session = sessions[sessionId]
            if (session == null || session.bitmap.isRecycled) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("usedModel", requestedModel)
                        .put("error", "session_not_found")
                )
                return@runVision
            }
            session.lastAccessMs = SystemClock.elapsedRealtime()
            val startMs = SystemClock.elapsedRealtime()

            val landmarker = if (requestedModel == "heavy") {
                ensureHeavyPoseLandmarker(appCtx) ?: run {
                    val started = if (triggerHeavyDl) {
                        HeavyModelDownloader.startBackgroundDownload(appCtx)
                    } else {
                        false
                    }
                    call.resolve(
                        JSObject()
                            .put("ok", false)
                            .put("usedModel", "heavy")
                            .put("heavyMissing", true)
                            .put("downloadStarted", started)
                            .put("timedOut", false)
                    )
                    return@runVision
                }
            } else {
                ensureLitePoseLandmarker(appCtx)
            }

            if (landmarker == null) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("usedModel", requestedModel)
                        .put("timedOut", false)
                        .put("error", "model_init_failed")
                )
                return@runVision
            }
            if (timeoutMs > 0L && (SystemClock.elapsedRealtime() - startMs) >= timeoutMs) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("usedModel", requestedModel)
                        .put("timedOut", true)
                        .put("error", "timeout")
                )
                return@runVision
            }

            var stepBitmap: Bitmap? = null
            var mpImage: MPImage? = null
            try {
                stepBitmap = ensureDetachedStepBitmap(
                    session.bitmap,
                    buildStepBitmap(
                        session.bitmap, cropRect, rotationDeg, flipHorizontal, padRatio, shadowBoost
                    )
                )
                mpImage = BitmapImageBuilder(stepBitmap).build()
                val result = landmarker.detect(mpImage)
                if (timeoutMs > 0L && (SystemClock.elapsedRealtime() - startMs) >= timeoutMs) {
                    call.resolve(
                        JSObject()
                            .put("ok", false)
                            .put("usedModel", requestedModel)
                            .put("timedOut", true)
                            .put("error", "timeout")
                    )
                    return@runVision
                }
                val pose = result?.landmarks()?.firstOrNull()
                if (pose.isNullOrEmpty()) {
                    call.resolve(
                        JSObject()
                            .put("ok", false)
                            .put("usedModel", requestedModel)
                            .put("timedOut", false)
                            .put("error", "no_pose_detected")
                    )
                    return@runVision
                }
                val world = result.worldLandmarks()?.firstOrNull().orEmpty()
                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("usedModel", requestedModel)
                        .put("landmarksFlat", encodeNormalized(pose))
                        .put("worldLandmarksFlat", encodeWorld(world))
                )
            } catch (t: Throwable) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("usedModel", requestedModel)
                        .put("timedOut", false)
                        .put("error", t.message ?: "pose_detect_failed")
                )
            } finally {
                try {
                    mpImage?.close()
                } catch (_: Throwable) {
                    // Игнорируем ошибку закрытия MPImage
                }
                if (stepBitmap != null && stepBitmap !== session.bitmap && !stepBitmap.isRecycled) {
                    stepBitmap.recycle()
                }
            }
        }
    }

    @PluginMethod
    fun detectFaceStep(call: PluginCall) {
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val padRatio = (call.getDouble("padRatio") ?: 0.0).coerceIn(0.0, 0.5)
        val cropRect = parseCropRect(call.getObject("cropRect"))
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(JSObject().put("ok", false).put("found", false).put("error", "no_context"))
            return
        }

        runVision(onRejected = {
            call.resolve(JSObject().put("ok", false).put("found", false).put("error", "plugin_destroyed"))
        }) {
            pruneExpiredSessions()
            val session = sessions[sessionId]
            if (session == null || session.bitmap.isRecycled) {
                call.resolve(JSObject().put("ok", false).put("found", false).put("error", "session_not_found"))
                return@runVision
            }
            session.lastAccessMs = SystemClock.elapsedRealtime()
            val landmarker = ensureFaceImageLandmarker(appCtx)
            if (landmarker == null) {
                call.resolve(JSObject().put("ok", false).put("found", false).put("error", "face_model_init_failed"))
                return@runVision
            }

            var stepBitmap: Bitmap? = null
            var mpImage: MPImage? = null
            try {
                stepBitmap = ensureDetachedStepBitmap(
                    session.bitmap,
                    buildStepBitmap(session.bitmap, cropRect, 0, false, padRatio, false)
                )
                mpImage = BitmapImageBuilder(stepBitmap).build()
                val res = landmarker.detect(mpImage)
                val faceLms = res?.faceLandmarks()?.firstOrNull()
                if (faceLms.isNullOrEmpty()) {
                    call.resolve(JSObject().put("ok", true).put("found", false))
                    return@runVision
                }
                val out = JSObject()
                    .put("ok", true)
                    .put("found", true)
                    .put("faceLandmarksFlat", encodeNormalized(faceLms))

                val optBs = res.faceBlendshapes()
                if (optBs.isPresent && optBs.get().isNotEmpty()) {
                    val bsArr = JSArray()
                    for (cat in optBs.get()[0]) {
                        bsArr.put(
                            JSObject()
                                .put("categoryName", cat.categoryName())
                                .put("score", safeFloat(cat.score()).toDouble())
                        )
                    }
                    out.put("blendshapes", bsArr)
                }
                val optMat = res.facialTransformationMatrixes()
                if (optMat.isPresent && optMat.get().isNotEmpty()) {
                    val mat = optMat.get()[0]
                    if (mat.size >= 16) {
                        val matArr = JSArray()
                        for (i in 0 until 16) matArr.put(safeFloat(mat[i]).toDouble())
                        out.put("transformationMatrix", matArr)
                    }
                }
                call.resolve(out)
            } catch (t: Throwable) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("found", false)
                        .put("error", t.message ?: "face_detect_failed")
                )
            } finally {
                try {
                    mpImage?.close()
                } catch (_: Throwable) {
                    // Игнорируем ошибку закрытия MPImage
                }
                if (stepBitmap != null && stepBitmap !== session.bitmap && !stepBitmap.isRecycled) {
                    stepBitmap.recycle()
                }
            }
        }
    }

    @PluginMethod
    fun closeImageSession(call: PluginCall) {
        val sessionId = call.getString("sessionId")?.trim().orEmpty()
        val attemptId = call.getString("attemptId")?.trim().orEmpty()
        runVision(onRejected = {
            call.resolve(JSObject().put("ok", true))
        }) {
            if (sessionId.isNotEmpty()) {
                sessions.remove(sessionId)?.let { recycleSafe(it.bitmap) }
            }
            if (attemptId.isNotEmpty()) {
                evictSessionsByAttempt(attemptId)
            }
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun segmentCutout(call: PluginCall) {
        val sourceType = call.getString("sourceType")?.trim().orEmpty()
        val source = call.getString("source").orEmpty()
        val maxDim = (call.getInt("maxDim") ?: NativeCutoutEngine.CUTOUT_MAX_DIMENSION)
            .coerceIn(64, NativeCutoutEngine.CUTOUT_MAX_DIMENSION)
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(JSObject().put("ok", false).put("error", "no_context"))
            return
        }

        runVision(onRejected = {
            call.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
        }) {
            // Строго БЕЗ заливки #9E9E9E — сохраняем исходный альфа-канал для вырезки «Призрак»!
            val bmp = loadSourceBitmap(appCtx, sourceType, source, maxDim, fillAlphaGray = false)
            if (bmp == null) {
                call.resolve(JSObject().put("ok", false).put("error", "invalid_source"))
                return@runVision
            }
            try {
                val engine = cutoutEngine ?: NativeCutoutEngine(appCtx).also { cutoutEngine = it }
                val res = engine.segmentBitmap(bmp, maxDim)
                if (!res.ok || res.base64.isNullOrEmpty() || res.mime.isNullOrEmpty()) {
                    call.resolve(JSObject().put("ok", false).put("error", res.error ?: "cutout_failed"))
                    return@runVision
                }
                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("base64", res.base64)
                        .put("mime", res.mime)
                        .put("width", res.width)
                        .put("height", res.height)
                        .put("coverage", res.coverage.toDouble())
                )
            } finally {
                recycleSafe(bmp)
            }
        }
    }

    @PluginMethod
    fun disposeImageModels(call: PluginCall) {
        runVision(onRejected = {
            call.resolve(JSObject().put("ok", true))
        }) {
            disposeAllResourcesOnExecutor()
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun maybePrefetchHeavyOnWifi(call: PluginCall) {
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(JSObject().put("started", false).put("skippedReason", "metered_or_no_wifi"))
            return
        }
        runVision(onRejected = {
            call.resolve(JSObject().put("started", false).put("skippedReason", "metered_or_no_wifi"))
        }) {
            val res = HeavyModelDownloader.maybePrefetchOnWifi(appCtx)
            val out = JSObject().put("started", res.started)
            if (res.alreadyReady) out.put("alreadyReady", true)
            if (res.skippedReason != null) out.put("skippedReason", res.skippedReason)
            call.resolve(out)
        }
    }

    @PluginMethod
    fun getVisionStatus(call: PluginCall) {
        val appCtx = context?.applicationContext
        if (appCtx == null) {
            call.resolve(
                JSObject()
                    .put("heavyModelReady", false)
                    .put("heavyModelBytes", 0)
                    .put("heavyDownloading", false)
                    .put("mlDelegate", "cpu")
            )
            return
        }
        runVision(onRejected = {
            call.resolve(
                JSObject()
                    .put("heavyModelReady", false)
                    .put("heavyModelBytes", 0)
                    .put("heavyDownloading", false)
                    .put("mlDelegate", "cpu")
            )
        }) {
            val status = HeavyModelDownloader.getStatus(appCtx)
            call.resolve(
                JSObject()
                    .put("heavyModelReady", status.ready)
                    .put("heavyModelBytes", status.bytes)
                    .put("heavyDownloading", status.downloading)
                    .put("mlDelegate", "cpu")
            )
        }
    }

    private fun runVision(onRejected: (() -> Unit)? = null, block: () -> Unit) {
        if (visionExecutor.isShutdown) {
            onRejected?.invoke()
            return
        }
        try {
            visionExecutor.execute(block)
        } catch (_: RejectedExecutionException) {
            onRejected?.invoke()
        }
    }

    private fun ensureLitePoseLandmarker(appCtx: Context): PoseLandmarker? {
        litePose?.let { return it }
        return try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath(POSE_LITE_ASSET)
                .setDelegate(Delegate.CPU)
                .build()
            val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.IMAGE)
                .setNumPoses(1)
                .setMinPoseDetectionConfidence(IMAGE_POSE_CONFIDENCE)
                .setMinPosePresenceConfidence(IMAGE_POSE_CONFIDENCE)
                .setOutputSegmentationMasks(false)
                .build()
            PoseLandmarker.createFromOptions(appCtx, opts).also { litePose = it }
        } catch (_: Throwable) {
            null
        }
    }

    private fun ensureHeavyPoseLandmarker(appCtx: Context): PoseLandmarker? {
        heavyPose?.let { return it }
        val buffer = HeavyModelDownloader.loadHeavyModelBuffer(appCtx) ?: return null
        return try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetBuffer(buffer)
                .setDelegate(Delegate.CPU)
                .build()
            val opts = PoseLandmarker.PoseLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.IMAGE)
                .setNumPoses(1)
                .setMinPoseDetectionConfidence(IMAGE_POSE_CONFIDENCE)
                .setMinPosePresenceConfidence(IMAGE_POSE_CONFIDENCE)
                .setOutputSegmentationMasks(false)
                .build()
            PoseLandmarker.createFromOptions(appCtx, opts).also { heavyPose = it }
        } catch (_: Throwable) {
            HeavyModelDownloader.deleteCorruptModel(appCtx)
            null
        }
    }

    private fun ensureFaceImageLandmarker(appCtx: Context): FaceLandmarker? {
        faceImage?.let { return it }
        return try {
            val baseOptions = BaseOptions.builder()
                .setModelAssetPath(FACE_MODEL_ASSET)
                .setDelegate(Delegate.CPU)
                .build()
            val opts = FaceLandmarker.FaceLandmarkerOptions.builder()
                .setBaseOptions(baseOptions)
                .setRunningMode(RunningMode.IMAGE)
                .setNumFaces(1)
                .setMinFaceDetectionConfidence(IMAGE_FACE_CONFIDENCE)
                .setMinFacePresenceConfidence(IMAGE_FACE_CONFIDENCE)
                .setOutputFaceBlendshapes(true)
                .setOutputFacialTransformationMatrixes(true)
                .build()
            FaceLandmarker.createFromOptions(appCtx, opts).also { faceImage = it }
        } catch (_: Throwable) {
            null
        }
    }

    private fun loadSourceBitmap(
        appCtx: Context,
        sourceType: String,
        source: String,
        maxDim: Int,
        fillAlphaGray: Boolean
    ): Bitmap? {
        val bytes = when (sourceType) {
            "asset" -> readSafePublicAssetBytes(appCtx, source)
            "dataUrl" -> decodeDataUrlSafe(source)
            else -> null
        } ?: return null

        val orientation = readExifOrientation(bytes)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val mime = bounds.outMimeType?.lowercase().orEmpty()
        if (mime != "image/jpeg" && mime != "image/png" && mime != "image/webp") {
            return null
        }
        val srcW = bounds.outWidth
        val srcH = bounds.outHeight
        if (srcW <= 0 || srcH <= 0 || srcW.toLong() * srcH.toLong() > MAX_IMAGE_PIXELS) {
            return null
        }

        var sampleSize = 1
        while ((srcW / sampleSize) > maxDim * 2 || (srcH / sampleSize) > maxDim * 2) {
            sampleSize *= 2
        }

        var decoded: Bitmap? = null
        var upright: Bitmap? = null
        return try {
            val opts = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
            val matrix = buildExifAndScaleMatrix(decoded.width, decoded.height, orientation, maxDim)
            upright = if (matrix.isIdentity && decoded.config == Bitmap.Config.ARGB_8888) {
                decoded
            } else {
                Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            }
            if (!fillAlphaGray) {
                val res = if (upright.config == Bitmap.Config.ARGB_8888) {
                    upright
                } else {
                    upright.copy(Bitmap.Config.ARGB_8888, false)
                }
                if (res !== upright) recycleSafe(upright)
                if (res !== decoded && upright !== decoded) recycleSafe(decoded)
                res
            } else {
                val flat = Bitmap.createBitmap(upright.width, upright.height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(flat)
                canvas.drawColor(ALPHA_RESCUE_COLOR)
                canvas.drawBitmap(upright, 0f, 0f, null)
                if (upright !== decoded) recycleSafe(upright)
                recycleSafe(decoded)
                flat
            }
        } catch (_: Throwable) {
            if (upright != null && upright !== decoded) recycleSafe(upright)
            recycleSafe(decoded)
            null
        }
    }

    private fun readSafePublicAssetBytes(appCtx: Context, rawPath: String): ByteArray? {
        val trimmed = rawPath.trim()
        val lower = trimmed.lowercase()
        if (
            trimmed.isEmpty() ||
            trimmed.contains("..") ||
            trimmed.contains("\\") ||
            trimmed.contains("//") ||
            trimmed.contains('\u0000') ||
            lower.contains("%2e") ||
            lower.contains("%2f") ||
            lower.contains("%5c")
        ) {
            return null
        }
        val clean = trimmed.removePrefix("./").removePrefix("/")
        if (!clean.startsWith("assets/images/") && !clean.startsWith("assets/packs/")) return null
        val segments = clean.split("/")
        if (segments.size < 3) return null
        for (seg in segments) {
            if (seg == "." || seg == ".." || !SAFE_SEGMENT_RE.matches(seg)) return null
        }
        return try {
            appCtx.assets.open("public/$clean").use { input ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > MAX_DATA_BYTES) return null
                    out.write(buf, 0, n)
                }
                if (total <= 0) null else out.toByteArray()
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun decodeDataUrlSafe(raw: String): ByteArray? {
        val trimmed = raw.trim()
        if (!trimmed.startsWith("data:", ignoreCase = true)) return null
        val comma = trimmed.indexOf(',')
        if (comma < 0) return null
        val header = trimmed.substring(0, comma).lowercase()
        val validMime = header == "data:image/png;base64" ||
            header == "data:image/jpeg;base64" ||
            header == "data:image/jpg;base64" ||
            header == "data:image/webp;base64"
        if (!validMime) return null
        val payload = trimmed.substring(comma + 1)
        if (payload.length > ((MAX_DATA_BYTES * 4L) / 3L) + 32L) return null
        return try {
            val decoded = Base64.decode(payload, Base64.DEFAULT)
            if (decoded.isEmpty() || decoded.size > MAX_DATA_BYTES) null else decoded
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    /**
     * `BitmapImageContainer.close()` в MediaPipe 0.10.35 вызывает `bitmap.recycle()`.
     * Если `stepBitmap === sessionBitmap`, возвращаем независимую копию, чтобы не уничтожить сессию.
     */
    private fun ensureDetachedStepBitmap(sessionBitmap: Bitmap, candidate: Bitmap): Bitmap {
        if (candidate !== sessionBitmap) return candidate
        return sessionBitmap.copy(Bitmap.Config.ARGB_8888, false)
            ?: throw IllegalStateException("Failed to copy session bitmap for step")
    }

    private fun buildStepBitmap(
        base: Bitmap,
        cropRect: CropRectNorm?,
        rotationDeg: Int,
        flipHorizontal: Boolean,
        padRatio: Double,
        shadowBoost: Boolean
    ): Bitmap {
        var current: Bitmap = base
        var ownsCurrent = false

        try {
            if (cropRect != null) {
                val px = (cropRect.sx * current.width).roundToInt().coerceIn(0, current.width - 1)
                val py = (cropRect.sy * current.height).roundToInt().coerceIn(0, current.height - 1)
                val pw = (cropRect.sw * current.width).roundToInt().coerceIn(1, current.width - px)
                val ph = (cropRect.sh * current.height).roundToInt().coerceIn(1, current.height - py)
                if (px > 0 || py > 0 || pw < current.width || ph < current.height) {
                    val cropped = Bitmap.createBitmap(current, px, py, pw, ph)
                    if (ownsCurrent) recycleSafe(current)
                    current = cropped
                    ownsCurrent = true
                }
            }

            val maxSide = max(current.width, current.height)
            val scale = if (maxSide > MAX_STEP_DIM) MAX_STEP_DIM.toFloat() / maxSide.toFloat() else 1f
            if (rotationDeg != 0 || flipHorizontal || scale < 1f) {
                val matrix = Matrix()
                if (scale < 1f) matrix.postScale(scale, scale)
                if (rotationDeg != 0) matrix.postRotate(rotationDeg.toFloat())
                if (flipHorizontal) matrix.postScale(-1f, 1f)
                val transformed = Bitmap.createBitmap(
                    current, 0, 0, current.width, current.height, matrix, true
                )
                if (ownsCurrent) recycleSafe(current)
                current = transformed
                ownsCurrent = true
            }

            if (padRatio > 0.0) {
                val padX = (current.width * padRatio).roundToInt()
                val padY = (current.height * padRatio).roundToInt()
                if (padX > 0 || padY > 0) {
                    val padded = Bitmap.createBitmap(
                        current.width + padX * 2,
                        current.height + padY * 2,
                        Bitmap.Config.ARGB_8888
                    )
                    val canvas = Canvas(padded)
                    canvas.drawColor(ALPHA_RESCUE_COLOR)
                    canvas.drawBitmap(current, padX.toFloat(), padY.toFloat(), null)
                    if (ownsCurrent) recycleSafe(current)
                    current = padded
                    ownsCurrent = true
                }
            }

            if (shadowBoost) {
                val mutable = if (ownsCurrent && current.isMutable && current.config == Bitmap.Config.ARGB_8888) {
                    current
                } else {
                    current.copy(Bitmap.Config.ARGB_8888, true).also {
                        if (ownsCurrent) recycleSafe(current)
                        ownsCurrent = true
                    }
                }
                applyShadowBoost(mutable)
                current = mutable
            }

            return current
        } catch (t: Throwable) {
            if (ownsCurrent) recycleSafe(current)
            throw t
        }
    }

    private fun applyShadowBoost(bitmap: Bitmap) {
        val w = bitmap.width
        val h = bitmap.height
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
        val lut = SHADOW_BOOST_LUT
        for (i in pixels.indices) {
            val px = pixels[i]
            val a = px and -0x1000000
            val r = lut[(px ushr 16) and 0xFF]
            val g = lut[(px ushr 8) and 0xFF]
            val b = lut[px and 0xFF]
            pixels[i] = a or (r shl 16) or (g shl 8) or b
        }
        bitmap.setPixels(pixels, 0, w, 0, 0, w, h)
    }

    private fun parseCropRect(obj: JSObject?): CropRectNorm? {
        if (obj == null) return null
        val sx = obj.optDouble("sx", Double.NaN)
        val sy = obj.optDouble("sy", Double.NaN)
        val sw = obj.optDouble("sw", Double.NaN)
        val sh = obj.optDouble("sh", Double.NaN)
        if (!sx.isFinite() || !sy.isFinite() || !sw.isFinite() || !sh.isFinite()) return null
        if (sw <= 0.0 || sh <= 0.0) return null
        val cx = sx.coerceIn(0.0, 1.0)
        val cy = sy.coerceIn(0.0, 1.0)
        val cw = min(1.0 - cx, sw)
        val ch = min(1.0 - cy, sh)
        return if (cw > 0.0 && ch > 0.0) CropRectNorm(cx, cy, cw, ch) else null
    }

    private fun readExifOrientation(bytes: ByteArray): Int = try {
        ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
            ExifInterface.TAG_ORIENTATION,
            ExifInterface.ORIENTATION_NORMAL
        )
    } catch (_: Throwable) {
        ExifInterface.ORIENTATION_NORMAL
    }

    private fun buildExifAndScaleMatrix(
        width: Int,
        height: Int,
        orientation: Int,
        maxDim: Int
    ): Matrix {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.postRotate(90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.postRotate(270f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
        }
        val maxSide = max(width, height)
        if (maxSide > maxDim) {
            val s = maxDim.toFloat() / maxSide.toFloat()
            matrix.postScale(s, s)
        }
        return matrix
    }

    private fun pruneExpiredSessions() {
        val now = SystemClock.elapsedRealtime()
        val iter = sessions.entries.iterator()
        while (iter.hasNext()) {
            val entry = iter.next()
            if (now - entry.value.lastAccessMs > SESSION_TTL_MS) {
                recycleSafe(entry.value.bitmap)
                iter.remove()
            }
        }
    }

    private fun evictSessionsByAttempt(attemptId: String) {
        val iter = sessions.entries.iterator()
        while (iter.hasNext()) {
            val entry = iter.next()
            if (entry.value.attemptId == attemptId) {
                recycleSafe(entry.value.bitmap)
                iter.remove()
            }
        }
    }

    private fun evictEldestSession() {
        val firstKey = sessions.keys.firstOrNull() ?: return
        sessions.remove(firstKey)?.let { recycleSafe(it.bitmap) }
    }

    private fun disposeAllResourcesOnExecutor() {
        for (session in sessions.values) recycleSafe(session.bitmap)
        sessions.clear()
        try { litePose?.close() } catch (_: Throwable) {}
        litePose = null
        try { heavyPose?.close() } catch (_: Throwable) {}
        heavyPose = null
        try { faceImage?.close() } catch (_: Throwable) {}
        faceImage = null
        try { cutoutEngine?.close() } catch (_: Throwable) {}
        cutoutEngine = null
    }

    private fun encodeNormalized(landmarks: List<NormalizedLandmark>): JSArray {
        val arr = JSArray()
        for (lm in landmarks) {
            val optVis = lm.visibility()
            val vis = safeFloat(if (optVis.isPresent) optVis.get() else 1f)
            arr.put(safeFloat(lm.x()).toDouble())
            arr.put(safeFloat(lm.y()).toDouble())
            arr.put(safeFloat(lm.z()).toDouble())
            arr.put(vis.toDouble())
        }
        return arr
    }

    private fun encodeWorld(landmarks: List<Landmark>): JSArray {
        val arr = JSArray()
        for (lm in landmarks) {
            val optVis = lm.visibility()
            val vis = safeFloat(if (optVis.isPresent) optVis.get() else 1f)
            arr.put(safeFloat(lm.x()).toDouble())
            arr.put(safeFloat(lm.y()).toDouble())
            arr.put(safeFloat(lm.z()).toDouble())
            arr.put(vis.toDouble())
        }
        return arr
    }

    private fun safeFloat(v: Float): Float = if (v.isFinite()) v else 0f

    private fun recycleSafe(bitmap: Bitmap?) {
        if (bitmap != null && !bitmap.isRecycled) {
            bitmap.recycle()
        }
    }
}
