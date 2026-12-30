package app.pozy.posematch

import android.content.Context
import android.content.pm.PackageManager
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.os.Build

typealias DelegateInitDecision = MlDelegateGuard.DelegateInitDecision

class MlDelegateGuard(private val context: Context) {

    data class DelegateInitDecision(
        val delegate: String,
        val fallbackReason: String?,
        val shouldBracketGpu: Boolean
    )

    companion object {
        const val DELEGATE_GPU = "gpu"
        const val DELEGATE_CPU = "cpu"
        const val REASON_GPU_BLOCKLIST = "gpu_blocklist"
        const val REASON_CRASH_GUARD = "crash_guard"
        const val REASON_CACHED_DISABLED = "cached_disabled"

        private const val PREFS_NAME = "pozy_ml_delegate_guard"
        private const val KEY_PROBE_IN_FLIGHT = "probe_in_flight"
        private const val KEY_GPU_DISABLED_PERMANENT = "gpu_disabled_permanent"
        private const val KEY_APP_VERSION = "app_version"
        private const val KEY_FALLBACK_REASON = "fallback_reason"

        private val GPU_BLOCKLIST_REGEX = Regex(
            "powervr|mali[- ]?(?:400|450|t6\\d\\d|t7\\d\\d|t8\\d\\d)|" +
                "adreno\\s*(?:\\(tm\\)\\s*)?(?:3\\d\\d|4\\d\\d|505|506)|" +
                "vivante|swiftshader|llvmpipe",
            RegexOption.IGNORE_CASE
        )

        fun isBlocklistedRenderer(glRenderer: String?): Boolean {
            val trimmed = glRenderer?.trim().orEmpty()
            return trimmed.isNotEmpty() && GPU_BLOCKLIST_REGEX.containsMatchIn(trimmed)
        }

        fun evaluateDecision(
            probeInFlight: Boolean,
            gpuDisabledPermanent: Boolean,
            storedVersion: String?,
            currentVersion: String,
            glRenderer: String?
        ): DelegateInitDecision {
            if (isBlocklistedRenderer(glRenderer)) {
                return DelegateInitDecision(
                    delegate = DELEGATE_CPU,
                    fallbackReason = REASON_GPU_BLOCKLIST,
                    shouldBracketGpu = false
                )
            }
            val stored = storedVersion?.trim().orEmpty()
            val current = currentVersion.trim()
            if (stored.isNotEmpty() && current.isNotEmpty() && stored != current) {
                return DelegateInitDecision(
                    delegate = DELEGATE_GPU,
                    fallbackReason = null,
                    shouldBracketGpu = true
                )
            }
            if (probeInFlight) {
                return DelegateInitDecision(
                    delegate = DELEGATE_CPU,
                    fallbackReason = REASON_CRASH_GUARD,
                    shouldBracketGpu = false
                )
            }
            if (gpuDisabledPermanent) {
                return DelegateInitDecision(
                    delegate = DELEGATE_CPU,
                    fallbackReason = REASON_CACHED_DISABLED,
                    shouldBracketGpu = false
                )
            }
            return DelegateInitDecision(
                delegate = DELEGATE_GPU,
                fallbackReason = null,
                shouldBracketGpu = true
            )
        }
    }

    private val appContext: Context = context.applicationContext
    private val prefs by lazy {
        appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }
    private val lock = Any()

    @Volatile
    private var currentDelegate: String = DELEGATE_GPU

    @Volatile
    private var currentFallbackReason: String? = null

    @Volatile
    private var resolvedOnce: Boolean = false

    @Volatile
    private var rendererProbed: Boolean = false

    @Volatile
    private var cachedGlRenderer: String? = null

    @Volatile
    private var cachedAppVersion: String? = null

