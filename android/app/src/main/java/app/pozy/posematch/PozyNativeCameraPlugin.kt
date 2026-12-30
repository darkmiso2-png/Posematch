package app.pozy.posematch

import android.Manifest
import android.os.*
import androidx.camera.core.ImageProxy
import com.getcapacitor.*
import com.getcapacitor.annotation.*
import org.json.JSONObject
import java.util.concurrent.*
import java.util.concurrent.atomic.*

/**
 * Capacitor-плагин нативной камеры Pozy (`CameraX + MediaPipe GPU/CPU`).
 * Управляет правом `CAMERA`, `connectGen`, буферизацией настроек и 1-slot эмиттером телеметрии `<= 30 Hz`.
 */
@CapacitorPlugin(
    name = "PozyNativeCamera",
    permissions = [Permission(strings = [Manifest.permission.CAMERA], alias = "camera")]
)
class PozyNativeCameraPlugin : Plugin() {
    companion object {
        private const val PERMISSION_ALIAS = "camera"
        private const val TELEMETRY_MIN_INTERVAL_MS = 33L
    }

    private data class PendingStart(
        val call: PluginCall, val connectGen: Long, val facingMode: String, val deviceId: String?,
        val hdQuality: Boolean, val mirrorFrontCamera: Boolean, val bounds: CameraXController.ViewportBounds?
    )

    private val stateLock = Any()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val mlExecutor: ExecutorService = Executors.newSingleThreadExecutor { Thread(it, "pozy-ml").apply { isDaemon = true } }
    private val captureExecutor: ExecutorService = Executors.newSingleThreadExecutor { Thread(it, "pozy-capture").apply { isDaemon = true } }
    private val sessionSeq = AtomicLong(0L); private val activeSessionId = AtomicLong(0L)
    private val activeConnectGen = AtomicLong(0L); private val configRevision = AtomicLong(0L)
    private val cameraActive = AtomicBoolean(false); private val awaitingPermission = AtomicBoolean(false)
    private val destroyed = AtomicBoolean(false); private val latestTelemetry = AtomicReference<JSObject?>(null)
    private val telemetryScheduled = AtomicBoolean(false); private val lastTelemetryEmitMs = AtomicLong(0L)
    private val telemetryFlushRunnable = Runnable { flushTelemetry() }

    @Volatile private var desiredEngineProfile = "basic"
    @Volatile private var desiredActiveModel = "pose"
    @Volatile private var desiredWantAuxFace = false
    @Volatile private var desiredWantSharpness = false
    @Volatile private var desiredMirror = true
    @Volatile private var desiredBounds: CameraXController.ViewportBounds? = null
    @Volatile private var lastFacingMode = "environment"
    @Volatile private var lastFlashMode = "off"
    @Volatile private var lastFlashMethod = "none"
    @Volatile private var lastTorchSupported = false
    private var pendingStart: PendingStart? = null; private var permissionOwnerCall: PluginCall? = null
    private var delegateGuard: MlDelegateGuard? = null
    private var processor: NativeMlFrameProcessor? = null; private var controller: CameraXController? = null

    override fun load() { super.load(); ensureInitialized() }

    private fun ensureInitialized() {
        if (destroyed.get()) return
        val appCtx = context?.applicationContext ?: return
        synchronized(stateLock) {
            if (delegateGuard == null) delegateGuard = MlDelegateGuard(appCtx)
            if (processor == null) processor = NativeMlFrameProcessor(appCtx, delegateGuard!!, ::emitMlStatus)
            if (controller == null && bridge != null) controller = CameraXController(bridge, mlExecutor, ::handleAnalyzeFrame, ::handleCameraTrackError, ::emitZoomStateChanged)
        }
    }

