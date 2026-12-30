package app.pozy.posematch

import android.graphics.*
import android.net.Uri
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.Executor
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Захват кадра CameraX ImageCapture в кэш `pozy_shots/`: защита от OOM (`<= 24 Мп`),
 * нормализация 8 EXIF-ориентаций, последующее отзеркаливание front и кроп 1:1 `aspectCropLogic.js`.
 */
object NativeCaptureHelper {

    private const val SHOTS_DIR = "pozy_shots"
    private const val MAX_DECODE_PIXELS = 24_000_000L
    private const val JPEG_QUALITY = 92

    internal fun generateUniqueShotFilename(sessionId: Long): String {
        val token = UUID.randomUUID().toString().replace("-", "").substring(0, 12)
        return "shot-$sessionId-${System.currentTimeMillis()}-$token.jpg"
    }

    data class FrameCropRect(
        val sx: Double, val sy: Double, val sw: Double, val sh: Double,
        val srcWidth: Int, val srcHeight: Int
    )

    data class CaptureResult(
        val ok: Boolean, val nativeFilePath: String? = null, val fileUri: String? = null,
        val width: Int = 0, val height: Int = 0, val frameCropRect: FrameCropRect? = null,
        val flashMethod: String = "none", val error: String? = null
    )

    fun captureToCache(
        imageCapture: ImageCapture, executor: Executor, cacheDir: File, sessionId: Long,
        facingMode: String, mirrorCamera: Boolean, aspectRatio: String, flashMode: String,
        skipFlash: Boolean, hasFlashUnit: Boolean = true, onResult: (CaptureResult) -> Unit
    ) {
        val normFlash = flashMode.trim().lowercase()
        val useHwFlash = !skipFlash && facingMode != "user" && hasFlashUnit &&
            (normFlash == "on" || normFlash == "auto")
        val targetFlash = when {
            !useHwFlash -> ImageCapture.FLASH_MODE_OFF
            normFlash == "on" -> ImageCapture.FLASH_MODE_ON
            else -> ImageCapture.FLASH_MODE_AUTO
        }
        val flashMethod = if (useHwFlash) "hardware" else "none"
        try {
            imageCapture.flashMode = targetFlash
            imageCapture.takePicture(executor, object : ImageCapture.OnImageCapturedCallback() {
                override fun onCaptureSuccess(image: ImageProxy) {
                    val bytes: ByteArray
                    val proxyW: Int
                    val proxyH: Int
                    val proxyCrop: Rect
                    val rotationDeg: Int
                    try {
                        val buf = image.planes[0].buffer
                        buf.rewind()
                        bytes = ByteArray(buf.remaining()).also { buf.get(it) }
                        proxyW = image.width
                        proxyH = image.height
                        proxyCrop = Rect(image.cropRect)
                        rotationDeg = image.imageInfo.rotationDegrees
                    } catch (t: Throwable) {
                        onResult(CaptureResult(ok = false, error = t.message ?: "buffer_read_failed"))
                        return
                    } finally {
                        image.close()
                    }
                    onResult(
                        processAndSaveJpeg(
                            bytes, proxyW, proxyH, proxyCrop, rotationDeg,
                            cacheDir, sessionId, facingMode, mirrorCamera, aspectRatio, flashMethod
                        )
                    )
                }

                override fun onError(exception: ImageCaptureException) {
                    onResult(CaptureResult(ok = false, error = exception.message ?: "capture_failed"))
                }
            })
        } catch (t: Throwable) {
            onResult(CaptureResult(ok = false, error = t.message ?: "capture_launch_failed"))
        }
    }

    private fun processAndSaveJpeg(
        bytes: ByteArray, proxyW: Int, proxyH: Int, proxyCrop: Rect, rotationDeg: Int,
        cacheDir: File, sessionId: Long, facingMode: String, mirrorCamera: Boolean,
        aspectRatio: String, flashMethod: String
    ): CaptureResult {
        if (bytes.isEmpty()) return CaptureResult(ok = false, error = "empty_jpeg")
        val orientation = readExifOrientation(bytes, rotationDeg)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val rawW = bounds.outWidth
        val rawH = bounds.outHeight
        if (rawW <= 0 || rawH <= 0) return CaptureResult(ok = false, error = "invalid_jpeg_bounds")

        var sampleSize = 1
        while ((rawW / sampleSize).toLong() * (rawH / sampleSize).toLong() > MAX_DECODE_PIXELS) sampleSize *= 2

        var decoded: Bitmap? = null
        var upright: Bitmap? = null
        var finalBitmap: Bitmap? = null
        try {
            val opts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                ?: return CaptureResult(ok = false, error = "jpeg_decode_failed")

            val vp = resolveDecodedViewportCrop(decoded.width, decoded.height, rawW, rawH, proxyW, proxyH, proxyCrop)
            val matrix = buildUprightAndMirrorMatrix(orientation, facingMode == "user" && mirrorCamera)
            val needsTransform = !matrix.isIdentity ||
                vp.left > 0 || vp.top > 0 || vp.width() < decoded.width || vp.height() < decoded.height
            upright = if (needsTransform) {
                Bitmap.createBitmap(decoded, vp.left, vp.top, vp.width(), vp.height(), matrix, true)
            } else decoded

            val crop = computeAspectCrop(upright.width, upright.height, aspectRatio)
            val cx = crop.sx.roundToInt().coerceIn(0, upright.width - 1)
            val cy = crop.sy.roundToInt().coerceIn(0, upright.height - 1)
            val cw = crop.sw.roundToInt().coerceIn(1, upright.width - cx)
            val ch = crop.sh.roundToInt().coerceIn(1, upright.height - cy)
            finalBitmap = if (cx > 0 || cy > 0 || cw < upright.width || ch < upright.height) {
                Bitmap.createBitmap(upright, cx, cy, cw, ch)
            } else upright

            val savedFile = saveJpegAtomically(cacheDir, sessionId, finalBitmap)
                ?: return CaptureResult(ok = false, error = "jpeg_save_failed")
            return CaptureResult(
                ok = true, nativeFilePath = "$SHOTS_DIR/${savedFile.name}",
                fileUri = Uri.fromFile(savedFile).toString(),
                width = finalBitmap.width, height = finalBitmap.height,
                frameCropRect = FrameCropRect(cx.toDouble(), cy.toDouble(), cw.toDouble(), ch.toDouble(), upright.width, upright.height),
                flashMethod = flashMethod
            )
        } catch (t: Throwable) {
            return CaptureResult(ok = false, error = t.message ?: "capture_process_failed")
        } finally {
            if (finalBitmap != null && finalBitmap !== upright && finalBitmap !== decoded) finalBitmap.recycle()
            if (upright != null && upright !== decoded) upright.recycle()
            decoded?.recycle()
        }
    }

