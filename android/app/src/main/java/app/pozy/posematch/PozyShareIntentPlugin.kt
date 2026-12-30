package app.pozy.posematch

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "PozyShareIntent")
class PozyShareIntentPlugin : Plugin() {

    companion object {
        private const val INBOX_DIR_NAME = "pozy_share_inbox"
        private const val SHARE_TARGET_MAX_FILES = 4
        private const val MAX_INSPECTED_URIS = 8
        private const val MAX_FILE_BYTES = 20L * 1024L * 1024L
        private const val MAX_IMAGE_PIXELS = 24_000_000L
        private const val MAX_DIMENSION_PX = 2048
        private const val JPEG_QUALITY = 90
        private const val COPY_BUFFER_BYTES = 16 * 1024
        private val SAFE_BATCH_ID_RE = Regex("^[A-Za-z0-9._-]{1,128}$")
        private val SAFE_SEGMENT_RE = Regex("^[A-Za-z0-9._-]{1,128}$")
        private val ALLOWED_EXTENSIONS = setOf("jpg", "png", "webp")

        private val activeBatchIds: MutableSet<String> = ConcurrentHashMap.newKeySet()

        @JvmStatic
        fun isActiveBatchId(batchId: String?): Boolean {
            if (batchId.isNullOrBlank()) return false
            return activeBatchIds.contains(batchId)
        }

        @JvmStatic
        fun getActiveBatchId(): String? = activeBatchIds.firstOrNull()
    }

    private data class ShareBatchItem(
        val path: String,
        val mime: String,
        val size: Long,
        val name: String
    )

    private data class ShareBatch(
        val batchId: String,
        val items: List<ShareBatchItem>,
        val rejectedReason: String?
    )

    private data class PendingBatchSlot(
        val batchId: String,
        val future: CompletableFuture<ShareBatch>,
        val cancelled: AtomicBoolean
    )

    private data class DetectedImageFormat(val mime: String, val ext: String)

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val pendingBatchLock = Any()

    @Volatile
    private var pendingBatch: PendingBatchSlot? = null

    private fun runIo(onRejected: (() -> Unit)? = null, block: () -> Unit) {
        if (ioExecutor.isShutdown) {
            onRejected?.invoke()
            return
        }
        try {
            ioExecutor.execute(block)
        } catch (_: RejectedExecutionException) {
            onRejected?.invoke()
        }
    }

    private fun isSafeBatchId(batchId: String): Boolean {
        return batchId.isNotEmpty() &&
            batchId != "." &&
            batchId != ".." &&
            SAFE_BATCH_ID_RE.matches(batchId)
    }