    @PluginMethod
    fun initPoseEngine(call: PluginCall) {
        ensureInitialized()
        val proc = processor
        if (proc == null || mlExecutor.isShutdown) { call.resolve(initError("plugin_unavailable", "Native pose processor unavailable")); return }
        val cfg = currentMlConfig(configRevision.get())
        try {
            mlExecutor.execute {
                try {
                    proc.updateConfig(cfg)
                    val r = proc.initEngine()
                    call.resolve(JSObject().put("status", r.status).put("delegate", r.delegate).put("fallbackReason", r.fallbackReason ?: JSONObject.NULL).put("message", r.message))
                } catch (t: Throwable) { call.resolve(initError("init_exception", t.message ?: "initEngine failed")) }
            }
        } catch (_: RejectedExecutionException) { call.resolve(initError("executor_shutdown", "ML executor shut down")) }
    }

    @PluginMethod
    fun setEngineProfile(call: PluginCall) {
        desiredEngineProfile = if (call.getString("engineProfile")?.trim()?.lowercase() == "advanced") "advanced" else "basic"
        call.resolve(JSObject().put("ok", true).put("configRevision", pushMlConfig()))
    }

    @PluginMethod
    fun setActiveVideoModel(call: PluginCall) {
        desiredActiveModel = normalizeModel(call.getString("activeModel"))
        desiredWantAuxFace = call.getBoolean("wantAuxFace") ?: false
        desiredWantSharpness = call.getBoolean("wantSharpness") ?: false
        call.resolve(JSObject().put("ok", true).put("configRevision", pushMlConfig()))
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (destroyed.get()) { call.resolve(abortedResult()); return }
        ensureInitialized()
        val reqGen = if (hasNonNull(call.data, "connectGen")) call.data.optLong("connectGen", activeConnectGen.get() + 1L) else activeConnectGen.get() + 1L
        val facing = if (call.getString("facingMode") == "user") "user" else "environment"
        val deviceId = call.getString("deviceId")?.trim()?.takeIf { it.isNotEmpty() }
        val hdQuality = call.getBoolean("hdQuality") ?: false
        desiredMirror = call.getBoolean("mirrorFrontCamera") ?: desiredMirror
        parseViewportBounds(call.getObject("viewportBounds"))?.let { desiredBounds = it }
        var mlChanged = false
        if (hasNonNull(call.data, "engineProfile")) { desiredEngineProfile = if (call.getString("engineProfile") == "advanced") "advanced" else "basic"; mlChanged = true }
        if (hasNonNull(call.data, "activeModel")) { desiredActiveModel = normalizeModel(call.getString("activeModel")); mlChanged = true }
        if (mlChanged) pushMlConfig()

        val next = PendingStart(call, reqGen, facing, deviceId, hdQuality, desiredMirror, desiredBounds)
        val (superseded, shouldRequestPerm) = synchronized(stateLock) {
            val prev = pendingStart
            pendingStart = next
            activeConnectGen.set(reqGen)
            val needsPerm = getPermissionState(PERMISSION_ALIAS) != PermissionState.GRANTED
            val launchPerm = needsPerm && !awaitingPermission.get()
            if (launchPerm) {
                awaitingPermission.set(true)
                permissionOwnerCall = call
            }
            Pair(prev, Pair(needsPerm, launchPerm))
        }
        superseded?.call?.resolve(abortedResult())

        val (needsPerm, launchPerm) = shouldRequestPerm
        if (needsPerm) {
            if (launchPerm) {
                try {
                    requestPermissionForAlias(PERMISSION_ALIAS, call, "handleCameraPermissionResult")
                } catch (t: Throwable) {
                    val failed = synchronized(stateLock) {
                        awaitingPermission.set(false)
                        permissionOwnerCall = null
                        pendingStart.also { pendingStart = null }
                    }
                    failed?.call?.resolve(startError("hardware_error", t.message ?: "Permission launch failed"))
                }
            }
            return
        }
        beginCameraStart(next)
    }