    fun resolveDelegate(): DelegateInitDecision = synchronized(lock) {
        val probeInFlight = prefs.getBoolean(KEY_PROBE_IN_FLIGHT, false)
        val gpuDisabledPermanent = prefs.getBoolean(KEY_GPU_DISABLED_PERMANENT, false)
        val storedVersion = prefs.getString(KEY_APP_VERSION, null)
        val currentVersion = readAppVersion()
        val glRenderer = readGlRendererOnce()

        val decision = evaluateDecision(
            probeInFlight = probeInFlight,
            gpuDisabledPermanent = gpuDisabledPermanent,
            storedVersion = storedVersion,
            currentVersion = currentVersion,
            glRenderer = glRenderer
        )

        val versionChanged = !storedVersion.isNullOrBlank() &&
            currentVersion.isNotBlank() &&
            storedVersion.trim() != currentVersion.trim()

        when {
            decision.fallbackReason == REASON_GPU_BLOCKLIST -> {
                prefs.edit()
                    .putBoolean(KEY_PROBE_IN_FLIGHT, false)
                    .putString(KEY_APP_VERSION, currentVersion)
                    .putString(KEY_FALLBACK_REASON, REASON_GPU_BLOCKLIST)
                    .commit()
            }
            versionChanged -> {
                prefs.edit()
                    .putBoolean(KEY_PROBE_IN_FLIGHT, false)
                    .putBoolean(KEY_GPU_DISABLED_PERMANENT, false)
                    .putString(KEY_APP_VERSION, currentVersion)
                    .remove(KEY_FALLBACK_REASON)
                    .commit()
            }
            decision.fallbackReason == REASON_CRASH_GUARD -> {
                prefs.edit()
                    .putBoolean(KEY_GPU_DISABLED_PERMANENT, true)
                    .putBoolean(KEY_PROBE_IN_FLIGHT, false)
                    .putString(KEY_APP_VERSION, currentVersion)
                    .putString(KEY_FALLBACK_REASON, REASON_CRASH_GUARD)
                    .commit()
            }
            decision.delegate == DELEGATE_GPU && storedVersion != currentVersion -> {
                prefs.edit()
                    .putString(KEY_APP_VERSION, currentVersion)
                    .commit()
            }
        }

        currentDelegate = decision.delegate
        currentFallbackReason = decision.fallbackReason
        resolvedOnce = true
        decision
    }

    fun markProbeInFlight(active: Boolean) {
        synchronized(lock) {
            prefs.edit()
                .putBoolean(KEY_PROBE_IN_FLIGHT, active)
                .putString(KEY_APP_VERSION, readAppVersion())
                .commit()
        }
    }

    fun recordGpuRuntimeFailure(reason: String) {
        val safeReason = reason.trim().ifEmpty { "gpu_runtime_error" }
        synchronized(lock) {
            prefs.edit()
                .putBoolean(KEY_GPU_DISABLED_PERMANENT, true)
                .putBoolean(KEY_PROBE_IN_FLIGHT, false)
                .putString(KEY_APP_VERSION, readAppVersion())
                .putString(KEY_FALLBACK_REASON, safeReason)
                .commit()
            currentDelegate = DELEGATE_CPU
            currentFallbackReason = safeReason
            resolvedOnce = true
        }
    }

    fun getCurrentStatus(): Pair<String, String?> {
        if (resolvedOnce) return Pair(currentDelegate, currentFallbackReason)
        return synchronized(lock) {
            if (resolvedOnce) return@synchronized Pair(currentDelegate, currentFallbackReason)
            val storedReason = prefs.getString(KEY_FALLBACK_REASON, null)
            val storedVersion = prefs.getString(KEY_APP_VERSION, null)
            val currentVersion = readAppVersion()
            if (
                storedReason == REASON_GPU_BLOCKLIST &&
                !storedVersion.isNullOrBlank() &&
                storedVersion.trim() == currentVersion.trim()
            ) {
                return@synchronized Pair(DELEGATE_CPU, REASON_GPU_BLOCKLIST)
            }
            val decision = evaluateDecision(
                probeInFlight = prefs.getBoolean(KEY_PROBE_IN_FLIGHT, false),
                gpuDisabledPermanent = prefs.getBoolean(KEY_GPU_DISABLED_PERMANENT, false),
                storedVersion = storedVersion,
                currentVersion = currentVersion,
                glRenderer = cachedGlRenderer
            )
            if (decision.delegate != DELEGATE_GPU) {
                Pair(DELEGATE_CPU, storedReason ?: decision.fallbackReason)
            } else {
                Pair(DELEGATE_GPU, null)
            }
        }
    }

