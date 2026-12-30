package app.pozy.posematch

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.util.Locale
import kotlin.math.abs

/**
 * Чистый Kotlin-хелпер для `[5.1]` диапазонов масштаба CameraX и нативной диагностики устройства
 * (реальная модель/версия Android вместо UA-редакшена `Android 10; K`, GPU и доступные объективы).
 */
object CameraLensZoomHelper {

    data class ZoomSnapshot(
        val zoomRatio: Float,
        val minZoomRatio: Float,
        val maxZoomRatio: Float,
        val facingMode: String,
        val bindEpoch: Long,
        val zoomSeq: Long = 0L,
        val zoomEpoch: Long = 0L
    )

    data class RearLensDiag(
        val availableLenses: List<String>,
        val zoomRange: String,
        val rearCount: Int,
        val frontCount: Int
    )

    private const val EPS = 0.0001f
    private const val ULTRA_WIDE_MAX_MIN_ZOOM = 0.62f
    private const val TELE_MIN_MAX_ZOOM = 2.0f - EPS

    internal fun computeAvailableLensLabels(minZoom: Float, maxZoom: Float, facingMode: String): List<String> {
        if (facingMode != "environment") return emptyList()
        if (!minZoom.isFinite() || !maxZoom.isFinite() || minZoom <= 0f || maxZoom < minZoom) {
            return emptyList()
        }
        val out = ArrayList<String>(3)
        if (minZoom <= ULTRA_WIDE_MAX_MIN_ZOOM + EPS) {
            out.add(if (minZoom <= 0.55f + EPS) "0.5x" else "0.6x")
        }
        if (minZoom <= 1.0f + EPS && maxZoom >= 1.0f - EPS) {
            out.add("1x")
        }
        if (maxZoom >= TELE_MIN_MAX_ZOOM) {
            out.add("2x")
        }
        return if (out.size >= 2) out else emptyList()
    }

    internal fun clampZoomRatio(target: Float, minZoom: Float, maxZoom: Float): Float {
        if (!minZoom.isFinite() || !maxZoom.isFinite() || minZoom <= 0f || maxZoom < minZoom) {
            return 1f
        }
        val safeTarget = if (target.isFinite() && target > 0f) target else 1f
        return safeTarget.coerceIn(minZoom, maxZoom)
    }

    internal fun isZoomResponseValid(
        requestEpoch: Long,
        activeEpoch: Long,
        requestSeq: Long,
        latestSeq: Long
    ): Boolean = requestEpoch > 0L && requestEpoch == activeEpoch && requestSeq == latestSeq

    internal fun shouldAcceptZoomEvent(eventEpoch: Long, activeEpoch: Long): Boolean =
        eventEpoch > 0L && eventEpoch == activeEpoch

    fun toZoomJsObject(snap: ZoomSnapshot): JSObject = JSObject()
        .put("zoomRatio", snap.zoomRatio.toDouble())
        .put("minZoomRatio", snap.minZoomRatio.toDouble())
        .put("maxZoomRatio", snap.maxZoomRatio.toDouble())
        .put("facingMode", snap.facingMode)
        .put("bindEpoch", snap.bindEpoch)
        .put("zoomSeq", snap.zoomSeq)
        .put("zoomEpoch", snap.zoomEpoch)

    internal fun formatZoomRange(minZoom: Float, maxZoom: Float): String {
        if (!minZoom.isFinite() || !maxZoom.isFinite() || minZoom <= 0f || maxZoom < minZoom) return ""
        return String.format(Locale.US, "%.1fx-%.1fx", minZoom, maxZoom)
    }

    internal fun formatDeviceModel(manufacturer: String?, model: String?): String {
        val mfg = manufacturer?.trim().orEmpty()
        val mod = model?.trim().orEmpty()
        if (mfg.isEmpty() && mod.isEmpty()) return "Android"
        if (mfg.isEmpty()) return mod
        if (mod.isEmpty()) return mfg
        return if (mod.lowercase(Locale.US).startsWith(mfg.lowercase(Locale.US))) mod else "$mfg $mod"
    }