    private fun readExifOrientation(bytes: ByteArray, fallbackRotationDeg: Int): Int {
        val raw = runCatching {
            ExifInterface(ByteArrayInputStream(bytes))
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_UNDEFINED)
        }.getOrDefault(ExifInterface.ORIENTATION_UNDEFINED)
        if (raw != ExifInterface.ORIENTATION_UNDEFINED) return raw
        return when (((fallbackRotationDeg % 360) + 360) % 360) {
            90 -> ExifInterface.ORIENTATION_ROTATE_90
            180 -> ExifInterface.ORIENTATION_ROTATE_180
            270 -> ExifInterface.ORIENTATION_ROTATE_270
            else -> ExifInterface.ORIENTATION_NORMAL
        }
    }

    private fun resolveDecodedViewportCrop(
        decW: Int, decH: Int, rawW: Int, rawH: Int, proxyW: Int, proxyH: Int, proxyCrop: Rect
    ): Rect {
        if (proxyW <= 0 || proxyH <= 0 || proxyW != rawW || proxyH != rawH || proxyCrop.isEmpty) {
            return Rect(0, 0, decW, decH)
        }
        val sx = decW.toDouble() / rawW.toDouble()
        val sy = decH.toDouble() / rawH.toDouble()
        val left = (proxyCrop.left * sx).roundToInt().coerceIn(0, decW - 1)
        val top = (proxyCrop.top * sy).roundToInt().coerceIn(0, decH - 1)
        val right = (proxyCrop.right * sx).roundToInt().coerceIn(left + 1, decW)
        val bottom = (proxyCrop.bottom * sy).roundToInt().coerceIn(top + 1, decH)
        return Rect(left, top, right, bottom)
    }

    private fun buildUprightAndMirrorMatrix(orientation: Int, isReversedHorizontal: Boolean): Matrix {
        val m = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_NORMAL, ExifInterface.ORIENTATION_UNDEFINED -> Unit
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
        }
        if (isReversedHorizontal) m.postScale(-1f, 1f)
        return m
    }

    internal fun computeAspectCrop(width: Int, height: Int, aspectRatio: String?): FrameCropRect {
        val target = resolveTargetAspectRatio(aspectRatio, width, height)
            ?: return FrameCropRect(0.0, 0.0, width.toDouble(), height.toDouble(), width, height)
        val srcRatio = width.toDouble() / height.toDouble()
        var sx = 0.0; var sy = 0.0; var sw = width.toDouble(); var sh = height.toDouble()
        if (abs(srcRatio - target) > 1e-6) {
            if (srcRatio > target) {
                sw = height.toDouble() * target
                sx = (width.toDouble() - sw) / 2.0
            } else {
                sh = width.toDouble() / target
                sy = (height.toDouble() - sh) / 2.0
            }
        }
        return FrameCropRect(sx, sy, sw, sh, width, height)
    }

    private fun resolveTargetAspectRatio(aspectRatio: String?, width: Int, height: Int): Double? {
        val r = aspectRatio?.trim()
        if (r.isNullOrEmpty() || r == "full") return null
        val portrait = height > width
        return when (r) {
            "1:1" -> 1.0
            "3:4" -> 3.0 / 4.0
            "9:16" -> 9.0 / 16.0
            "4:3" -> if (portrait) 3.0 / 4.0 else 4.0 / 3.0
            "16:9" -> if (portrait) 9.0 / 16.0 else 16.0 / 9.0
            else -> null
        }
    }

    private fun saveJpegAtomically(cacheDir: File, sessionId: Long, bitmap: Bitmap): File? {
        val shotsDir = File(cacheDir, SHOTS_DIR)
        if (!shotsDir.exists() && !shotsDir.mkdirs()) return null
        val name = generateUniqueShotFilename(sessionId)
        val finalFile = File(shotsDir, name)
        val partFile = File(shotsDir, "$name.part")
        return try {
            FileOutputStream(partFile).use { fos ->
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, fos)) { partFile.delete(); return null }
                fos.flush()
            }
            if (!partFile.renameTo(finalFile)) { partFile.copyTo(finalFile, overwrite = true); partFile.delete() }
            if (finalFile.isFile && finalFile.length() > 0L) finalFile else null
        } catch (_: Throwable) {
            partFile.delete(); finalFile.delete(); null
        }
    }
}
