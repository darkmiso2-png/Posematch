package app.pozy.posematch

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

@CapacitorPlugin(name = "PozyNativeMedia")
class PozyNativeMediaPlugin : Plugin() {

    private val sessionStartMs = System.currentTimeMillis()
    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val safInFlight = AtomicBoolean(false)
    private val safStartedAtMs = AtomicLong(0L)

    private val pendingSafSourceFile = AtomicReference<File?>(null)
    private val pendingSafBase64 = AtomicReference<String?>(null)
    private val pendingSafJson = AtomicReference<String?>(null)

    companion object {
        private const val SHOTS_DIR = "pozy_shots"
        private const val SHARE_OUT_DIR = "pozy_share_out"
        private const val SHARE_INBOX_DIR = "pozy_share_inbox"
        private const val SAF_STALE_TIMEOUT_MS = 60_000L
        private const val MAX_BASE64_BYTES = 20 * 1024 * 1024
        private val ALLOWED_IMAGE_MIMES = setOf("image/jpeg", "image/png", "image/webp")
        private val SAFE_SEGMENT_RE = Regex("^[A-Za-z0-9._-]{1,128}$")
        private val UNSAFE_FILENAME_CHARS_RE = Regex("[^A-Za-z0-9._-]")
    }

    override fun handleOnDestroy() {
        clearPendingSafState()
        ioExecutor.shutdown()
        super.handleOnDestroy()
    }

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

    private fun acquireSafSlot(): Boolean {
        val now = System.currentTimeMillis()
        if (safInFlight.compareAndSet(false, true)) {
            safStartedAtMs.set(now)
            return true
        }
        val started = safStartedAtMs.get()
        if (started > 0L && now - started > SAF_STALE_TIMEOUT_MS) {
            pendingSafSourceFile.set(null)
            pendingSafBase64.set(null)
            pendingSafJson.set(null)
            safStartedAtMs.set(now)
            return true
        }
        return false
    }

    private fun clearPendingSafState() {
        pendingSafSourceFile.set(null)
        pendingSafBase64.set(null)
        pendingSafJson.set(null)
        safStartedAtMs.set(0L)
        safInFlight.set(false)
    }

    private fun resolveSafeImageMime(raw: String?): String? {
        val trimmed = raw?.trim()?.lowercase()
        if (trimmed.isNullOrEmpty()) return "image/jpeg"
        return if (ALLOWED_IMAGE_MIMES.contains(trimmed)) trimmed else null
    }

    private fun deleteSafDocumentBestEffort(uri: Uri) {
        try {
            val appCtx = context?.applicationContext ?: return
            DocumentsContract.deleteDocument(appCtx.contentResolver, uri)
        } catch (_: Exception) {
            // Игнорируем ошибку отката неполного SAF-документа
        }
    }