    override fun load() {
        super.load()
        activity?.intent?.let { handleIncomingIntent(it, isWarmStart = false) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        handleIncomingIntent(intent, isWarmStart = true)
    }

    override fun handleOnDestroy() {
        val current = synchronized(pendingBatchLock) {
            val slot = pendingBatch
            pendingBatch = null
            slot
        }
        if (current != null) {
            current.cancelled.set(true)
            current.future.complete(ShareBatch("", emptyList(), null))
        }
        activeBatchIds.clear()
        ioExecutor.shutdown()
        super.handleOnDestroy()
    }

    private fun handleIncomingIntent(intent: Intent, isWarmStart: Boolean) {
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
        val action = intent.action ?: return
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

        val appContext = context?.applicationContext ?: return
        val uris = extractSharedUris(intent)
        val batchId = "b_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 8)}"
        val cancelled = AtomicBoolean(false)
        val future = CompletableFuture<ShareBatch>()
        val slot = PendingBatchSlot(batchId, future, cancelled)

        val previous = synchronized(pendingBatchLock) {
            val prev = pendingBatch
            pendingBatch = slot
            prev
        }
        if (previous != null) {
            previous.cancelled.set(true)
            runIo {
                deleteBatchDirNow(appContext, previous.batchId)
                activeBatchIds.remove(previous.batchId)
            }
        }

        activeBatchIds.add(batchId)
        runIo(onRejected = {
            activeBatchIds.remove(batchId)
            future.complete(ShareBatch("", emptyList(), null))
        }) {
            try {
                val batch = processSharedUris(appContext, batchId, uris, cancelled)
                if (cancelled.get() || batch.batchId.isEmpty()) {
                    deleteBatchDirNow(appContext, batchId)
                    activeBatchIds.remove(batchId)
                    future.complete(
                        if (cancelled.get()) ShareBatch("", emptyList(), null) else batch
                    )
                } else {
                    future.complete(batch)
                }
            } catch (_: Throwable) {
                deleteBatchDirNow(appContext, batchId)
                activeBatchIds.remove(batchId)
                future.complete(ShareBatch("", emptyList(), "empty"))
            }
        }

        if (isWarmStart) {
            notifyListeners("shareIntentReceived", JSObject())
        }
    }

    @PluginMethod
    fun consumePendingSharedPhotos(call: PluginCall) {
        val slot = synchronized(pendingBatchLock) {
            val current = pendingBatch
            pendingBatch = null
            current
        }
        if (slot == null) {
            call.resolve(buildBatchResult(ShareBatch("", emptyList(), null)))
            return
        }
        slot.future.whenComplete { batch, err ->
            if (err != null || batch == null) {
                call.resolve(buildBatchResult(ShareBatch("", emptyList(), null)))
            } else {
                call.resolve(buildBatchResult(batch))
            }
        }
    }

    @PluginMethod
    fun readSharedPhotoBase64(call: PluginCall) {
        val relPath = call.getString("path")?.trim() ?: ""
        if (relPath.isEmpty()) {
            call.reject("Missing shared photo path")
            return
        }
        val appContext = context?.applicationContext
        if (appContext == null) {
            call.reject("Context unavailable")
            return
        }
        runIo(onRejected = {
            call.reject("Plugin destroyed")
        }) {
            try {
                val targetFile = resolveSafeInboxFile(appContext.cacheDir, relPath)
                if (targetFile == null || !targetFile.exists() || !targetFile.isFile) {
                    call.reject("Shared photo not found")
                    return@runIo
                }
                val fileSize = targetFile.length()
                if (fileSize <= 0L || fileSize > MAX_FILE_BYTES) {
                    call.reject("Invalid shared photo size")
                    return@runIo
                }
                val bytes = targetFile.readBytes()
                val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                val mime = mimeFromExtension(targetFile.extension)
                val out = JSObject()
                    .put("base64", base64)
                    .put("mime", mime)
                    .put("size", bytes.size)
                call.resolve(out)
            } catch (ex: Exception) {
                call.reject("Failed to read shared photo", ex)
            }
        }
    }

    @PluginMethod
    fun clearBatch(call: PluginCall) {
        val batchId = call.getString("batchId")?.trim() ?: ""
        if (!isSafeBatchId(batchId)) {
            call.resolve(JSObject().put("cleared", false))
            return
        }
        val appContext = context?.applicationContext
        if (appContext == null) {
            call.resolve(JSObject().put("cleared", false))
            return
        }
        runIo(onRejected = {
            activeBatchIds.remove(batchId)
            call.resolve(JSObject().put("cleared", false))
        }) {
            val cleared = deleteBatchDirNow(appContext, batchId)
            activeBatchIds.remove(batchId)
            call.resolve(JSObject().put("cleared", cleared))
        }
    }

    private fun extractSharedUris(intent: Intent): List<Uri> {
        val uniqueUris = LinkedHashSet<Uri>()
        if (intent.action == Intent.ACTION_SEND) {
            getSingleStreamUri(intent)?.let { uniqueUris.add(it) }
        } else if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val extraUris = getMultipleStreamUris(intent)
            if (extraUris != null) {
                for (uri in extraUris) {
                    if (uniqueUris.size >= MAX_INSPECTED_URIS * 2) break
                    if (uri != null) uniqueUris.add(uri)
                }
            }
        }
        val clipData = intent.clipData
        if (clipData != null) {
            val maxClip = minOf(clipData.itemCount, MAX_INSPECTED_URIS * 2)
            for (i in 0 until maxClip) {
                clipData.getItemAt(i)?.uri?.let { uniqueUris.add(it) }
            }
        }
        return uniqueUris.toList()
    }