    fun isGpuBlocked(): Boolean {
        if (resolvedOnce) return currentDelegate != DELEGATE_GPU
        synchronized(lock) {
            if (resolvedOnce) return currentDelegate != DELEGATE_GPU
            val decision = evaluateDecision(
                probeInFlight = prefs.getBoolean(KEY_PROBE_IN_FLIGHT, false),
                gpuDisabledPermanent = prefs.getBoolean(KEY_GPU_DISABLED_PERMANENT, false),
                storedVersion = prefs.getString(KEY_APP_VERSION, null),
                currentVersion = readAppVersion(),
                glRenderer = cachedGlRenderer
            )
            return decision.delegate != DELEGATE_GPU
        }
    }

    fun getCachedGlRenderer(): String? = cachedGlRenderer

    fun getAppVersionLabel(): String = readAppVersion()

    @Suppress("DEPRECATION")
    private fun readAppVersion(): String {
        cachedAppVersion?.let { return it }
        val resolved = try {
            val pm = appContext.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(appContext.packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                pm.getPackageInfo(appContext.packageName, 0)
            }
            val versionName = info.versionName?.trim()?.takeIf { it.isNotEmpty() } ?: "1.0"
            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                info.versionCode.toLong()
            }
            "$versionName+$versionCode"
        } catch (_: Throwable) {
            "1.0"
        }
        cachedAppVersion = resolved
        return resolved
    }

    private fun readGlRendererOnce(): String? {
        if (rendererProbed) return cachedGlRenderer
        cachedGlRenderer = queryGlRendererViaEglPbuffer()
        rendererProbed = true
        return cachedGlRenderer
    }

    private fun queryGlRendererViaEglPbuffer(): String? {
        val display = try {
            EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        } catch (_: Throwable) {
            return null
        }
        if (display == null || display == EGL14.EGL_NO_DISPLAY) return null

        var surface: EGLSurface = EGL14.EGL_NO_SURFACE
        var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
        return try {
            val version = IntArray(2)
            if (!EGL14.eglInitialize(display, version, 0, version, 1)) return null

            val configAttribs = intArrayOf(
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
                EGL14.EGL_RED_SIZE, 8,
                EGL14.EGL_GREEN_SIZE, 8,
                EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_NONE
            )
            val configs = arrayOfNulls<EGLConfig>(1)
            val numConfigs = IntArray(1)
            if (!EGL14.eglChooseConfig(display, configAttribs, 0, configs, 0, 1, numConfigs, 0)) {
                return null
            }
            val config = configs[0] ?: return null

            val surfaceAttribs = intArrayOf(
                EGL14.EGL_WIDTH, 1,
                EGL14.EGL_HEIGHT, 1,
                EGL14.EGL_NONE
            )
            surface = EGL14.eglCreatePbufferSurface(display, config, surfaceAttribs, 0)
                ?: EGL14.EGL_NO_SURFACE
            if (surface == EGL14.EGL_NO_SURFACE) return null

            val contextAttribs = intArrayOf(
                EGL14.EGL_CONTEXT_CLIENT_VERSION, 2,
                EGL14.EGL_NONE
            )
            eglContext = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, contextAttribs, 0)
                ?: EGL14.EGL_NO_CONTEXT
            if (eglContext == EGL14.EGL_NO_CONTEXT) return null

            if (!EGL14.eglMakeCurrent(display, surface, surface, eglContext)) return null
            GLES20.glGetString(GLES20.GL_RENDERER)?.trim()?.takeIf { it.isNotEmpty() }
        } catch (_: Throwable) {
            null
        } finally {
            try {
                EGL14.eglMakeCurrent(
                    display,
                    EGL14.EGL_NO_SURFACE,
                    EGL14.EGL_NO_SURFACE,
                    EGL14.EGL_NO_CONTEXT
                )
            } catch (_: Throwable) {
                // Игнорируем сбой отвязки временного EGL-контекста
            }
            try {
                if (surface != EGL14.EGL_NO_SURFACE) {
                    EGL14.eglDestroySurface(display, surface)
                }
            } catch (_: Throwable) {
                // Игнорируем сбой освобождения pbuffer
            }
            try {
                if (eglContext != EGL14.EGL_NO_CONTEXT) {
                    EGL14.eglDestroyContext(display, eglContext)
                }
            } catch (_: Throwable) {
                // Игнорируем сбой освобождения EGL-контекста
            }
            // НИКОГДА НЕ вызываем EGL14.eglTerminate(display) на разделяемом EGL_DEFAULT_DISPLAY!
        }
    }
}