    @Suppress("DEPRECATION")
    fun readAppVersionInfo(context: Context): Pair<String, Long> {
        return runCatching {
            val pm = context.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                pm.getPackageInfo(context.packageName, 0)
            }
            val name = info.versionName?.trim()?.takeIf { it.isNotEmpty() } ?: "1.0"
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                info.versionCode.toLong()
            }
            Pair(name, code)
        }.getOrDefault(Pair("1.0", 0L))
    }

    fun probeRearZoomFallback(context: Context): RearLensDiag {
        val mgr = context.applicationContext.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
            ?: return RearLensDiag(emptyList(), "", 0, 0)
        var rearCount = 0
        var frontCount = 0
        var bestMin = Float.POSITIVE_INFINITY
        var bestMax = 0f
        for (id in runCatching { mgr.cameraIdList }.getOrNull().orEmpty()) {
            runCatching {
                val c = mgr.getCameraCharacteristics(id)
                val caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)
                if (caps != null && !caps.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_BACKWARD_COMPATIBLE)) {
                    return@runCatching
                }
                when (c.get(CameraCharacteristics.LENS_FACING)) {
                    CameraCharacteristics.LENS_FACING_BACK -> {
                        rearCount += 1
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            val range = c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE)
                            if (range != null) {
                                val lo = range.lower
                                val hi = range.upper
                                if (lo.isFinite() && hi.isFinite() && hi >= lo && (lo < bestMin || (abs(lo - bestMin) < EPS && hi > bestMax))) {
                                    bestMin = lo
                                    bestMax = hi
                                }
                            }
                        } else {
                            val maxDigital = c.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 1f
                            if (maxDigital.isFinite() && maxDigital > bestMax) {
                                bestMin = minOf(bestMin, 1f)
                                bestMax = maxDigital
                            }
                        }
                    }
                    CameraCharacteristics.LENS_FACING_FRONT -> frontCount += 1
                }
            }
        }
        if (!bestMin.isFinite() || bestMax <= 0f) {
            return RearLensDiag(emptyList(), "", rearCount, frontCount)
        }
        return RearLensDiag(
            availableLenses = computeAvailableLensLabels(bestMin, bestMax, "environment"),
            zoomRange = formatZoomRange(bestMin, bestMax),
            rearCount = rearCount,
            frontCount = frontCount
        )
    }

    fun appendDeviceDiagnostics(
        target: JSObject,
        context: Context?,
        lastRearZoom: ZoomSnapshot?,
        delegateGuard: MlDelegateGuard?
    ) {
        target.put("deviceModel", formatDeviceModel(Build.MANUFACTURER, Build.MODEL))
        target.put("androidVersion", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
        if (context != null) {
            val (verName, verCode) = readAppVersionInfo(context.applicationContext)
            target.put("appVersionName", verName)
            target.put("appVersionCode", verCode)
        }
        delegateGuard?.getCachedGlRenderer()?.takeIf { it.isNotBlank() }?.let {
            target.put("glRenderer", it)
        }
        val probed = if (context != null) probeRearZoomFallback(context) else RearLensDiag(emptyList(), "", 0, 0)
        val lenses = if (lastRearZoom != null) {
            computeAvailableLensLabels(lastRearZoom.minZoomRatio, lastRearZoom.maxZoomRatio, "environment")
        } else {
            probed.availableLenses
        }
        val range = if (lastRearZoom != null) {
            formatZoomRange(lastRearZoom.minZoomRatio, lastRearZoom.maxZoomRatio)
        } else {
            probed.zoomRange
        }
        if (lenses.isNotEmpty()) {
            val arr = JSArray()
            lenses.forEach { arr.put(it) }
            target.put("availableLenses", arr)
        }
        if (range.isNotBlank()) {
            target.put("zoomRange", range)
        }
        if (probed.rearCount > 0 || probed.frontCount > 0) {
            target.put(
                "cameraCount",
                JSObject().put("rear", probed.rearCount).put("front", probed.frontCount)
            )
        }
    }
}