    @Suppress("DEPRECATION")
    private fun getSingleStreamUri(intent: Intent): Uri? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            }
        } catch (_: Exception) {
            null
        }
    }

    @Suppress("DEPRECATION")
    private fun getMultipleStreamUris(intent: Intent): List<Uri?>? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun isSelfProviderUri(appContext: Context, uri: Uri): Boolean {
        val rawAuth = uri.authority?.trim()?.lowercase() ?: return false
        val cleanAuth = rawAuth.substringAfterLast('@').substringBefore(':')
        val cleanHost = uri.host?.trim()?.lowercase()?.substringAfterLast('@') ?: ""
        val pkg = appContext.packageName.lowercase()
        val matchesPkg = { value: String ->
            value == "$pkg.fileprovider" || value == pkg || value.startsWith("$pkg.")
        }
        return matchesPkg(cleanAuth) || matchesPkg(cleanHost)
    }

    private fun processSharedUris(
        appContext: Context,
        batchId: String,
        uris: List<Uri>,
        cancelled: AtomicBoolean
    ): ShareBatch {
        if (uris.isEmpty()) return ShareBatch("", emptyList(), "empty")

        val inboxRoot = File(appContext.cacheDir, INBOX_DIR_NAME)
        val batchDir = File(inboxRoot, batchId)
        if (!batchDir.exists() && !batchDir.mkdirs()) {
            return ShareBatch("", emptyList(), "empty")
        }

        val items = ArrayList<ShareBatchItem>(SHARE_TARGET_MAX_FILES)
        var rejectedReason: String? = null
        val boundedUris = uris.take(MAX_INSPECTED_URIS)

        for ((idx, uri) in boundedUris.withIndex()) {
            if (cancelled.get() || items.size >= SHARE_TARGET_MAX_FILES) break
            if (!"content".equals(uri.scheme, ignoreCase = true) || isSelfProviderUri(appContext, uri)) {
                if (rejectedReason == null) rejectedReason = "mime"
                continue
            }
            val tempFile = File(batchDir, "raw_$idx.tmp")
            val copyOutcome = copyUriWithSizeAndMagicCheck(appContext, uri, tempFile, cancelled)
            if (cancelled.get()) {
                tempFile.delete()
                break
            }
            if (copyOutcome.errorReason != null) {
                tempFile.delete()
                if (rejectedReason == null) rejectedReason = copyOutcome.errorReason
                continue
            }
            val format = copyOutcome.format
            if (format == null) {
                tempFile.delete()
                if (rejectedReason == null) rejectedReason = "mime"
                continue
            }

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(tempFile.absolutePath, bounds)
            val srcW = bounds.outWidth
            val srcH = bounds.outHeight
            if (srcW <= 0 || srcH <= 0) {
                tempFile.delete()
                if (rejectedReason == null) rejectedReason = "mime"
                continue
            }
            if (srcW.toLong() * srcH.toLong() > MAX_IMAGE_PIXELS) {
                tempFile.delete()
                if (rejectedReason == null) rejectedReason = "size"
                continue
            }

            val orientation = readExifOrientation(tempFile)
            val itemIndex = items.size + 1
            val needsTransform =
                maxOf(srcW, srcH) > MAX_DIMENSION_PX ||
                    (orientation != ExifInterface.ORIENTATION_NORMAL &&
                        orientation != ExifInterface.ORIENTATION_UNDEFINED)

            val prepared = if (!needsTransform) {
                finalizeRawFile(tempFile, batchDir, batchId, itemIndex, format)
            } else {
                transcodeAndOrientImage(tempFile, batchDir, batchId, itemIndex, srcW, srcH, orientation)
            }
            if (prepared != null) {
                items.add(prepared)
            } else if (rejectedReason == null) {
                rejectedReason = "mime"
            }
        }

        if (cancelled.get() || items.isEmpty()) {
            deleteBatchDirNow(appContext, batchId)
            return ShareBatch("", emptyList(), if (cancelled.get()) null else (rejectedReason ?: "empty"))
        }
        return ShareBatch(batchId, items, rejectedReason)
    }

    private data class CopyOutcome(
        val format: DetectedImageFormat? = null,
        val errorReason: String? = null
    )

    private fun copyUriWithSizeAndMagicCheck(
        appContext: Context,
        uri: Uri,
        tempFile: File,
        cancelled: AtomicBoolean
    ): CopyOutcome {
        val header = ByteArray(12)
        var headerLen = 0
        var totalBytes = 0L
        try {
            val input = appContext.contentResolver.openInputStream(uri) ?: return CopyOutcome(errorReason = "empty")
            input.use { src ->
                FileOutputStream(tempFile).use { dst ->
                    val buf = ByteArray(COPY_BUFFER_BYTES)
                    while (true) {
                        if (cancelled.get()) return CopyOutcome(errorReason = "empty")
                        val read = src.read(buf)
                        if (read < 0) break
                        if (read == 0) continue
                        if (headerLen < header.size) {
                            val toCopy = minOf(read, header.size - headerLen)
                            System.arraycopy(buf, 0, header, headerLen, toCopy)
                            headerLen += toCopy
                        }
                        totalBytes += read
                        if (totalBytes > MAX_FILE_BYTES) {
                            return CopyOutcome(errorReason = "size")
                        }
                        dst.write(buf, 0, read)
                    }
                    dst.flush()
                }
            }
        } catch (_: SecurityException) {
            return CopyOutcome(errorReason = "empty")
        } catch (_: Exception) {
            return CopyOutcome(errorReason = "empty")
        }

        if (totalBytes <= 0L) return CopyOutcome(errorReason = "empty")
        val detected = detectMagicFormat(header, headerLen) ?: return CopyOutcome(errorReason = "mime")
        return CopyOutcome(format = detected)
    }

    private fun detectMagicFormat(header: ByteArray, len: Int): DetectedImageFormat? {
        if (len >= 3 &&
            (header[0].toInt() and 0xFF) == 0xFF &&
            (header[1].toInt() and 0xFF) == 0xD8 &&
            (header[2].toInt() and 0xFF) == 0xFF
        ) {
            return DetectedImageFormat("image/jpeg", "jpg")
        }
        if (len >= 8 &&
            (header[0].toInt() and 0xFF) == 0x89 &&
            (header[1].toInt() and 0xFF) == 0x50 &&
            (header[2].toInt() and 0xFF) == 0x4E &&
            (header[3].toInt() and 0xFF) == 0x47 &&
            (header[4].toInt() and 0xFF) == 0x0D &&
            (header[5].toInt() and 0xFF) == 0x0A &&
            (header[6].toInt() and 0xFF) == 0x1A &&
            (header[7].toInt() and 0xFF) == 0x0A
        ) {
            return DetectedImageFormat("image/png", "png")
        }
        if (len >= 12 &&
            header[0] == 'R'.code.toByte() &&
            header[1] == 'I'.code.toByte() &&
            header[2] == 'F'.code.toByte() &&
            header[3] == 'F'.code.toByte() &&
            header[8] == 'W'.code.toByte() &&
            header[9] == 'E'.code.toByte() &&
            header[10] == 'B'.code.toByte() &&
            header[11] == 'P'.code.toByte()
        ) {
            return DetectedImageFormat("image/webp", "webp")
        }
        return null
    }

    private fun readExifOrientation(file: File): Int {
        return try {
            ExifInterface(file.absolutePath).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
        } catch (_: Exception) {
            ExifInterface.ORIENTATION_NORMAL
        }
    }

    private fun finalizeRawFile(
        tempFile: File,
        batchDir: File,
        batchId: String,
        itemIndex: Int,
        format: DetectedImageFormat
    ): ShareBatchItem? {
        val outName = "photo_$itemIndex.${format.ext}"
        val outFile = File(batchDir, outName)
        if (!tempFile.renameTo(outFile)) {
            try {
                tempFile.copyTo(outFile, overwrite = true)
            } catch (_: Exception) {
                tempFile.delete()
                outFile.delete()
                return null
            } finally {
                tempFile.delete()
            }
        }
        val size = outFile.length()
        if (size <= 0L || size > MAX_FILE_BYTES) {
            outFile.delete()
            return null
        }
        return ShareBatchItem(
            path = "$INBOX_DIR_NAME/$batchId/$outName",
            mime = format.mime,
            size = size,
            name = "shared-photo-$itemIndex.${format.ext}"
        )
    }

    private fun transcodeAndOrientImage(
        tempFile: File,
        batchDir: File,
        batchId: String,
        itemIndex: Int,
        srcW: Int,
        srcH: Int,
        orientation: Int
    ): ShareBatchItem? {
        var sampleSize = 1
        while ((srcW / sampleSize) > MAX_DIMENSION_PX || (srcH / sampleSize) > MAX_DIMENSION_PX) {
            sampleSize *= 2
        }

        var decoded: Bitmap? = null
        var transformed: Bitmap? = null
        val outName = "photo_$itemIndex.jpg"
        val outFile = File(batchDir, outName)
        try {
            val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val srcBitmap = BitmapFactory.decodeFile(tempFile.absolutePath, decodeOpts) ?: return null
            decoded = srcBitmap

            val matrix = buildExifAndScaleMatrix(srcBitmap.width, srcBitmap.height, orientation)
            val outBitmap = if (matrix.isIdentity) {
                srcBitmap
            } else {
                Bitmap.createBitmap(srcBitmap, 0, 0, srcBitmap.width, srcBitmap.height, matrix, true)
            }
            transformed = outBitmap

            FileOutputStream(outFile).use { fos ->
                if (!outBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, fos)) {
                    outFile.delete()
                    return null
                }
                fos.flush()
            }
            val size = outFile.length()
            if (size <= 0L || size > MAX_FILE_BYTES) {
                outFile.delete()
                return null
            }
            return ShareBatchItem(
                path = "$INBOX_DIR_NAME/$batchId/$outName",
                mime = "image/jpeg",
                size = size,
                name = "shared-photo-$itemIndex.jpg"
            )
        } catch (_: Throwable) {
            outFile.delete()
            return null
        } finally {
            if (transformed != null && transformed !== decoded) {
                transformed.recycle()
            }
            decoded?.recycle()
            tempFile.delete()
        }
    }

    private fun buildExifAndScaleMatrix(width: Int, height: Int, orientation: Int): Matrix {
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
        val maxSide = maxOf(width, height)
        if (maxSide > MAX_DIMENSION_PX) {
            val scale = MAX_DIMENSION_PX.toFloat() / maxSide.toFloat()
            matrix.postScale(scale, scale)
        }
        return matrix
    }

    private fun resolveSafeInboxFile(cacheDir: File, relPath: String): File? {
        val trimmed = relPath.trim()
        val lower = trimmed.lowercase()
        if (
            trimmed.isEmpty() ||
            trimmed.startsWith("/") ||
            trimmed.contains("//") ||
            trimmed.contains("..") ||
            trimmed.contains("\\") ||
            trimmed.contains('\u0000') ||
            lower.contains("%2e") ||
            lower.contains("%2f") ||
            lower.contains("%5c")
        ) {
            return null
        }
        val parts = trimmed.split("/")
        if (parts.size != 3 || parts[0] != INBOX_DIR_NAME) return null
        if (!isSafeBatchId(parts[1])) return null
        val filename = parts[2]
        if (filename == "." || filename == ".." || !SAFE_SEGMENT_RE.matches(filename)) return null
        val ext = filename.substringAfterLast('.', "").lowercase()
        if (!ALLOWED_EXTENSIONS.contains(ext)) return null
        return try {
            val inboxRoot = File(cacheDir, INBOX_DIR_NAME).canonicalFile
            val candidate = File(cacheDir, trimmed).canonicalFile
            val inboxPrefix = inboxRoot.canonicalPath + File.separator
            if (!candidate.canonicalPath.startsWith(inboxPrefix)) null else candidate
        } catch (_: Exception) {
            null
        }
    }

    private fun deleteBatchDirNow(appContext: Context, batchId: String): Boolean {
        if (!isSafeBatchId(batchId)) return false
        return try {
            val inboxRoot = File(appContext.cacheDir, INBOX_DIR_NAME).canonicalFile
            val batchDir = File(inboxRoot, batchId).canonicalFile
            val inboxPrefix = inboxRoot.canonicalPath + File.separator
            if (!batchDir.canonicalPath.startsWith(inboxPrefix)) return false
            if (!batchDir.exists()) true else batchDir.deleteRecursively()
        } catch (_: Exception) {
            false
        }
    }

    private fun mimeFromExtension(ext: String): String {
        return when (ext.lowercase()) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            else -> "image/jpeg"
        }
    }

    private fun buildBatchResult(batch: ShareBatch): JSObject {
        val itemsArr = JSArray()
        for (item in batch.items) {
            itemsArr.put(
                JSObject()
                    .put("path", item.path)
                    .put("mime", item.mime)
                    .put("size", item.size)
                    .put("name", item.name)
            )
        }
        return JSObject()
            .put("batchId", batch.batchId)
            .put("items", itemsArr)
            .put("rejectedReason", batch.rejectedReason ?: JSONObject.NULL)
    }
}
