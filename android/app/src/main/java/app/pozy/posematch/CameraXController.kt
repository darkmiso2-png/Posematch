package app.pozy.posematch

import android.content.Context
import android.graphics.Color
import android.hardware.camera2.*
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.util.Size
import android.view.*
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.*
import androidx.camera.core.*
import androidx.camera.core.resolutionselector.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Observer
import com.getcapacitor.Bridge
import java.util.concurrent.*
import kotlin.math.*

/**
 * Контроллер CameraX под CapacitorWebView: PreviewView(COMPATIBLE), прозрачность WebView,
 * edge-to-edge viewportBounds, UseCaseGroup с ViewPort, RGBA ImageAnalysis и ImageCapture <= 24 Мп.
 */
class CameraXController(
    private val bridge: Bridge,
    private val mlExecutor: ExecutorService,
    private val onAnalyzeFrame: (ImageProxy) -> Unit,
    private val onCameraError: (sessionId: Long, connectGen: Long, reason: String) -> Unit,
    private val onZoomStateChanged: ((CameraLensZoomHelper.ZoomSnapshot) -> Unit)? = null
) {
    companion object {
        private const val OPAQUE_WEBVIEW_BG = 0xFF0E1014.toInt()
        private const val MAX_CAPTURE_PIXELS = 24_000_000L
        private const val VIEWPORT_SIZE_REBIND_PX = 4
        private const val LABEL_FRONT = "Передняя камера"
        private const val LABEL_REAR = "Задняя камера"

        internal fun shouldRebindViewport(
            boundW: Int,
            boundH: Int,
            boundRot: Int,
            nextW: Int,
            nextH: Int,
            nextRot: Int
        ): Boolean {
            if (boundW <= 0 || boundH <= 0 || nextW <= 0 || nextH <= 0) return false
            return nextRot != boundRot ||
                abs(nextW - boundW) >= VIEWPORT_SIZE_REBIND_PX ||
                abs(nextH - boundH) >= VIEWPORT_SIZE_REBIND_PX
        }

        /**
         * Ранжирует доступные размеры `ImageAnalysis` (в сенсорных координатах), не отбрасывая
         * запасные варианты для Camera2 LIMITED/LEGACY: приоритет компактной короткой стороне
         * `360..480` (standard) или `480..720` (HD) с соотношением сторон, близким к 4:3.
         */
        internal fun <T> rankAnalysisItems(
            items: List<T>,
            hdQuality: Boolean,
            widthOf: (T) -> Int,
            heightOf: (T) -> Int
        ): List<T> {
            if (items.size <= 1) return items
            val minShort = if (hdQuality) 480 else 360
            val maxShort = if (hdQuality) 720 else 480
            val idealShort = if (hdQuality) 480 else 360
            return items.sortedWith(
                compareBy<T>(
                    { s ->
                        val shortSide = minOf(widthOf(s), heightOf(s))
                        when {
                            shortSide in minShort..maxShort -> 0
                            shortSide > maxShort -> 1
                            else -> 2
                        }
                    },
                    { s ->
                        val w = widthOf(s)
                        val h = heightOf(s)
                        val shortSide = minOf(w, h)
                        val longSide = maxOf(w, h).toDouble()
                        val aspectDiff = abs(longSide / shortSide.coerceAtLeast(1).toDouble() - (4.0 / 3.0))
                        when {
                            shortSide in minShort..maxShort -> aspectDiff
                            shortSide > maxShort -> if (aspectDiff <= 0.12) 0.0 else 1.0
                            else -> 0.0
                        }
                    },
                    { s ->
                        val w = widthOf(s)
                        val h = heightOf(s)
                        val shortSide = minOf(w, h)
                        val area = w.toLong() * h.toLong()
                        when {
                            shortSide in minShort..maxShort -> abs(shortSide - idealShort).toLong()
                            shortSide > maxShort -> area
                            else -> -area
                        }
                    }
                )
            )
        }
    }

    data class ViewportBounds(val x: Double, val y: Double, val width: Double, val height: Double, val dpr: Double)
    data class CameraDeviceDescriptor(val deviceId: String, val label: String, val facingMode: String, val kind: String = "videoinput", val groupId: String)
    data class StartConfig(
        val sessionId: Long, val connectGen: Long, val facingMode: String, val deviceId: String?,
        val hdQuality: Boolean, val mirrorFrontCamera: Boolean, val bounds: ViewportBounds?
    )
    data class StartResult(
        val ok: Boolean, val sessionId: Long = 0L, val connectGen: Long = 0L, val bindEpoch: Long = 0L,
        val deviceId: String = "", val facingMode: String = "environment", val deviceLabel: String = LABEL_REAR,
        val frameWidth: Int = 0, val frameHeight: Int = 0, val torchSupported: Boolean = false,
        val zoomState: CameraLensZoomHelper.ZoomSnapshot? = null,
        val errorCode: String? = null, val errorMessage: String? = null
    )

    private var cameraProvider: ProcessCameraProvider? = null
    private var container: FrameLayout? = null
    private var previewView: PreviewView? = null
    private var boundCamera: Camera? = null
    private var stateObserver: Observer<CameraState>? = null
    private var observedCameraInfo: CameraInfo? = null
    private var zoomObserver: Observer<ZoomState>? = null
    private var observedZoomCameraInfo: CameraInfo? = null
    private var activeConfig: StartConfig? = null
    private var currentBounds: ViewportBounds? = null
    private var boundVpW = 0; private var boundVpH = 0
    private var boundDisplayRotation = Surface.ROTATION_0; private var bindSeq = 0L
    private var bindEpoch = 0L; private var zoomReqSeq = 0L
    @Volatile private var telemetryEpoch = 0L
    private var isBound = false; private var hasSeenCameraOpen = false
    private var boundPreview: Preview? = null; private var boundAnalysis: ImageAnalysis? = null
    private var displayManager: DisplayManager? = null
    private var displayListener: DisplayManager.DisplayListener? = null
    @Volatile private var boundImageCapture: ImageCapture? = null
    @Volatile private var activeFacingMode = "environment"
    @Volatile private var mirrorFrontCamera = true
    @Volatile private var torchSupported = false
    @Volatile private var lastRearZoomSnapshot: CameraLensZoomHelper.ZoomSnapshot? = null

    fun start(config: StartConfig, shouldContinue: () -> Boolean = { true }, onComplete: (StartResult) -> Unit) = runOnUi {
        if (!shouldContinue()) { restoreOpaqueWebView(); onComplete(StartResult(ok = false, errorCode = "aborted")); return@runOnUi }
        val mySeq = ++bindSeq
        mirrorFrontCamera = config.mirrorFrontCamera
        activeFacingMode = config.facingMode
        if (config.bounds != null) currentBounds = config.bounds
        fun fail(code: String, msg: String?) { restoreOpaqueWebView(); onComplete(StartResult(ok = false, errorCode = code, errorMessage = msg)) }
        val act = bridge.activity
        val pv = if (act != null && !act.isFinishing && !act.isDestroyed) ensurePreviewHierarchy() else null
        if (act == null || pv == null) { fail("hardware_error", "Preview unavailable"); return@runOnUi }
        applyContainerBounds(); applyPreviewMirror(pv)
        val future = try { ProcessCameraProvider.getInstance(act) } catch (t: Throwable) { fail(mapExceptionToCode(t), t.message); return@runOnUi }
        future.addListener({
            if (mySeq != bindSeq || !shouldContinue() || act.isFinishing || act.isDestroyed) { restoreOpaqueWebView(); onComplete(StartResult(ok = false, errorCode = "aborted")); return@addListener }
            val provider = try { future.get() } catch (t: Throwable) { fail(mapExceptionToCode(t), t.message); return@addListener }
            cameraProvider = provider
            val res = bindUseCasesOnUi(provider, config, pv)
            if (res.ok) { activeConfig = config.copy(facingMode = res.facingMode, deviceId = res.deviceId); enableTransparentWebView() }
            else restoreOpaqueWebView()
            onComplete(res)
        }, ContextCompat.getMainExecutor(act))
    }

    fun stop() = runOnUi { bindSeq++; unbindCameraInternal(); activeConfig = null; restoreOpaqueWebView() }
    fun pause() = runOnUi { bindSeq++; unbindCameraInternal(); restoreOpaqueWebView() }
    fun release() = runOnUi {
        bindSeq++; unbindCameraInternal(); activeConfig = null; restoreOpaqueWebView()
        val c = container; container = null; previewView = null; (c?.parent as? ViewGroup)?.removeView(c)
    }

    fun setPreviewMirror(mirrored: Boolean) {
        mirrorFrontCamera = mirrored
        runOnUi { activeConfig = activeConfig?.copy(mirrorFrontCamera = mirrored); previewView?.let(::applyPreviewMirror) }
    }

    fun setViewportBounds(bounds: ViewportBounds) = runOnUi {
        currentBounds = bounds; applyContainerBounds()
        val cfg = activeConfig; val provider = cameraProvider; val pv = previewView
        if (isBound && cfg != null && provider != null && pv != null) {
            val (vpW, vpH) = resolveViewportPixels(pv)
            val rot = resolveDisplayRotation(pv)
            if (shouldRebindViewport(boundVpW, boundVpH, boundDisplayRotation, vpW, vpH, rot)) {
                val updated = cfg.copy(bounds = bounds); activeConfig = updated
                if (!bindUseCasesOnUi(provider, updated, pv).ok) {
                    restoreOpaqueWebView()
                    onCameraError(updated.sessionId, updated.connectGen, "rebind_failed")
                }
            }
        }
    }

    fun listDevices(): List<CameraDeviceDescriptor> {
        val out = ArrayList<CameraDeviceDescriptor>()
        var front = 0; var rear = 0
        fun add(id: String, back: Boolean) {
            if (back) { rear++; out.add(CameraDeviceDescriptor(id, if (rear == 1) LABEL_REAR else "$LABEL_REAR $rear", "environment", "videoinput", "rear")) }
            else { front++; out.add(CameraDeviceDescriptor(id, if (front == 1) LABEL_FRONT else "$LABEL_FRONT $front", "user", "videoinput", "front")) }
        }
        val mgr = bridge.context?.applicationContext?.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
        for (id in runCatching { mgr?.cameraIdList }.getOrNull().orEmpty()) {
            runCatching {
                val c = mgr!!.getCameraCharacteristics(id)
                val caps = c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)
                if (caps != null && !caps.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_BACKWARD_COMPATIBLE)) return@runCatching
                when (c.get(CameraCharacteristics.LENS_FACING)) {
                    CameraCharacteristics.LENS_FACING_BACK -> add(id, true)
                    CameraCharacteristics.LENS_FACING_FRONT -> add(id, false)
                }
            }
        }
        if (out.isEmpty()) {
            for (info in cameraProvider?.availableCameraInfos.orEmpty()) {
                when (info.lensFacing) {
                    CameraSelector.LENS_FACING_BACK -> add(extractCameraId(info) ?: "cam-rear", true)
                    CameraSelector.LENS_FACING_FRONT -> add(extractCameraId(info) ?: "cam-front", false)
                }
            }
        }
        return out
    }

    fun getImageCapture(): ImageCapture? = boundImageCapture
    fun getActiveFacingMode(): String = activeFacingMode
    fun getLastRearZoomSnapshot(): CameraLensZoomHelper.ZoomSnapshot? = lastRearZoomSnapshot
    fun getTelemetryEpoch(): Long = telemetryEpoch
    fun isTorchSupported(): Boolean = if (isBound) torchSupported else hasAnyRearFlashUnit()
    fun turnOffTorch(): Boolean = boundCamera?.let { runCatching { it.cameraControl.enableTorch(false); true }.getOrDefault(false) } ?: true

    fun setZoomRatio(
        targetRatio: Float,
        expectedEpoch: Long?,
        onComplete: (ok: Boolean, snap: CameraLensZoomHelper.ZoomSnapshot?, aborted: Boolean, error: String?) -> Unit
    ) = runOnUi {
        val cam = boundCamera
        val act = bridge.activity
        if (!isBound || cam == null || act == null || act.isFinishing || act.isDestroyed) {
            onComplete(false, null, false, "camera_not_active")
            return@runOnUi
        }
        val myEpoch = bindEpoch
        if (expectedEpoch != null && expectedEpoch > 0L && expectedEpoch != myEpoch) {
            onComplete(false, null, true, null)
            return@runOnUi
        }
        val mySeq = ++zoomReqSeq
        telemetryEpoch += 1L
        val cur = cam.cameraInfo.zoomState.value
        val minZ = cur?.minZoomRatio ?: 1f
        val maxZ = cur?.maxZoomRatio ?: 1f
        val clamped = CameraLensZoomHelper.clampZoomRatio(targetRatio, minZ, maxZ)
        val future = try {
            cam.cameraControl.setZoomRatio(clamped)
        } catch (t: Throwable) {
            onComplete(false, null, false, t.javaClass.simpleName)
            return@runOnUi
        }
        future.addListener({
            val err = try {
                future.get()
                null
            } catch (e: ExecutionException) {
                val c = e.cause
                if (c is CameraControl.OperationCanceledException || c is CancellationException) {
                    onComplete(false, null, true, null)
                    return@addListener
                }
                c?.javaClass?.simpleName ?: "zoom_failed"
            } catch (_: CancellationException) {
                onComplete(false, null, true, null)
                return@addListener
            } catch (t: Throwable) {
                t.javaClass.simpleName
            }
            if (err != null) {
                onComplete(false, null, false, err)
                return@addListener
            }
            if (!isBound || !CameraLensZoomHelper.isZoomResponseValid(myEpoch, bindEpoch, mySeq, zoomReqSeq)) {
                onComplete(false, null, true, null)
                return@addListener
            }
            telemetryEpoch += 1L
            val committedTelEpoch = telemetryEpoch
            val actual = cam.cameraInfo.zoomState.value
            val snap = CameraLensZoomHelper.ZoomSnapshot(
                zoomRatio = actual?.zoomRatio ?: clamped,
                minZoomRatio = actual?.minZoomRatio ?: minZ,
                maxZoomRatio = actual?.maxZoomRatio ?: maxZ,
                facingMode = activeFacingMode,
                bindEpoch = myEpoch,
                zoomSeq = mySeq,
                zoomEpoch = committedTelEpoch
            )
            if (activeFacingMode == "environment") lastRearZoomSnapshot = snap
            onComplete(true, snap, false, null)
        }, ContextCompat.getMainExecutor(act))
    }

    fun syncFlashMode(flashMode: String, facingMode: String) {
        val capture = boundImageCapture ?: return
        val isRear = facingMode != "user" && activeFacingMode != "user"
        capture.flashMode = if (!isRear || !torchSupported) ImageCapture.FLASH_MODE_OFF
        else when (flashMode) { "on" -> ImageCapture.FLASH_MODE_ON; "auto" -> ImageCapture.FLASH_MODE_AUTO; else -> ImageCapture.FLASH_MODE_OFF }
    }

    private fun bindUseCasesOnUi(provider: ProcessCameraProvider, config: StartConfig, pv: PreviewView): StartResult {
        val act = bridge.activity ?: return StartResult(ok = false, errorCode = "hardware_error", errorMessage = "No activity")
        unbindCameraInternal()
        val selector = resolveCameraSelector(provider, config.facingMode, config.deviceId)
            ?: return StartResult(ok = false, errorCode = "camera_not_found", errorMessage = "No matching camera")
        val rot = resolveDisplayRotation(pv)
        val (vpW, vpH) = resolveViewportPixels(pv)
        val viewPort = ViewPort.Builder(Rational(vpW, vpH), rot).setScaleType(ViewPort.FILL_CENTER).build()
        val preview = Preview.Builder().setTargetRotation(rot).build().apply { setSurfaceProvider(pv.surfaceProvider) }
        val analysisSelector = ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionFilter { sizes, _ ->
                rankAnalysisItems(sizes, config.hdQuality, { it.width }, { it.height })
            }
            .build()
        val analysis = ImageAnalysis.Builder().setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).setResolutionSelector(analysisSelector)
            .setTargetRotation(rot).build().apply { setAnalyzer(mlExecutor) { onAnalyzeFrame(it) } }
        val captureFilter = ResolutionFilter { sizes, _ ->
            if (sizes.isEmpty()) sizes else sizes.filter { it.width.toLong() * it.height.toLong() <= MAX_CAPTURE_PIXELS }
                .ifEmpty { listOf(sizes.minBy { it.width.toLong() * it.height.toLong() }) }
        }
        val capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .setResolutionSelector(ResolutionSelector.Builder().setResolutionFilter(captureFilter).build())
            .setTargetRotation(rot).build()
        val group = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis).addUseCase(capture).setViewPort(viewPort).build()
        return try {
            val camera = provider.bindToLifecycle(act, selector, group)
            boundCamera = camera; boundPreview = preview; boundAnalysis = analysis; boundImageCapture = capture
            boundVpW = vpW; boundVpH = vpH; boundDisplayRotation = rot
            val myEpoch = ++bindEpoch
            telemetryEpoch += 1L
            isBound = true; hasSeenCameraOpen = false
            registerDisplayListener()
            val actualFacing = if (camera.cameraInfo.lensFacing == CameraSelector.LENS_FACING_FRONT) "user" else "environment"
            activeFacingMode = actualFacing
            torchSupported = actualFacing == "environment" && camera.cameraInfo.hasFlashUnit()
            applyPreviewMirror(pv); attachCameraStateObserver(camera.cameraInfo, config.sessionId, config.connectGen)
            val initialZoom = attachZoomStateObserver(camera, actualFacing, myEpoch)
            val (fw, fh) = computeUprightFrameDims(analysis, vpW, vpH)
            val camId = extractCameraId(camera.cameraInfo) ?: if (actualFacing == "user") "cam-front" else "cam-rear"
            StartResult(
                ok = true, sessionId = config.sessionId, connectGen = config.connectGen, bindEpoch = myEpoch,
                deviceId = camId, facingMode = actualFacing, deviceLabel = if (actualFacing == "user") LABEL_FRONT else LABEL_REAR,
                frameWidth = fw, frameHeight = fh, torchSupported = torchSupported, zoomState = initialZoom
            )
        } catch (t: Throwable) {
            unbindCameraInternal()
            StartResult(ok = false, errorCode = mapExceptionToCode(t), errorMessage = t.message ?: "Camera bind failed")
        }
    }

    private fun attachCameraStateObserver(info: CameraInfo, sessionId: Long, connectGen: Long) {
        val act = bridge.activity ?: return
        val observer = Observer<CameraState> { state ->
            if (!isBound) return@Observer
            if (state.type == CameraState.Type.OPEN) { hasSeenCameraOpen = true; return@Observer }
            val err = state.error
            if (err != null) {
                val reason = when (err.code) {
                    CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> "camera_busy"
                    CameraState.ERROR_CAMERA_DISABLED -> "camera_disabled"
                    CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> "dnd_enabled"
                    else -> "camera_error_${err.code}"
                }
                onCameraError(sessionId, connectGen, reason)
            } else if (hasSeenCameraOpen && state.type == CameraState.Type.CLOSED) onCameraError(sessionId, connectGen, "camera_closed")
        }
        observedCameraInfo = info; stateObserver = observer; info.cameraState.observe(act, observer)
    }

    private fun attachZoomStateObserver(
        camera: Camera,
        facingMode: String,
        myEpoch: Long
    ): CameraLensZoomHelper.ZoomSnapshot {
        val act = bridge.activity
        val info = camera.cameraInfo
        val cur = info.zoomState.value
        val minZ = cur?.minZoomRatio ?: 1f
        val maxZ = cur?.maxZoomRatio ?: 1f
        val resetRatio = CameraLensZoomHelper.clampZoomRatio(1.0f, minZ, maxZ)
        if (cur != null && abs(cur.zoomRatio - resetRatio) > 0.01f) {
            runCatching { camera.cameraControl.setZoomRatio(resetRatio) }
        }
        val initial = CameraLensZoomHelper.ZoomSnapshot(
            zoomRatio = resetRatio,
            minZoomRatio = minZ,
            maxZoomRatio = maxZ,
            facingMode = facingMode,
            bindEpoch = myEpoch,
            zoomSeq = zoomReqSeq,
            zoomEpoch = telemetryEpoch
        )
        if (facingMode == "environment") lastRearZoomSnapshot = initial
        if (act != null) {
            val observer = Observer<ZoomState> { zs ->
                if (!isBound || !CameraLensZoomHelper.shouldAcceptZoomEvent(myEpoch, bindEpoch)) {
                    return@Observer
                }
                val snap = CameraLensZoomHelper.ZoomSnapshot(
                    zoomRatio = zs.zoomRatio,
                    minZoomRatio = zs.minZoomRatio,
                    maxZoomRatio = zs.maxZoomRatio,
                    facingMode = facingMode,
                    bindEpoch = myEpoch,
                    zoomSeq = zoomReqSeq,
                    zoomEpoch = telemetryEpoch
                )
                if (facingMode == "environment") lastRearZoomSnapshot = snap
                onZoomStateChanged?.invoke(snap)
            }
            observedZoomCameraInfo = info
            zoomObserver = observer
            info.zoomState.observe(act, observer)
        }
        return initial
    }

    private fun unbindCameraInternal() {
        isBound = false; hasSeenCameraOpen = false
        bindEpoch++; zoomReqSeq++; telemetryEpoch += 1L
        unregisterDisplayListener()
        val obs = stateObserver; val info = observedCameraInfo; stateObserver = null; observedCameraInfo = null
        if (obs != null && info != null) runCatching { info.cameraState.removeObserver(obs) }
        val zObs = zoomObserver; val zInfo = observedZoomCameraInfo; zoomObserver = null; observedZoomCameraInfo = null
        if (zObs != null && zInfo != null) runCatching { zInfo.zoomState.removeObserver(zObs) }
        boundCamera = null; boundPreview = null; boundAnalysis = null; boundImageCapture = null
        boundVpW = 0; boundVpH = 0
        runCatching { cameraProvider?.unbindAll() }
    }

    private fun resolveDisplayRotation(pv: PreviewView): Int =
        pv.display?.rotation ?: bridge.webView?.display?.rotation ?: Surface.ROTATION_0

    private fun registerDisplayListener() {
        if (displayListener != null) return
        val dm = bridge.context?.applicationContext?.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager ?: return
        val listener = object : DisplayManager.DisplayListener {
            override fun onDisplayAdded(displayId: Int) = Unit
            override fun onDisplayRemoved(displayId: Int) = Unit
            override fun onDisplayChanged(displayId: Int) = runOnUi {
                val pv = previewView ?: return@runOnUi
                val cfg = activeConfig ?: return@runOnUi
                val provider = cameraProvider ?: return@runOnUi
                if (!isBound) return@runOnUi
                val rot = resolveDisplayRotation(pv)
                boundPreview?.targetRotation = rot
                boundAnalysis?.targetRotation = rot
                boundImageCapture?.targetRotation = rot
                val (vpW, vpH) = resolveViewportPixels(pv)
                if (shouldRebindViewport(boundVpW, boundVpH, boundDisplayRotation, vpW, vpH, rot)) {
                    if (!bindUseCasesOnUi(provider, cfg, pv).ok) {
                        restoreOpaqueWebView()
                        onCameraError(cfg.sessionId, cfg.connectGen, "rebind_failed")
                    }
                }
            }
        }
        runCatching {
            dm.registerDisplayListener(listener, Handler(Looper.getMainLooper()))
            displayManager = dm; displayListener = listener
        }
    }

    private fun unregisterDisplayListener() {
        val dm = displayManager; val listener = displayListener
        displayManager = null; displayListener = null
        if (dm != null && listener != null) runCatching { dm.unregisterDisplayListener(listener) }
    }

    private fun ensurePreviewHierarchy(): PreviewView? {
        previewView?.let { return it }
        val wv = bridge.webView ?: return null
        val parent = wv.parent as? ViewGroup ?: return null
        val frame = FrameLayout(wv.context).apply { visibility = View.GONE; setBackgroundColor(Color.BLACK) }
        val pv = PreviewView(wv.context).apply {
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            scaleType = PreviewView.ScaleType.FILL_CENTER
            addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
                if (v.width > 0 && v.height > 0) { v.pivotX = v.width / 2f; v.pivotY = v.height / 2f; applyPreviewMirror(v) }
            }
        }
        val mp = ViewGroup.LayoutParams.MATCH_PARENT
        frame.addView(pv, FrameLayout.LayoutParams(mp, mp))
        parent.addView(frame, 0, ViewGroup.MarginLayoutParams(mp, mp))
        container = frame; previewView = pv; return pv
    }

    private fun applyContainerBounds() {
        val frame = container ?: return; val wv = bridge.webView ?: return
        val mp = ViewGroup.LayoutParams.MATCH_PARENT
        val lp = (frame.layoutParams as? ViewGroup.MarginLayoutParams) ?: ViewGroup.MarginLayoutParams(mp, mp)
        val b = currentBounds
        if (b != null && b.width > 0.0 && b.height > 0.0) {
            val dpr = if (b.dpr.isFinite() && b.dpr > 0.0) b.dpr else 1.0
            lp.leftMargin = wv.left + (b.x * dpr).roundToInt(); lp.topMargin = wv.top + (b.y * dpr).roundToInt()
            lp.width = (b.width * dpr).roundToInt().coerceAtLeast(1); lp.height = (b.height * dpr).roundToInt().coerceAtLeast(1)
        } else {
            lp.leftMargin = wv.left; lp.topMargin = wv.top
            lp.width = if (wv.width > 0) wv.width else mp; lp.height = if (wv.height > 0) wv.height else mp
        }
        frame.layoutParams = lp
    }

    private fun applyPreviewMirror(view: View) {
        if (view.width > 0 && view.height > 0) { view.pivotX = view.width / 2f; view.pivotY = view.height / 2f }
        val scale = if (activeFacingMode == "user" && !mirrorFrontCamera) -1f else 1f
        if (view.scaleX != scale) view.scaleX = scale
    }

    private fun enableTransparentWebView() {
        bridge.webView?.apply { setLayerType(View.LAYER_TYPE_HARDWARE, null); setBackgroundColor(Color.TRANSPARENT) }
        container?.visibility = View.VISIBLE
    }

    private fun restoreOpaqueWebView() { bridge.webView?.setBackgroundColor(OPAQUE_WEBVIEW_BG); container?.visibility = View.GONE }

    private fun resolveViewportPixels(pv: PreviewView): Pair<Int, Int> {
        val b = currentBounds
        if (b != null && b.width > 0.0 && b.height > 0.0) {
            val dpr = if (b.dpr.isFinite() && b.dpr > 0.0) b.dpr else 1.0
            val w = (b.width * dpr).roundToInt(); val h = (b.height * dpr).roundToInt()
            if (w > 0 && h > 0) return Pair(w, h)
        }
        if (pv.width > 0 && pv.height > 0) return Pair(pv.width, pv.height)
        val wv = bridge.webView
        return if (wv != null && wv.width > 0 && wv.height > 0) Pair(wv.width, wv.height) else Pair(9, 16)
    }

    private fun computeUprightFrameDims(analysis: ImageAnalysis, fallbackW: Int, fallbackH: Int): Pair<Int, Int> {
        val info = analysis.resolutionInfo ?: return Pair(fallbackW.coerceAtLeast(1), fallbackH.coerceAtLeast(1))
        val cw = if (info.cropRect.width() > 0) info.cropRect.width() else info.resolution.width
        val ch = if (info.cropRect.height() > 0) info.cropRect.height() else info.resolution.height
        val rot = ((info.rotationDegrees % 360) + 360) % 360
        return if (rot == 90 || rot == 270) Pair(ch, cw) else Pair(cw, ch)
    }

    private fun resolveCameraSelector(provider: ProcessCameraProvider, facingMode: String, deviceId: String?): CameraSelector? {
        if (!deviceId.isNullOrBlank()) {
            val byId = CameraSelector.Builder().addCameraFilter { it.filter { i -> extractCameraId(i) == deviceId } }.build()
            if (runCatching { provider.hasCamera(byId) }.getOrDefault(false)) return byId
        }
        val pref = if (facingMode == "user") CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
        if (runCatching { provider.hasCamera(pref) }.getOrDefault(false)) return pref
        val fb = if (facingMode == "user") CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
        return if (runCatching { provider.hasCamera(fb) }.getOrDefault(false)) fb else null
    }

    @OptIn(ExperimentalCamera2Interop::class)
    @Suppress("DEPRECATION")
    private fun extractCameraId(info: CameraInfo): String? = runCatching { Camera2CameraInfo.from(info).cameraId }.getOrNull()

    private fun hasAnyRearFlashUnit(): Boolean {
        val mgr = bridge.context?.applicationContext?.getSystemService(Context.CAMERA_SERVICE) as? CameraManager ?: return false
        return runCatching {
            mgr.cameraIdList.any { id ->
                val c = mgr.getCameraCharacteristics(id)
                c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK && c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }
        }.getOrDefault(false)
    }

    private fun mapExceptionToCode(t: Throwable): String {
        val msg = t.message?.lowercase().orEmpty()
        return when {
            t is SecurityException -> "permission_denied"; t is TimeoutException -> "camera_timeout"
            t is IllegalArgumentException -> "camera_not_found"; msg.contains("in use") || msg.contains("busy") -> "camera_busy"
            else -> "hardware_error"
        }
    }

    private fun runOnUi(block: () -> Unit) { if (Looper.myLooper() == Looper.getMainLooper()) block() else bridge.activity?.runOnUiThread { block() } }
}
