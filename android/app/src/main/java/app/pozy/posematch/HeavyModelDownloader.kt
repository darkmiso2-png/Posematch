package app.pozy.posematch

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

object HeavyModelDownloader {

    const val HEAVY_MODEL_URL =
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/" +
            "pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task"
    const val HEAVY_MODEL_SHA256 =
        "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b"
    const val HEAVY_MODEL_BYTES = 30_664_242L
    const val MAX_BYTES = 40_000_000L

    private const val MODELS_SUBDIR = "models"
    private const val HEAVY_MODEL_FILENAME = "pose_landmarker_heavy.task"
    private const val ALLOWED_HOST = "storage.googleapis.com"
    private const val ALLOWED_PATH_PREFIX = "/mediapipe-models/"
    private const val CONNECT_TIMEOUT_MS = 7_000
    private const val READ_TIMEOUT_MS = 15_000
    private const val MAX_REDIRECTS = 3
    private const val COPY_BUFFER_SIZE = 16 * 1024

    data class PrefetchResult(
        val started: Boolean,
        val alreadyReady: Boolean = false,
        val skippedReason: String? = null
    )

    data class DownloadResult(
        val ok: Boolean,
        val bytes: Long = 0L,
        val error: String? = null
    )

    data class HeavyModelStatus(
        val ready: Boolean,
        val bytes: Long,
        val downloading: Boolean
    )

    private val downloadInFlight = AtomicBoolean(false)
    private val downloadExecutor: ExecutorService = Executors.newSingleThreadExecutor {
        Thread(it, "pozy-heavy-dl").apply { isDaemon = true }
    }
    private val verifyLock = Any()
    private var verifiedPath: String = ""
    private var verifiedLength: Long = -1L
    private var verifiedLastMod: Long = -1L
    private var verifiedOk: Boolean = false

