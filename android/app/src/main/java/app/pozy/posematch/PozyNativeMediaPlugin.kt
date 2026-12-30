package app.pozy.posematch

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Environment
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
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

@CapacitorPlugin(name = "PozyNativeMedia")
class PozyNativeMediaPlugin : Plugin() {

    private val sessionStartMs = System.currentTimeMillis()
    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val safInFlight = AtomicBoolean(false)

    private val pendingSafSourceFile = AtomicReference<File?>(null)
    private val pendingSafBase64 = AtomicReference<String?>(null)
    private val pendingSafJson = AtomicReference<String?>(null)

    companion object {
        private const val SHOTS_DIR = "pozy_shots"
        private const val SHARE_OUT_DIR = "pozy_share_out"
        private const val SHARE_INBOX_DIR = "pozy_share_inbox"
        private val SAFE_SEGMENT_RE = Regex("^[A-Za-z0-9._-]{1,128}$")
        private val UNSAFE_FILENAME_CHARS_RE = Regex("[^A-Za-z0-9._-]")
    }

    override fun handleOnDestroy() {
        pendingSafSourceFile.set(null)
        pendingSafBase64.set(null)
        pendingSafJson.set(null)
        safInFlight.set(false)
        ioExecutor.shutdown()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun saveToGallery(call: PluginCall) {
        val rawPath = call.getString("filePath")
        val base64Data = call.getString("base64Data")
        val filename = sanitizeFilename(call.getString("filename"), "pozy-shot.jpg")
        val mimeType = call.getString("mimeType")?.trim()?.takeIf { it.isNotEmpty() } ?: "image/jpeg"

        val sourceFile = if (!rawPath.isNullOrBlank()) {
            resolveSafeCacheFile(rawPath, SHOTS_DIR)?.takeIf { it.isFile }
        } else {
            null
        }
        val hasBase64 = !base64Data.isNullOrBlank()
        if (sourceFile == null && !hasBase64) {
            call.resolve(JSObject().put("ok", false).put("error", "invalid_media_input"))
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ioExecutor.execute {
                val res = writeToMediaStoreQ(sourceFile, base64Data, filename, mimeType)
                call.resolve(res)
            }
            return
        }

        if (!safInFlight.compareAndSet(false, true)) {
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
            pendingSafSourceFile.set(null)
            pendingSafBase64.set(null)
            safInFlight.set(false)
            call.resolve(JSObject().put("ok", false).put("error", e.message ?: "saf_launch_failed"))
        }
    }

    @ActivityCallback
    fun handleSaveToGallerySafResult(call: PluginCall?, result: ActivityResult) {
        val sourceFile = pendingSafSourceFile.getAndSet(null)
        val base64Data = pendingSafBase64.getAndSet(null)
        val uri = result.data?.data

        if (
            result.resultCode == Activity.RESULT_CANCELED ||
            result.resultCode != Activity.RESULT_OK ||
            uri == null
        ) {
            safInFlight.set(false)
            call?.resolve(JSObject().put("ok", false).put("aborted", true))
            return
        }

        ioExecutor.execute {
            try {
                val resolver = context.contentResolver
                val outStream = resolver.openOutputStream(uri)
                    ?: throw IOException("cannot_open_saf_output")
                outStream.use { out ->
                    if (sourceFile != null) {
                        FileInputStream(sourceFile).use { input -> input.copyTo(out) }
                    } else {
                        val bytes = decodeBase64Safe(base64Data)
                            ?: throw IOException("invalid_base64")
                        out.write(bytes)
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
                call?.resolve(
                    JSObject().put("ok", false).put("error", e.message ?: "saf_write_failed")
                )
            } finally {
                safInFlight.set(false)
            }
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val rawPath = call.getString("filePath")
        val base64Data = call.getString("base64Data")
        val filename = sanitizeFilename(call.getString("filename"), "pozy-share.jpg")
        val mimeType = call.getString("mimeType")?.trim()?.takeIf { it.isNotEmpty() } ?: "image/jpeg"
        val title = call.getString("title")?.trim()?.takeIf { it.isNotEmpty() } ?: "Pozy"
        val text = call.getString("text")?.trim()
        val url = call.getString("url")?.trim()

        ioExecutor.execute {
            try {
                val targetFile = when {
                    !rawPath.isNullOrBlank() -> {
                        resolveSafeCacheFile(rawPath, SHOTS_DIR)?.takeIf { it.isFile }
                            ?: throw IOException("invalid_file_path")
                    }
                    !base64Data.isNullOrBlank() -> {
                        val bytes = decodeBase64Safe(base64Data)
                            ?: throw IOException("invalid_base64")
                        val outDir = File(context.cacheDir, SHARE_OUT_DIR).canonicalFile
                        if (!outDir.exists()) outDir.mkdirs()
                        val uniqueName = "${System.currentTimeMillis()}-$filename"
                        val outFile = File(outDir, uniqueName).canonicalFile
                        if (!outFile.canonicalPath.startsWith(outDir.canonicalPath + File.separator)) {
                            throw SecurityException("path_escape")
                        }
                        outFile.writeBytes(bytes)
                        outFile
                    }
                    else -> throw IOException("invalid_share_input")
                }

                val authority = "${context.packageName}.fileprovider"
                val contentUri = FileProvider.getUriForFile(context, authority, targetFile)
                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = mimeType
                    putExtra(Intent.EXTRA_STREAM, contentUri)
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    clipData = ClipData.newRawUri(null, contentUri)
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
                if (act == null) {
                    call.resolve(JSObject().put("ok", false).put("error", "no_activity"))
                    return@execute
                }

                act.runOnUiThread {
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

        if (!safInFlight.compareAndSet(false, true)) {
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
            pendingSafJson.set(null)
            safInFlight.set(false)
            call.resolve(JSObject().put("ok", false).put("error", e.message ?: "saf_launch_failed"))
        }
    }

    @ActivityCallback
    fun handleExportJsonSafResult(call: PluginCall?, result: ActivityResult) {
        val jsonText = pendingSafJson.getAndSet(null)
        val uri = result.data?.data

        if (
            result.resultCode == Activity.RESULT_CANCELED ||
            result.resultCode != Activity.RESULT_OK ||
            uri == null
        ) {
            safInFlight.set(false)
            call?.resolve(JSObject().put("ok", false).put("aborted", true))
            return
        }
        if (jsonText == null) {
            safInFlight.set(false)
            call?.resolve(JSObject().put("ok", false).put("error", "missing_json"))
            return
        }

        ioExecutor.execute {
            try {
                val outStream = context.contentResolver.openOutputStream(uri)
                    ?: throw IOException("cannot_open_json_output")
                outStream.use { out ->
                    out.write(jsonText.toByteArray(Charsets.UTF_8))
                    out.flush()
                }
                call?.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call?.resolve(
                    JSObject().put("ok", false).put("error", e.message ?: "json_write_failed")
                )
            } finally {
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
        ioExecutor.execute {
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
        ioExecutor.execute {
            var deletedCount = 0
            deletedCount += purgeStaleFilesIn(SHOTS_DIR)
            deletedCount += purgeStaleFilesIn(SHARE_OUT_DIR)
            deletedCount += purgeOrphanInboxDirs()
            call.resolve(JSObject().put("deletedCount", deletedCount))
        }
    }

    private fun writeToMediaStoreQ(
        sourceFile: File?,
        base64Data: String?,
        filename: String,
        mimeType: String
    ): JSObject {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, filename)
            put(MediaStore.Images.Media.MIME_TYPE, mimeType)
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/Pozy")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: return JSObject().put("ok", false).put("error", "mediastore_insert_failed")

        return try {
            val outStream = resolver.openOutputStream(uri)
                ?: throw IOException("cannot_open_mediastore_output")
            outStream.use { out ->
                if (sourceFile != null) {
                    FileInputStream(sourceFile).use { input -> input.copyTo(out) }
                } else {
                    val bytes = decodeBase64Safe(base64Data)
                        ?: throw IOException("invalid_base64")
                    out.write(bytes)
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
            try {
                resolver.delete(uri, null, null)
            } catch (_: Exception) {
                // Игнорируем ошибку отката незавершённой записи MediaStore
            }
            JSObject().put("ok", false).put("error", e.message ?: "mediastore_write_failed")
        }
    }

    private fun purgeStaleFilesIn(subdir: String): Int {
        val dir = try {
            File(context.cacheDir, subdir).canonicalFile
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
                if (canonical.isFile && canonical.lastModified() < sessionStartMs && canonical.delete()) {
                    count += 1
                }
            } catch (_: Exception) {
                // Продолжаем очистку остальных временных файлов
            }
        }
        return count
    }

    private fun purgeOrphanInboxDirs(): Int {
        val inboxDir = try {
            File(context.cacheDir, SHARE_INBOX_DIR).canonicalFile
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
            if (activeBatchId != null && entry.name == activeBatchId) continue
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
            val baseDir = File(context.cacheDir, expectedSubdir).canonicalFile
            val target = File(context.cacheDir, trimmed).canonicalFile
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
        val cleaned = leaf.replace("..", "_").replace(UNSAFE_FILENAME_CHARS_RE, "_").take(120)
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
        return try {
            val decoded = Base64.decode(payload, Base64.DEFAULT)
            if (decoded.isEmpty()) null else decoded
        } catch (_: IllegalArgumentException) {
            null
        }
    }
}