    @PermissionCallback
    fun handleCameraPermissionResult(call: PluginCall?) {
        if (call == null) return
        val pending = synchronized(stateLock) {
            if (!awaitingPermission.get() || permissionOwnerCall !== call) return@synchronized null
            awaitingPermission.set(false)
            permissionOwnerCall = null
            pendingStart
        } ?: return
        if (getPermissionState(PERMISSION_ALIAS) != PermissionState.GRANTED) {
            val owned = synchronized(stateLock) { if (pendingStart === pending) { pendingStart = null; true } else false }
            if (owned) pending.call.resolve(startError("permission_denied", "Camera permission denied"))
            return
        }
        beginCameraStart(pending)
    }

    private fun beginCameraStart(pending: PendingStart) {
        val ctrl = controller
        if (ctrl == null || destroyed.get()) {
            val owned = synchronized(stateLock) { if (pendingStart === pending) { pendingStart = null; true } else false }
            if (owned) pending.call.resolve(startError("hardware_error", "Camera controller unavailable"))
            return
        }
        val sessionId = sessionSeq.incrementAndGet()
        if (!mlExecutor.isShutdown) runCatching { mlExecutor.execute { processor?.resetTimestamps() } }
        val cfg = CameraXController.StartConfig(
            sessionId, pending.connectGen, pending.facingMode, pending.deviceId,
            pending.hdQuality, pending.mirrorFrontCamera, pending.bounds
        )
        ctrl.start(
            cfg,
            shouldContinue = {
                synchronized(stateLock) {
                    pendingStart === pending && activeConnectGen.get() == pending.connectGen && !destroyed.get()
                }
            }
        ) { res ->
            val stillCurrent = synchronized(stateLock) {
                if (pendingStart === pending && activeConnectGen.get() == pending.connectGen && !destroyed.get()) {
                    pendingStart = null
                    if (res.ok) {
                        activeSessionId.set(res.sessionId); cameraActive.set(true)
                        lastFacingMode = res.facingMode; lastTorchSupported = res.torchSupported
                    } else {
                        cameraActive.set(false); activeSessionId.set(0L)
                    }
                    true
                } else false
            }
            if (!stillCurrent) return@start
            if (res.ok) {
                val payload = JSObject().put("ok", true).put("sessionId", res.sessionId).put("connectGen", res.connectGen)
                    .put("bindEpoch", res.bindEpoch)
                    .put("deviceId", res.deviceId).put("facingMode", res.facingMode).put("deviceLabel", res.deviceLabel)
                    .put("frameDims", JSObject().put("width", res.frameWidth).put("height", res.frameHeight))
                    .put("torchSupported", res.torchSupported)
                res.zoomState?.let { payload.put("zoomState", CameraLensZoomHelper.toZoomJsObject(it)) }
                pending.call.resolve(payload)
            } else {
                pending.call.resolve(if (res.errorCode == "aborted") abortedResult() else startError(res.errorCode ?: "hardware_error", res.errorMessage ?: "Camera start failed"))
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        if (hasNonNull(call.data, "connectGen") && call.data.optLong("connectGen", -1L) < activeConnectGen.get()) { call.resolve(JSObject().put("ok", true)); return }
        deactivateAndAbortPending(); controller?.stop(); call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setPreviewMirror(call: PluginCall) { desiredMirror = call.getBoolean("mirrored") ?: true; controller?.setPreviewMirror(desiredMirror); call.resolve(JSObject().put("ok", true)) }

    @PluginMethod
    fun setViewportBounds(call: PluginCall) {
        val bounds = parseViewportBounds(call.data) ?: run { call.resolve(JSObject().put("ok", false)); return }
        desiredBounds = bounds; controller?.setViewportBounds(bounds); call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setZoomRatio(call: PluginCall) {
        val reqGen = call.data.optLong("connectGen", -1L)
        val ctrl = controller
        if (destroyed.get() || !cameraActive.get() || activeSessionId.get() <= 0L || ctrl == null) {
            call.resolve(JSObject().put("ok", false).put("error", "camera_not_active"))
            return
        }
        if (reqGen > 0L && reqGen != activeConnectGen.get()) {
            call.resolve(JSObject().put("ok", false).put("aborted", true))
            return
        }
        val rawZoom = call.getDouble("zoomRatio")?.toFloat()
        if (rawZoom == null || !rawZoom.isFinite() || rawZoom <= 0f) {
            call.resolve(JSObject().put("ok", false).put("error", "invalid_zoom_ratio"))
            return
        }
        val expectedEpoch = if (hasNonNull(call.data, "bindEpoch")) {
            call.data.optLong("bindEpoch", -1L).takeIf { it > 0L }
        } else {
            null
        }
        clearTelemetryQueue()
        ctrl.setZoomRatio(rawZoom, expectedEpoch) { ok, snap, aborted, err ->
            if (ok) clearTelemetryQueue()
            val out = JSObject().put("ok", ok)
            if (aborted) out.put("aborted", true)
            if (!err.isNullOrBlank()) out.put("error", err)
            if (snap != null) {
                out.put("zoomRatio", snap.zoomRatio.toDouble())
                    .put("minZoomRatio", snap.minZoomRatio.toDouble())
                    .put("maxZoomRatio", snap.maxZoomRatio.toDouble())
                    .put("bindEpoch", snap.bindEpoch)
                    .put("zoomSeq", snap.zoomSeq)
                    .put("zoomEpoch", snap.zoomEpoch)
            }
            call.resolve(out)
        }
    }

    @PluginMethod
    fun listDevices(call: PluginCall) {
        ensureInitialized()
        val arr = JSArray()
        controller?.listDevices().orEmpty().forEach { d ->
            arr.put(JSObject().put("deviceId", d.deviceId).put("label", d.label).put("facingMode", d.facingMode).put("kind", d.kind).put("groupId", d.groupId))
        }
        call.resolve(JSObject().put("devices", arr))
    }

    @PluginMethod
    fun syncFlash(call: PluginCall) {
        ensureInitialized()
        val mode = call.getString("flashMode")?.trim()?.lowercase()?.takeIf { it == "off" || it == "auto" || it == "on" } ?: "off"
        val facing = call.getString("facingMode")?.trim()?.lowercase()?.takeIf { it == "user" || it == "environment" } ?: lastFacingMode
        lastFlashMode = mode; controller?.syncFlashMode(mode, facing)
        val torch = if (facing == "environment") (controller?.isTorchSupported() ?: lastTorchSupported) else false
        call.resolve(JSObject().put("torchSupported", torch).put("facingMode", facing).put("lastFlashMode", lastFlashMode).put("lastFlashMethod", lastFlashMethod))
    }

    @PluginMethod
    fun turnOffTorch(call: PluginCall) = call.resolve(JSObject().put("ok", controller?.turnOffTorch() ?: true))

    @PluginMethod
    fun captureShot(call: PluginCall) {
        val reqGen = call.data.optLong("connectGen", -1L); val sid = activeSessionId.get()
        val imageCapture = controller?.getImageCapture(); val appCtx = context?.applicationContext
        if (!cameraActive.get() || sid <= 0L || imageCapture == null || appCtx == null) { call.resolve(JSObject().put("ok", false).put("error", "camera_not_active")); return }
        if (reqGen > 0L && reqGen != activeConnectGen.get()) { call.resolve(JSObject().put("ok", false).put("error", "stale_connect_gen")); return }
        if (captureExecutor.isShutdown) { call.resolve(JSObject().put("ok", false).put("error", "plugin_destroyed")); return }
        val skipFlash = call.getBoolean("skipFlash") ?: false
        val facing = call.getString("facingMode")?.takeIf { it == "user" || it == "environment" } ?: (controller?.getActiveFacingMode() ?: lastFacingMode)
        NativeCaptureHelper.captureToCache(
            imageCapture, captureExecutor, appCtx.cacheDir, sid, facing,
            call.getBoolean("mirrorCamera") ?: desiredMirror, call.getString("aspectRatio") ?: "full",
            call.getString("flashMode") ?: lastFlashMode, skipFlash, controller?.isTorchSupported() ?: false
        ) { res ->
            if (!res.ok) { call.resolve(JSObject().put("ok", false).put("error", res.error ?: "capture_failed")); return@captureToCache }
            if (!skipFlash) lastFlashMethod = res.flashMethod
            val crop = res.frameCropRect?.let { JSObject().put("sx", it.sx).put("sy", it.sy).put("sw", it.sw).put("sh", it.sh).put("srcWidth", it.srcWidth).put("srcHeight", it.srcHeight) }
            call.resolve(
                JSObject().put("ok", true).put("nativeFilePath", res.nativeFilePath).put("fileUri", res.fileUri)
                    .put("width", res.width).put("height", res.height).put("frameCropRect", crop ?: JSONObject.NULL).put("flashMethod", res.flashMethod)
            )
        }
    }

    @PluginMethod
    fun getDiagnostics(call: PluginCall) {
        ensureInitialized()
        val perm = getPermissionState(PERMISSION_ALIAS)?.toString() ?: "prompt"
        val (delegate, fallbackReason) = processor?.getDiagnostics() ?: delegateGuard?.getCurrentStatus() ?: Pair("cpu", null)
        val out = JSObject()
            .put("permission", perm)
            .put("cameraStack", "camerax")
            .put("mlDelegate", delegate)
            .put("gpuFallbackReason", fallbackReason ?: JSONObject.NULL)
            .put("torchSupported", controller?.isTorchSupported() ?: lastTorchSupported)
        CameraLensZoomHelper.appendDeviceDiagnostics(out, context, controller?.getLastRearZoomSnapshot(), delegateGuard)
        call.resolve(out)
    }

    override fun handleOnPause() {
        if (!awaitingPermission.get()) { deactivateAndAbortPending(); controller?.pause() }
        super.handleOnPause()
    }

    override fun handleOnDestroy() {
        destroyed.set(true); deactivateAndAbortPending(); controller?.release()
        val proc = processor
        proc?.markShutDown()
        if (proc != null && !mlExecutor.isShutdown) {
            runCatching { mlExecutor.execute { runCatching { proc.shutdown() } } }
        }
        mlExecutor.shutdown(); captureExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    private fun deactivateAndAbortPending() {
        val aborted = synchronized(stateLock) {
            cameraActive.set(false); activeSessionId.set(0L); awaitingPermission.set(false); permissionOwnerCall = null
            pendingStart.also { pendingStart = null }
        }
        clearTelemetryQueue(); aborted?.call?.resolve(abortedResult())
    }

    private fun handleAnalyzeFrame(imageProxy: ImageProxy) {
        val sid = activeSessionId.get(); val proc = processor; val ctrl = controller
        if (destroyed.get() || !cameraActive.get() || sid <= 0L || proc == null) { imageProxy.close(); return }
        val epochBefore = ctrl?.getTelemetryEpoch() ?: 0L
        val payload = try { proc.processFrame(imageProxy, sid, activeConnectGen.get()) } catch (_: Throwable) { runCatching { imageProxy.close() }; null }
        val epochAfter = ctrl?.getTelemetryEpoch() ?: 0L
        if (payload != null && cameraActive.get() && activeSessionId.get() == sid && epochBefore == epochAfter) {
            payload.put("zoomEpoch", epochAfter)
            enqueueTelemetry(payload)
        }
    }

    private fun handleCameraTrackError(sessionId: Long, connectGen: Long, reason: String) {
        if (destroyed.get() || !cameraActive.get() || activeSessionId.get() != sessionId) return
        cameraActive.set(false); activeSessionId.set(0L); clearTelemetryQueue(); controller?.stop()
        notifyListeners("cameraTrackEnded", JSObject().put("sessionId", sessionId).put("connectGen", connectGen).put("reason", reason))
    }

    private fun emitMlStatus(status: String, fallbackReason: String?, message: String) {
        if (!destroyed.get()) notifyListeners("mlStatusChanged", JSObject().put("status", status).put("fallbackReason", fallbackReason ?: JSONObject.NULL).put("message", message))
    }

    private fun emitZoomStateChanged(snap: CameraLensZoomHelper.ZoomSnapshot) {
        if (destroyed.get() || !cameraActive.get()) return
        val payload = CameraLensZoomHelper.toZoomJsObject(snap)
            .put("sessionId", activeSessionId.get())
            .put("connectGen", activeConnectGen.get())
        notifyListeners("zoomStateChanged", payload)
    }

    private fun enqueueTelemetry(payload: JSObject) {
        latestTelemetry.set(payload)
        if (telemetryScheduled.compareAndSet(false, true)) {
            val delay = (TELEMETRY_MIN_INTERVAL_MS - (SystemClock.elapsedRealtime() - lastTelemetryEmitMs.get())).coerceAtLeast(0L)
            if (delay == 0L) mainHandler.post(telemetryFlushRunnable) else mainHandler.postDelayed(telemetryFlushRunnable, delay)
        }
    }

    private fun flushTelemetry() {
        telemetryScheduled.set(false)
        if (destroyed.get() || !cameraActive.get()) { latestTelemetry.set(null); return }
        val payload = latestTelemetry.getAndSet(null) ?: return
        lastTelemetryEmitMs.set(SystemClock.elapsedRealtime())
        notifyListeners("telemetryFrame", payload)
        if (latestTelemetry.get() != null && telemetryScheduled.compareAndSet(false, true)) mainHandler.postDelayed(telemetryFlushRunnable, TELEMETRY_MIN_INTERVAL_MS)
    }

    private fun clearTelemetryQueue() { latestTelemetry.set(null); mainHandler.removeCallbacks(telemetryFlushRunnable); telemetryScheduled.set(false) }

    private fun pushMlConfig(): Long {
        val rev = configRevision.incrementAndGet(); val cfg = currentMlConfig(rev); val proc = processor
        if (proc != null && !mlExecutor.isShutdown) runCatching { mlExecutor.execute { proc.updateConfig(cfg) } }
        return rev
    }

    private fun currentMlConfig(rev: Long) = NativeMlFrameProcessor.MlConfig(desiredEngineProfile, desiredActiveModel, desiredWantAuxFace, desiredWantSharpness, rev)
    private fun normalizeModel(raw: String?) = when (raw?.trim()?.lowercase()) { "face" -> "face"; "none" -> "none"; else -> "pose" }
    private fun hasNonNull(obj: JSObject, key: String) = obj.has(key) && !obj.isNull(key)
    private fun abortedResult() = JSObject().put("ok", false).put("aborted", true)
    private fun initError(reason: String, msg: String) = JSObject().put("status", "error").put("delegate", "error").put("fallbackReason", reason).put("message", msg)
    private fun startError(code: String, msg: String) = JSObject().put("ok", false).put("errorCode", code).put("errorMessage", msg)

    private fun parseViewportBounds(obj: JSObject?): CameraXController.ViewportBounds? {
        if (obj == null) return null
        val x = obj.optDouble("x", Double.NaN); val y = obj.optDouble("y", Double.NaN)
        val w = obj.optDouble("width", Double.NaN); val h = obj.optDouble("height", Double.NaN); val dpr = obj.optDouble("dpr", 1.0)
        if (!x.isFinite() || !y.isFinite() || !w.isFinite() || !h.isFinite() || w <= 0.0 || h <= 0.0) return null
        return CameraXController.ViewportBounds(x, y, w, h, if (dpr.isFinite() && dpr > 0.0) dpr else 1.0)
    }
}