    fun isAllowedModelUrl(rawUrl: String?): Boolean {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty()) return false
        return try {
            val uri = URI(trimmed)
            val scheme = uri.scheme?.lowercase() ?: return false
            val host = uri.host?.lowercase() ?: return false
            val rawPath = uri.rawPath ?: return false
            val lowerPath = rawPath.lowercase()
            if (scheme != "https") return false
            if (host != ALLOWED_HOST) return false
            if (uri.userInfo != null) return false
            if (uri.port != -1 && uri.port != 443) return false
            if (!rawPath.startsWith(ALLOWED_PATH_PREFIX)) return false
            if (
                rawPath.contains("..") ||
                rawPath.contains("\\") ||
                rawPath.contains('\u0000') ||
                lowerPath.contains("%2e") ||
                lowerPath.contains("%5c")
            ) {
                return false
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun evaluateWifiPrefetchPolicy(
        alreadyReady: Boolean,
        alreadyDownloading: Boolean,
        hasPermission: Boolean,
        isUnmeteredWifi: Boolean
    ): PrefetchResult = when {
        alreadyReady -> PrefetchResult(started = false, alreadyReady = true, skippedReason = null)
        alreadyDownloading -> PrefetchResult(started = false, skippedReason = "already_downloading")
        !hasPermission -> PrefetchResult(started = false, skippedReason = "no_permission")
        !isUnmeteredWifi -> PrefetchResult(started = false, skippedReason = "metered_or_no_wifi")
        else -> PrefetchResult(started = true, alreadyReady = false, skippedReason = null)
    }

    fun tryAcquireSingleFlight(flag: AtomicBoolean): Boolean = flag.compareAndSet(false, true)

    fun downloadStreamToAtomicFile(
        input: InputStream,
        targetFile: File,
        expectedSha256: String = HEAVY_MODEL_SHA256,
        maxBytes: Long = MAX_BYTES
    ): DownloadResult {
        val parent = targetFile.parentFile
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            return DownloadResult(ok = false, error = "mkdir_failed")
        }
        val partFile = File(parent, "${targetFile.name}.part")
        if (partFile.exists()) partFile.delete()

        var totalBytes = 0L
        var maxBytesExceeded = false
        return try {
            val digest = MessageDigest.getInstance("SHA-256")
            FileOutputStream(partFile).use { fos ->
                val buf = ByteArray(COPY_BUFFER_SIZE)
                while (true) {
                    val read = input.read(buf)
                    if (read < 0) break
                    if (read == 0) continue
                    totalBytes += read
                    if (totalBytes > maxBytes) {
                        maxBytesExceeded = true
                        break
                    }
                    digest.update(buf, 0, read)
                    fos.write(buf, 0, read)
                }
                if (!maxBytesExceeded) fos.flush()
            }
            if (maxBytesExceeded) {
                safeDelete(partFile)
                return DownloadResult(ok = false, error = "max_bytes_exceeded")
            }
            if (totalBytes <= 0L) {
                safeDelete(partFile)
                return DownloadResult(ok = false, error = "empty_stream")
            }
            val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
            if (!actualSha.equals(expectedSha256.trim(), ignoreCase = true)) {
                safeDelete(partFile)
                return DownloadResult(ok = false, error = "sha256_mismatch")
            }
            if (!atomicReplace(partFile, targetFile)) {
                safeDelete(partFile)
                return DownloadResult(ok = false, error = "atomic_rename_failed")
            }
            DownloadResult(ok = true, bytes = totalBytes)
        } catch (t: Throwable) {
            safeDelete(partFile)
            DownloadResult(ok = false, error = t.message ?: "download_failed")
        }
    }

    fun getModelFile(context: Context): File {
        val dir = File(context.applicationContext.filesDir, MODELS_SUBDIR)
        return File(dir, HEAVY_MODEL_FILENAME)
    }

    fun isVerifiedModelFile(
        file: File,
        expectedBytes: Long = HEAVY_MODEL_BYTES,
        expectedSha256: String = HEAVY_MODEL_SHA256
    ): Boolean {
        if (!file.isFile) return false
        val len = file.length()
        if (len != expectedBytes || len !in 1L..MAX_BYTES) return false
        val path = file.absolutePath
        val lastMod = file.lastModified()
        synchronized(verifyLock) {
            if (path == verifiedPath && len == verifiedLength && lastMod == verifiedLastMod) {
                return verifiedOk
            }
        }
        val ok = computeFileSha256(file)?.equals(expectedSha256.trim(), ignoreCase = true) == true
        synchronized(verifyLock) {
            verifiedPath = path
            verifiedLength = len
            verifiedLastMod = lastMod
            verifiedOk = ok
        }
        return ok
    }

    fun deleteCorruptModel(context: Context) {
        val file = getModelFile(context)
        safeDelete(file)
        synchronized(verifyLock) {
            if (verifiedPath == file.absolutePath) {
                verifiedPath = ""
                verifiedLength = -1L
                verifiedLastMod = -1L
                verifiedOk = false
            }
        }
    }

    fun isHeavyModelReady(context: Context): Boolean = isVerifiedModelFile(getModelFile(context))

    fun isDownloading(): Boolean = downloadInFlight.get()

    fun getStatus(context: Context): HeavyModelStatus {
        val file = getModelFile(context)
        val ready = isVerifiedModelFile(file)
        return HeavyModelStatus(
            ready = ready,
            bytes = if (ready) file.length() else 0L,
            downloading = downloadInFlight.get()
        )
    }

    fun loadHeavyModelBuffer(context: Context): MappedByteBuffer? {
        val file = getModelFile(context)
        if (!isVerifiedModelFile(file)) {
            if (file.exists()) deleteCorruptModel(context)
            return null
        }
        return try {
            RandomAccessFile(file, "r").use { raf ->
                raf.channel.use { channel ->
                    channel.map(FileChannel.MapMode.READ_ONLY, 0L, channel.size())
                }
            }
        } catch (_: Throwable) {
            null
        }
    }

    fun startBackgroundDownload(context: Context, boundWifiNetwork: Network? = null): Boolean {
        val appCtx = context.applicationContext
        if (isHeavyModelReady(appCtx)) return false
        if (!tryAcquireSingleFlight(downloadInFlight)) return false
        val targetFile = getModelFile(appCtx)
        return try {
            downloadExecutor.execute {
                try {
                    downloadBlocking(targetFile, HEAVY_MODEL_URL, appCtx, boundWifiNetwork)
                } finally {
                    downloadInFlight.set(false)
                }
            }
            true
        } catch (_: Throwable) {
            downloadInFlight.set(false)
            false
        }
    }

    fun maybePrefetchOnWifi(context: Context): PrefetchResult {
        val appCtx = context.applicationContext
        val ready = isHeavyModelReady(appCtx)
        val downloading = downloadInFlight.get()
        if (ready || downloading) {
            return evaluateWifiPrefetchPolicy(
                alreadyReady = ready,
                alreadyDownloading = downloading,
                hasPermission = true,
                isUnmeteredWifi = false
            )
        }

        val (hasPermission, wifiNetwork) = findUnmeteredWifiNetwork(appCtx)
        val policy = evaluateWifiPrefetchPolicy(
            alreadyReady = false,
            alreadyDownloading = false,
            hasPermission = hasPermission,
            isUnmeteredWifi = wifiNetwork != null
        )
        if (!policy.started) return policy

        val launched = startBackgroundDownload(appCtx, wifiNetwork)
        if (launched) return PrefetchResult(started = true)
        return if (isHeavyModelReady(appCtx)) {
            PrefetchResult(started = false, alreadyReady = true)
        } else {
            PrefetchResult(started = false, skippedReason = "already_downloading")
        }
    }

    fun downloadBlocking(
        targetFile: File,
        initialUrl: String = HEAVY_MODEL_URL,
        appCtx: Context? = null,
        boundWifiNetwork: Network? = null
    ): DownloadResult {
        var currentUrl = initialUrl
        for (hop in 0..MAX_REDIRECTS) {
            if (!isAllowedModelUrl(currentUrl)) {
                return DownloadResult(ok = false, error = "blocked_url")
            }
            if (boundWifiNetwork != null && appCtx != null && !isNetworkStillUnmeteredWifi(appCtx, boundWifiNetwork)) {
                return DownloadResult(ok = false, error = "wifi_lost")
            }
            var conn: HttpURLConnection? = null
            try {
                val parsedUrl = URL(currentUrl)
                val opened = (if (boundWifiNetwork != null) boundWifiNetwork.openConnection(parsedUrl) else parsedUrl.openConnection()) as? HttpURLConnection
                    ?: return DownloadResult(ok = false, error = "unsupported_connection")
                conn = opened
                opened.instanceFollowRedirects = false
                opened.connectTimeout = CONNECT_TIMEOUT_MS
                opened.readTimeout = READ_TIMEOUT_MS
                opened.requestMethod = "GET"

                val code = opened.responseCode
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    if (hop >= MAX_REDIRECTS) {
                        return DownloadResult(ok = false, error = "too_many_redirects")
                    }
                    val location = opened.getHeaderField("Location")?.trim()
                    if (location.isNullOrEmpty()) {
                        return DownloadResult(ok = false, error = "missing_redirect_location")
                    }
                    val nextUrl = URL(parsedUrl, location).toString()
                    if (!isAllowedModelUrl(nextUrl)) {
                        return DownloadResult(ok = false, error = "blocked_redirect_url")
                    }
                    currentUrl = nextUrl
                    continue
                }
                if (code != HttpURLConnection.HTTP_OK) {
                    return DownloadResult(ok = false, error = "http_$code")
                }
                val declaredLength = opened.contentLengthLong
                if (declaredLength > MAX_BYTES) {
                    return DownloadResult(ok = false, error = "max_bytes_exceeded")
                }
                return opened.inputStream.use { stream ->
                    downloadStreamToAtomicFile(stream, targetFile)
                }
            } catch (t: Throwable) {
                return DownloadResult(ok = false, error = t.message ?: "network_error")
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Throwable) {
                    // Игнорируем ошибку закрытия соединения
                }
            }
        }
        return DownloadResult(ok = false, error = "too_many_redirects")
    }

    private fun isNetworkStillUnmeteredWifi(appCtx: Context, network: Network): Boolean {
        return try {
            val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Throwable) {
            false
        }
    }

    private fun findUnmeteredWifiNetwork(appCtx: Context): Pair<Boolean, Network?> {
        return try {
            val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return Pair(true, null)
            val activeNetwork = cm.activeNetwork ?: return Pair(true, null)
            val caps = cm.getNetworkCapabilities(activeNetwork) ?: return Pair(true, null)
            val ok = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            Pair(true, if (ok) activeNetwork else null)
        } catch (_: SecurityException) {
            Pair(false, null)
        } catch (_: Throwable) {
            Pair(true, null)
        }
    }

    private fun computeFileSha256(file: File): String? {
        return try {
            val digest = MessageDigest.getInstance("SHA-256")
            val buf = ByteArray(COPY_BUFFER_SIZE)
            file.inputStream().use { input ->
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    if (n > 0) digest.update(buf, 0, n)
                }
            }
            digest.digest().joinToString("") { "%02x".format(it) }
        } catch (_: Throwable) {
            null
        }
    }

    private fun atomicReplace(partFile: File, targetFile: File): Boolean {
        if (partFile.renameTo(targetFile)) return true
        return try {
            Files.move(
                partFile.toPath(),
                targetFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING
            )
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun safeDelete(file: File) {
        try {
            if (file.exists()) file.delete()
        } catch (_: Throwable) {
            // Игнорируем ошибку очистки временного файла
        }
    }
}