    @PluginMethod
    fun saveToGallery(call: PluginCall) {
        val rawPath = call.getString("filePath")
        val base64Data = call.getString("base64Data")
        val filename = sanitizeFilename(call.getString("filename"), "pozy-shot.jpg")
        val mimeType = resolveSafeImageMime(call.getString("mimeType"))
        if (mimeType == null) {
            call.resolve(JSObject().put("ok", false).put("error", "invalid_mime"))
            return
        }

        val sourceFile = if (!rawPath.isNullOrBlank()) {
            val safe = resolveSafeCacheFile(rawPath, SHOTS_DIR)?.takeIf { it.isFile }
            if (safe == null) {
                call.resolve(JSObject().put("ok", false).put("error", "invalid_file_path"))
                return
            }
            safe
        } else {
            null
        }
        val hasBase64 = !base64Data.isNullOrBlank()
        if (sourceFile == null && !hasBase64) {
            call.resolve(JSObject().put("ok", false).put("error", "invalid_media_input"))
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runIo(onRejected = {
                call.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
            }) {
                val res = writeToMediaStoreQ(sourceFile, base64Data, filename, mimeType)
                call.resolve(res)
            }
            return
        }

        if (!acquireSafSlot()) {
            call.resolve(JSObject().put("ok", false).put("error", "saf_busy"))
            return
        }

        pendingSafSourceFile.set(sourceFile)
        pendingSafBase64.set(if (sourceFile == null) base64Data else null)

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, filename)
        }
        try {
            startActivityForResult(call, intent, "handleSaveToGallerySafResult")
        } catch (e: Exception) {
            clearPendingSafState()
            call.resolve(JSObject().put("ok", false).put("error", e.message ?: "saf_launch_failed"))
        }
    }

    @ActivityCallback
    fun handleSaveToGallerySafResult(call: PluginCall?, result: ActivityResult) {
        val sourceFile = pendingSafSourceFile.getAndSet(null)
        val base64Data = pendingSafBase64.getAndSet(null)
        val uri = result.data?.data

        if (result.resultCode == Activity.RESULT_CANCELED) {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("aborted", true))
            return
        }
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("error", "missing_saf_uri"))
            return
        }

        runIo(onRejected = {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
        }) {
            var openedOutput = false
            try {
                val appCtx = context?.applicationContext ?: throw IOException("no_context")
                val decodedBytes = if (sourceFile != null) {
                    if (!sourceFile.isFile) throw IOException("missing_source_file")
                    null
                } else {
                    decodeBase64Safe(base64Data) ?: throw IOException("invalid_base64")
                }

                val outStream = appCtx.contentResolver.openOutputStream(uri)
                    ?: throw IOException("cannot_open_saf_output")
                openedOutput = true
                outStream.use { out ->
                    if (sourceFile != null) {
                        FileInputStream(sourceFile).use { input -> input.copyTo(out) }
                    } else {
                        out.write(decodedBytes!!)
                    }
                    out.flush()
                }
                call?.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("storage", "saf")
                        .put("uri", uri.toString())
                )
            } catch (e: Exception) {
                if (openedOutput) deleteSafDocumentBestEffort(uri)
                call?.resolve(
                    JSObject().put("ok", false).put("error", e.message ?: "saf_write_failed")
                )
            } finally {
                safStartedAtMs.set(0L)
                safInFlight.set(false)
            }
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val rawPath = call.getString("filePath")
        val base64Data = call.getString("base64Data")
        val filename = sanitizeFilename(call.getString("filename"), "pozy-share.jpg")
        val mimeType = resolveSafeImageMime(call.getString("mimeType"))
        if (mimeType == null) {
            call.resolve(JSObject().put("ok", false).put("error", "invalid_mime"))
            return
        }
        val title = call.getString("title")?.trim()?.takeIf { it.isNotEmpty() } ?: "Pozy"
        val text = call.getString("text")?.trim()
        val url = call.getString("url")?.trim()

        runIo(onRejected = {
            call.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
        }) {
            try {
                val appCtx = context?.applicationContext ?: throw IOException("no_context")
                val targetFile = when {
                    !rawPath.isNullOrBlank() -> {
                        resolveSafeCacheFile(rawPath, SHOTS_DIR)?.takeIf { it.isFile }
                            ?: throw IOException("invalid_file_path")
                    }
                    !base64Data.isNullOrBlank() -> {
                        val bytes = decodeBase64Safe(base64Data)
                            ?: throw IOException("invalid_base64")
                        val outDir = File(appCtx.cacheDir, SHARE_OUT_DIR).canonicalFile
                        if (!outDir.exists()) outDir.mkdirs()
                        val uniq = UUID.randomUUID().toString().substring(0, 8)
                        val uniqueName = "${System.currentTimeMillis()}-$uniq-$filename"
                        val outFile = File(outDir, uniqueName).canonicalFile
                        if (!outFile.canonicalPath.startsWith(outDir.canonicalPath + File.separator)) {
                            throw SecurityException("path_escape")
                        }
                        outFile.writeBytes(bytes)
                        outFile
                    }
                    else -> throw IOException("invalid_share_input")
                }

                val authority = "${appCtx.packageName}.fileprovider"
                val contentUri = FileProvider.getUriForFile(appCtx, authority, targetFile)
                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = mimeType
                    putExtra(Intent.EXTRA_STREAM, contentUri)
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    clipData = ClipData.newRawUri(title, contentUri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    val combinedText = listOfNotNull(
                        text?.takeIf { it.isNotEmpty() },
                        url?.takeIf { it.isNotEmpty() }
                    ).joinToString("\n")
                    if (combinedText.isNotEmpty()) {
                        putExtra(Intent.EXTRA_TEXT, combinedText)
                    }
                }

                val act = activity
                if (act == null || act.isFinishing || act.isDestroyed) {
                    call.resolve(JSObject().put("ok", false).put("error", "no_activity"))
                    return@runIo
                }

                act.runOnUiThread {
                    if (act.isFinishing || act.isDestroyed) {
                        call.resolve(JSObject().put("ok", false).put("error", "no_activity"))
                        return@runOnUiThread
                    }
                    try {
                        val chooser = Intent.createChooser(shareIntent, title).apply {
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        act.startActivity(chooser)
                        call.resolve(JSObject().put("ok", true))
                    } catch (e: Exception) {
                        call.resolve(
                            JSObject().put("ok", false).put("error", e.message ?: "chooser_failed")
                        )
                    }
                }
            } catch (e: Exception) {
                call.resolve(JSObject().put("ok", false).put("error", e.message ?: "share_failed"))
            }
        }
    }

    @PluginMethod
    fun exportJsonFile(call: PluginCall) {
        val jsonText = call.getString("jsonText")
        if (jsonText == null) {
            call.resolve(JSObject().put("ok", false).put("error", "missing_json"))
            return
        }
        val baseName = sanitizeFilename(call.getString("filename"), "pozy-poses.json")
        val safeFilename = if (baseName.endsWith(".json", ignoreCase = true)) {
            baseName
        } else {
            "$baseName.json"
        }

        if (!acquireSafSlot()) {
            call.resolve(JSObject().put("ok", false).put("error", "saf_busy"))
            return
        }

        pendingSafJson.set(jsonText)
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, safeFilename)
        }
        try {
            startActivityForResult(call, intent, "handleExportJsonSafResult")
        } catch (e: Exception) {
            clearPendingSafState()
            call.resolve(JSObject().put("ok", false).put("error", e.message ?: "saf_launch_failed"))
        }
    }

    @ActivityCallback
    fun handleExportJsonSafResult(call: PluginCall?, result: ActivityResult) {
        val jsonText = pendingSafJson.getAndSet(null)
        val uri = result.data?.data

        if (result.resultCode == Activity.RESULT_CANCELED) {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("aborted", true))
            return
        }
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("error", "missing_saf_uri"))
            return
        }
        if (jsonText == null) {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("error", "missing_json"))
            return
        }

        runIo(onRejected = {
            clearPendingSafState()
            call?.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed"))
        }) {
            var openedOutput = false
            try {
                val appCtx = context?.applicationContext ?: throw IOException("no_context")
                val outStream = appCtx.contentResolver.openOutputStream(uri)
                    ?: throw IOException("cannot_open_json_output")
                openedOutput = true
                outStream.use { out ->
                    out.write(jsonText.toByteArray(Charsets.UTF_8))
                    out.flush()
                }
                call?.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                if (openedOutput) deleteSafDocumentBestEffort(uri)
                call?.resolve(
                    JSObject().put("ok", false).put("error", e.message ?: "json_write_failed")
                )
            } finally {
                safStartedAtMs.set(0L)
                safInFlight.set(false)
            }
        }
    }

    @PluginMethod
    fun deleteCachedShot(call: PluginCall) {
        val target = resolveSafeCacheFile(call.getString("filePath"), SHOTS_DIR)
        if (target == null) {
            call.resolve(JSObject().put("deleted", false))
            return
        }
        runIo(onRejected = {
            call.resolve(JSObject().put("deleted", false))
        }) {
            val deleted = try {
                target.isFile && target.delete()
            } catch (_: Exception) {
                false
            }
            call.resolve(JSObject().put("deleted", deleted))
        }
    }

    @PluginMethod
    fun purgeShotCache(call: PluginCall) {
        val includeCurrentSession = call.getBoolean("includeCurrentSession") ?: false
        runIo(onRejected = {
            call.reject("purge_executor_rejected")
        }) {
            try {
                var deletedCount = 0
                deletedCount += purgeStaleFilesIn(SHOTS_DIR, includeCurrentSession)
                deletedCount += purgeStaleFilesIn(SHARE_OUT_DIR, false)
                deletedCount += purgeOrphanInboxDirs()
                call.resolve(JSObject().put("deletedCount", deletedCount))
            } catch (e: Exception) {
                call.reject(e.message ?: "purge_failed")
            }
        }
    }

    private fun writeToMediaStoreQ(
        sourceFile: File?,
        base64Data: String?,
        filename: String,
        mimeType: String
    ): JSObject {
        val appCtx = context?.applicationContext
            ?: return JSObject().put("ok", false).put("error", "no_context")
        val resolver = appCtx.contentResolver
        var insertedUri: Uri? = null

        return try {
            val decodedBytes = if (sourceFile != null) {
                if (!sourceFile.isFile) throw IOException("missing_source_file")
                null
            } else {
                decodeBase64Safe(base64Data) ?: throw IOException("invalid_base64")
            }

            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, mimeType)
                put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/Pozy")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return JSObject().put("ok", false).put("error", "mediastore_insert_failed")
            insertedUri = uri

            val outStream = resolver.openOutputStream(uri)
                ?: throw IOException("cannot_open_mediastore_output")
            outStream.use { out ->
                if (sourceFile != null) {
                    FileInputStream(sourceFile).use { input -> input.copyTo(out) }
                } else {
                    out.write(decodedBytes!!)
                }
                out.flush()
            }
            val publishValues = ContentValues().apply {
                put(MediaStore.Images.Media.IS_PENDING, 0)
            }
            resolver.update(uri, publishValues, null, null)
            JSObject()
                .put("ok", true)
                .put("storage", "gallery")
                .put("uri", uri.toString())
        } catch (e: Exception) {
            insertedUri?.let { uri ->
                try {
                    resolver.delete(uri, null, null)
                } catch (_: Exception) {
                    // Игнорируем ошибку отката незавершённой записи MediaStore
                }
            }
            JSObject().put("ok", false).put("error", e.message ?: "mediastore_write_failed")
        }
    }

    private fun purgeStaleFilesIn(subdir: String, includeCurrentSession: Boolean = false): Int {
        val appCtx = context?.applicationContext ?: return 0
        val dir = try {
            File(appCtx.cacheDir, subdir).canonicalFile
        } catch (_: Exception) {
            return 0
        }
        if (!dir.isDirectory) return 0
        val prefix = dir.canonicalPath + File.separator
        var count = 0
        for (entry in dir.listFiles().orEmpty()) {
            try {
                val canonical = entry.canonicalFile
                if (!canonical.canonicalPath.startsWith(prefix)) continue
                val eligible = includeCurrentSession || canonical.lastModified() < sessionStartMs
                if (canonical.isFile && eligible && canonical.delete()) {
                    count += 1
                }
            } catch (_: Exception) {
                // Продолжаем очистку остальных временных файлов
            }
        }
        return count
    }

    private fun purgeOrphanInboxDirs(): Int {
        val appCtx = context?.applicationContext ?: return 0
        val inboxDir = try {
            File(appCtx.cacheDir, SHARE_INBOX_DIR).canonicalFile
        } catch (_: Exception) {
            return 0
        }
        if (!inboxDir.isDirectory) return 0
        val activeBatchId = try {
            PozyShareIntentPlugin.getActiveBatchId()
        } catch (_: Throwable) {
            null
        }
        val prefix = inboxDir.canonicalPath + File.separator
        var count = 0
        for (entry in inboxDir.listFiles().orEmpty()) {
            val protectedBySet = try {
                PozyShareIntentPlugin.isActiveBatchId(entry.name)
            } catch (_: Throwable) {
                false
            }
            if (protectedBySet || (activeBatchId != null && entry.name == activeBatchId)) continue
            try {
                val canonical = entry.canonicalFile
                if (!canonical.canonicalPath.startsWith(prefix)) continue
                if (canonical.lastModified() >= sessionStartMs) continue
                val removed = if (canonical.isDirectory) {
                    canonical.deleteRecursively()
                } else {
                    canonical.delete()
                }
                if (removed) count += 1
            } catch (_: Exception) {
                // Продолжаем очистку осиротевших подкаталогов
            }
        }
        return count
    }

    private fun resolveSafeCacheFile(rawPath: String?, expectedSubdir: String): File? {
        val appCtx = context?.applicationContext ?: return null
        val trimmed = rawPath?.trim() ?: return null
        if (trimmed.isEmpty() || trimmed.startsWith("/") || trimmed.contains("//")) return null
        val lower = trimmed.lowercase()
        if (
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
        if (parts.size !in 2..3 || parts[0] != expectedSubdir) return null
        for (i in 1 until parts.size) {
            val seg = parts[i]
            if (seg == "." || seg == ".." || !SAFE_SEGMENT_RE.matches(seg)) return null
        }
        return try {
            val baseDir = File(appCtx.cacheDir, expectedSubdir).canonicalFile
            val target = File(appCtx.cacheDir, trimmed).canonicalFile
            if (!target.canonicalPath.startsWith(baseDir.canonicalPath + File.separator)) {
                null
            } else {
                target
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun sanitizeFilename(raw: String?, fallback: String): String {
        val trimmed = raw?.trim() ?: return fallback
        if (trimmed.isEmpty()) return fallback
        val leaf = trimmed.substringAfterLast('/').substringAfterLast('\\')
        val cleaned = leaf
            .replace("..", "_")
            .replace(UNSAFE_FILENAME_CHARS_RE, "_")
            .trimStart('.')
            .take(120)
        return if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") fallback else cleaned
    }

    private fun decodeBase64Safe(raw: String?): ByteArray? {
        val trimmed = raw?.trim() ?: return null
        if (trimmed.isEmpty()) return null
        val payload = if (trimmed.startsWith("data:", ignoreCase = true)) {
            val commaIdx = trimmed.indexOf(',')
            if (commaIdx >= 0) trimmed.substring(commaIdx + 1) else trimmed
        } else {
            trimmed
        }
        if (payload.length > ((MAX_BASE64_BYTES * 4L) / 3L) + 16L) return null
        return try {
            val decoded = Base64.decode(payload, Base64.DEFAULT)
            if (decoded.isEmpty() || decoded.size > MAX_BASE64_BYTES) null else decoded
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}
