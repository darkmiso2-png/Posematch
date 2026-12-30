package app.pozy.posematch

import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.util.Base64
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.ByteBufferExtractor
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import java.io.ByteArrayOutputStream
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class NativeCutoutEngine(private val context: Context) {

    data class SoftAlphaMaskResult(
        val alpha: ByteArray,
        val coverage: Float
    )

    data class CutoutResult(
        val ok: Boolean,
        val base64: String? = null,
        val mime: String? = null,
        val width: Int = 0,
        val height: Int = 0,
        val coverage: Float = 0f,
        val error: String? = null
    )

    companion object {
        const val CUTOUT_MIN_COVERAGE = 0.02f
        const val CUTOUT_MAX_DIMENSION = 960
        const val DEFAULT_EDGE_LOW = 0.32f
        const val DEFAULT_EDGE_HIGH = 0.68f
        const val DEFAULT_FEATHER_RADIUS = 1.25f

        private const val POSE_LITE_ASSET = "models/pose_landmarker_lite.task"
        private const val IMAGE_POSE_CONFIDENCE = 0.2f
        private const val WEBP_QUALITY = 88

        fun smoothstep(edge0: Float, edge1: Float, x: Float): Float {
            if (!x.isFinite()) return 0f
            if (edge1 <= edge0) return if (x >= edge1) 1f else 0f
            val t = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
            return t * t * (3f - 2f * t)
        }

        fun computeMaskCoverage(maskData: FloatArray, threshold: Float = 0.5f): Float {
            if (maskData.isEmpty()) return 0f
            var hits = 0
            for (v in maskData) {
                if (v.isFinite() && v >= threshold) hits += 1
            }
            return hits.toFloat() / maskData.size.toFloat()
        }

        fun computeCutoutTargetSize(
            srcW: Int,
            srcH: Int,
            maxDim: Int = CUTOUT_MAX_DIMENSION
        ): Pair<Int, Int> {
            val w = if (srcW > 0) srcW else 1
            val h = if (srcH > 0) srcH else 1
            val cap = if (maxDim > 0) maxDim else CUTOUT_MAX_DIMENSION
            val scale = min(1.0, cap.toDouble() / max(w, h).toDouble())
            return Pair(
                max(1, (w * scale).roundToInt()),
                max(1, (h * scale).roundToInt())
            )
        }

        fun buildSoftAlphaMask(
            maskData: FloatArray,
            maskW: Int,
            maskH: Int,
            targetW: Int,
            targetH: Int,
            edgeLow: Float = DEFAULT_EDGE_LOW,
            edgeHigh: Float = DEFAULT_EDGE_HIGH,
            minCoverage: Float = CUTOUT_MIN_COVERAGE
        ): SoftAlphaMaskResult? {
            if (maskW <= 0 || maskH <= 0 || targetW <= 0 || targetH <= 0) return null
            if (maskData.size < maskW * maskH) return null

            val coverage = computeMaskCoverage(maskData, 0.5f)
            if (coverage < minCoverage) return null

            val total = targetW * targetH
            val alpha = ByteArray(total)

            if (maskW == targetW && maskH == targetH) {
                for (i in 0 until total) {
                    val s = smoothstep(edgeLow, edgeHigh, maskData[i])
                    alpha[i] = (s * 255f).roundToInt().coerceIn(0, 255).toByte()
                }
                return SoftAlphaMaskResult(alpha, coverage)
            }

            val scaleX = maskW.toFloat() / targetW.toFloat()
            val scaleY = maskH.toFloat() / targetH.toFloat()
            for (y in 0 until targetH) {
                val gy = (y + 0.5f) * scaleY - 0.5f
                val y0 = floor(gy).toInt().coerceIn(0, maskH - 1)
                val y1 = min(maskH - 1, y0 + 1)
                val fy = (gy - y0).coerceIn(0f, 1f)
                val row0 = y0 * maskW
                val row1 = y1 * maskW
                val outRow = y * targetW

                for (x in 0 until targetW) {
                    val gx = (x + 0.5f) * scaleX - 0.5f
                    val x0 = floor(gx).toInt().coerceIn(0, maskW - 1)
                    val x1 = min(maskW - 1, x0 + 1)
                    val fx = (gx - x0).coerceIn(0f, 1f)

                    val raw00 = maskData[row0 + x0]
                    val raw10 = maskData[row0 + x1]
                    val raw01 = maskData[row1 + x0]
                    val raw11 = maskData[row1 + x1]
                    val v00 = if (raw00.isFinite()) raw00 else 0f
                    val v10 = if (raw10.isFinite()) raw10 else 0f
                    val v01 = if (raw01.isFinite()) raw01 else 0f
                    val v11 = if (raw11.isFinite()) raw11 else 0f

                    val top = v00 + (v10 - v00) * fx
                    val bot = v01 + (v11 - v01) * fx
                    val value = top + (bot - top) * fy
                    val s = smoothstep(edgeLow, edgeHigh, value)
                    alpha[outRow + x] = (s * 255f).roundToInt().coerceIn(0, 255).toByte()
                }
            }

            return SoftAlphaMaskResult(alpha, coverage)
        }

        fun featherAlphaMask(
            alpha: ByteArray,
            width: Int,
            height: Int,
            radiusPx: Float = DEFAULT_FEATHER_RADIUS
        ): ByteArray {
            if (width <= 0 || height <= 0) return ByteArray(0)
            val total = width * height
            if (alpha.size < total) return ByteArray(0)
            val r = if (radiusPx.isFinite()) radiusPx.coerceIn(0f, 6f) else 0f
            if (r <= 0f) return alpha.copyOf(total)

            val full = floor(r).toInt()
            val frac = r - full
            val reach = ceil(r).toInt()
            val kernelLen = reach * 2 + 1
            val weights = FloatArray(kernelLen)
            var weightSum = 0f
            for (d in -reach..reach) {
                val w = if (abs(d) <= full) 1f else frac
                weights[d + reach] = w
                weightSum += w
            }
            val invSum = if (weightSum > 0f) 1f / weightSum else 1f

            val horiz = FloatArray(total)
            for (y in 0 until height) {
                val row = y * width
                for (x in 0 until width) {
                    var acc = 0f
                    for (k in -reach..reach) {
                        val sx = (x + k).coerceIn(0, width - 1)
                        acc += (alpha[row + sx].toInt() and 0xFF) * weights[k + reach]
                    }
                    horiz[row + x] = acc * invSum
                }
            }

            val out = ByteArray(total)
            for (y in 0 until height) {
                val row = y * width
                for (x in 0 until width) {
                    var acc = 0f
                    for (k in -reach..reach) {
                        val sy = (y + k).coerceIn(0, height - 1)
                        acc += horiz[sy * width + x] * weights[k + reach]
                    }
                    out[row + x] = (acc * invSum).coerceIn(0f, 255f).roundToInt().toByte()
                }
            }
            return out
        }

        fun applyMonochromeGhostSilhouette(pixels: ByteArray, alpha: ByteArray) {
            val count = min(alpha.size, pixels.size / 4)
            for (i in 0 until count) {
                val a = alpha[i].toInt() and 0xFF
                val off = i * 4
                if (a <= 0) {
                    pixels[off] = 0
                    pixels[off + 1] = 0
                    pixels[off + 2] = 0
                    pixels[off + 3] = 0
                    continue
                }
                val isRim = a < 235
                pixels[off] = (if (isRim) 248 else 226).toByte()
                pixels[off + 1] = (if (isRim) 250 else 232).toByte()
                pixels[off + 2] = (if (isRim) 252 else 240).toByte()
                val srcA = pixels[off + 3].toInt() and 0xFF
                val baseA = ((srcA * a) / 255.0).roundToInt()
                val finalA = (baseA * if (isRim) 0.62 else 0.48).roundToInt().coerceIn(0, 255)
                pixels[off + 3] = finalA.toByte()
            }
        }

        fun applyMonochromeGhostSilhouetteArgb(argbPixels: IntArray, alpha: ByteArray) {
            val count = min(alpha.size, argbPixels.size)
            for (i in 0 until count) {
                val a = alpha[i].toInt() and 0xFF
                if (a <= 0) {
                    argbPixels[i] = 0
                    continue
                }
                val isRim = a < 235
                val r = if (isRim) 248 else 226
                val g = if (isRim) 250 else 232
                val b = if (isRim) 252 else 240
                val srcA = (argbPixels[i] ushr 24) and 0xFF
                val baseA = ((srcA * a) / 255.0).roundToInt()
                val finalA = (baseA * if (isRim) 0.62 else 0.48).roundToInt().coerceIn(0, 255)
                argbPixels[i] = (finalA shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
    }

    private val appContext: Context = context.applicationContext
    private var cutoutLandmarker: PoseLandmarker? = null

    private fun ensureLandmarker(): PoseLandmarker {
        cutoutLandmarker?.let { return it }
        val baseOptions = BaseOptions.builder()
            .setModelAssetPath(POSE_LITE_ASSET)
            .setDelegate(Delegate.CPU)
            .build()
        val options = PoseLandmarker.PoseLandmarkerOptions.builder()
            .setBaseOptions(baseOptions)
            .setRunningMode(RunningMode.IMAGE)
            .setNumPoses(1)
            .setMinPoseDetectionConfidence(IMAGE_POSE_CONFIDENCE)
            .setMinPosePresenceConfidence(IMAGE_POSE_CONFIDENCE)
            .setOutputSegmentationMasks(true)
            .build()
        return PoseLandmarker.createFromOptions(appContext, options).also {
            cutoutLandmarker = it
        }
    }

    fun segmentBitmap(sourceBitmap: Bitmap, maxDim: Int = CUTOUT_MAX_DIMENSION): CutoutResult {
        if (sourceBitmap.isRecycled || sourceBitmap.width <= 0 || sourceBitmap.height <= 0) {
            return CutoutResult(ok = false, error = "invalid_bitmap")
        }
        val (targetW, targetH) = computeCutoutTargetSize(sourceBitmap.width, sourceBitmap.height, maxDim)
        var workBitmap: Bitmap? = null
        var outBitmap: Bitmap? = null
        var mpImage: MPImage? = null
        val masksToClose = ArrayList<MPImage>(2)

        return try {
            val prepared = if (
                sourceBitmap.width == targetW &&
                sourceBitmap.height == targetH &&
                sourceBitmap.config == Bitmap.Config.ARGB_8888
            ) {
                sourceBitmap
            } else {
                Bitmap.createScaledBitmap(sourceBitmap, targetW, targetH, true).also {
                    workBitmap = it
                }
            }
            val rgbaWork = if (prepared.config == Bitmap.Config.ARGB_8888) {
                prepared
            } else {
                prepared.copy(Bitmap.Config.ARGB_8888, false).also { copied ->
                    workBitmap?.let { if (it !== sourceBitmap) it.recycle() }
                    workBitmap = copied
                }
            }

            val landmarker = ensureLandmarker()
            mpImage = BitmapImageBuilder(rgbaWork).build()
            val result = landmarker.detect(mpImage)
            val optMasks = result?.segmentationMasks()
            val masks = if (optMasks != null && optMasks.isPresent) optMasks.get() else emptyList()
            masksToClose.addAll(masks)
            val primaryMask = masks.firstOrNull()
                ?: return CutoutResult(ok = false, error = "empty_mask")

            val maskW = primaryMask.width
            val maskH = primaryMask.height
            if (maskW <= 0 || maskH <= 0) {
                return CutoutResult(ok = false, error = "empty_mask")
            }
            val floatBuf = ByteBufferExtractor.extract(primaryMask)
                .order(ByteOrder.nativeOrder())
                .asFloatBuffer()
            if (floatBuf.remaining() < maskW * maskH) {
                return CutoutResult(ok = false, error = "invalid_mask_buffer")
            }
            val maskData = FloatArray(maskW * maskH)
            floatBuf.get(maskData)

            val soft = buildSoftAlphaMask(maskData, maskW, maskH, targetW, targetH)
                ?: return CutoutResult(ok = false, error = "low_coverage")
            val feathered = featherAlphaMask(soft.alpha, targetW, targetH, DEFAULT_FEATHER_RADIUS)

            val argb = IntArray(targetW * targetH)
            rgbaWork.getPixels(argb, 0, targetW, 0, 0, targetW, targetH)
            applyMonochromeGhostSilhouetteArgb(argb, feathered)

            val ghostBmp = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888).also {
                it.setHasAlpha(true)
                it.setPixels(argb, 0, targetW, 0, 0, targetW, targetH)
                outBitmap = it
            }

            val baos = ByteArrayOutputStream()
            val webpFormat = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Bitmap.CompressFormat.WEBP_LOSSY
            } else {
                @Suppress("DEPRECATION")
                Bitmap.CompressFormat.WEBP
            }
            var mime = "image/webp"
            var encoded = ghostBmp.compress(webpFormat, WEBP_QUALITY, baos)
            if (!encoded || baos.size() == 0) {
                baos.reset()
                mime = "image/png"
                encoded = ghostBmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
            }
            if (!encoded || baos.size() == 0) {
                return CutoutResult(ok = false, error = "encode_failed")
            }

            CutoutResult(
                ok = true,
                base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP),
                mime = mime,
                width = targetW,
                height = targetH,
                coverage = soft.coverage
            )
        } catch (t: Throwable) {
            CutoutResult(ok = false, error = t.message ?: "cutout_failed")
        } finally {
            for (mask in masksToClose) {
                try {
                    mask.close()
                } catch (_: Throwable) {
                    // Игнорируем ошибку закрытия маски
                }
            }
            try {
                mpImage?.close()
            } catch (_: Throwable) {
                // Игнорируем ошибку закрытия MPImage
            }
            outBitmap?.let { if (!it.isRecycled) it.recycle() }
            workBitmap?.let { if (it !== sourceBitmap && !it.isRecycled) it.recycle() }
        }
    }

    fun close() {
        try {
            cutoutLandmarker?.close()
        } catch (_: Throwable) {
            // Игнорируем ошибку закрытия сегментатора
        } finally {
            cutoutLandmarker = null
        }
    }
}
