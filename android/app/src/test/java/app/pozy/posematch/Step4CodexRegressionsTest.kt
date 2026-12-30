package app.pozy.posematch

import android.view.Surface
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.math.cos
import kotlin.math.sin

class Step4CodexRegressionsTest {

    @Test
    fun rotateNormalizedWorldAndFaceMatrixAlignAllFourAnglesToUpright() {
        // Upright point (0.5, 0.2) -> inverse raw at 90° CW is (0.2, 0.5)
        val (u90x, u90y) = NativeMlFrameProcessor.rotateNormalizedToUpright(0.2f, 0.5f, 90)
        assertEquals(0.5f, u90x, 1e-4f)
        assertEquals(0.2f, u90y, 1e-4f)

        val (u180x, u180y) = NativeMlFrameProcessor.rotateNormalizedToUpright(0.5f, 0.8f, 180)
        assertEquals(0.5f, u180x, 1e-4f)
        assertEquals(0.2f, u180y, 1e-4f)

        val (u270x, u270y) = NativeMlFrameProcessor.rotateNormalizedToUpright(0.8f, 0.5f, 270)
        assertEquals(0.5f, u270x, 1e-4f)
        assertEquals(0.2f, u270y, 1e-4f)

        // World (+X right, +Y down): raw head at (-0.8, 0) rotated 90° CW -> upright (0, -0.8)
        val (w90x, w90y) = NativeMlFrameProcessor.rotateWorldToUpright(-0.8f, 0.0f, 90)
        assertEquals(0.0f, w90x, 1e-4f)
        assertEquals(-0.8f, w90y, 1e-4f)

        val (w270x, w270y) = NativeMlFrameProcessor.rotateWorldToUpright(0.8f, 0.0f, 270)
        assertEquals(0.0f, w270x, 1e-4f)
        assertEquals(-0.8f, w270y, 1e-4f)

        // OpenGL 4x4 column-major (+X right, +Y up): face pitched +20° in raw 90° CW frame
        val p = Math.toRadians(20.0).toFloat()
        val rawMat90 = floatArrayOf(
            0f, 1f, 0f, 0f,          // col 0 (head right -> raw +Y)
            -cos(p), 0f, sin(p), 0f, // col 1 (head up -> raw -X)
            -sin(p), 0f, cos(p), 0f, // col 2 (nose -> raw -X/+Z)
            0f, 0f, -50f, 1f
        )
        val upMat = NativeMlFrameProcessor.rotateFaceMatrixToUpright(rawMat90, 90)
        assertEquals(1f, upMat[0], 1e-4f)
        assertEquals(0f, upMat[1], 1e-4f)
        assertEquals(0f, upMat[8], 1e-4f)
        assertEquals(sin(p), upMat[9], 1e-4f)
        assertEquals(cos(p), upMat[10], 1e-4f)
    }

    @Test
    fun rotatedRawMediaPipeLandmarksYieldExactFaceLumaAfterUprightTransform() {
        val uprightW = 64
        val uprightH = 64
        // Dark face band at upright y in [8..22], x in [24..40] (luma ~40), bright elsewhere (~230)
        for (rot in intArrayOf(0, 90, 180, 270)) {
            val (rawW, rawH) = if (rot == 90 || rot == 270) Pair(uprightH, uprightW) else Pair(uprightW, uprightH)
            val buf = ByteBuffer.allocateDirect(rawW * rawH * 4)
            for (ry in 0 until rawH) {
                for (rx in 0 until rawW) {
                    val (ux, uy) = NativeMlFrameProcessor.rotateNormalizedToUpright(
                        (rx + 0.5f) / rawW,
                        (ry + 0.5f) / rawH,
                        rot
                    )
                    val inFace = ux in 0.30f..0.70f && uy in 0.06f..0.38f
                    val v = (if (inFace) 40 else 230).toByte()
                    val off = (ry * rawW + rx) * 4
                    buf.put(off, v)
                    buf.put(off + 1, v)
                    buf.put(off + 2, v)
                    buf.put(off + 3, 255.toByte())
                }
            }
            val metrics = NativeFrameMetrics()
            metrics.prepareLightGrid(buf, rawW, rawH, rot)

            // Raw MediaPipe face/torso points (inverse of upright face at x=0.5, y=0.22)
            val rotatedPts = FloatArray(33 * 4)
            val rawUnfixedPts = FloatArray(33 * 4)
            fun putUprightAsRaw(idx: Int, ux: Float, uy: Float) {
                val (rx, ry) = when (rot) {
                    90 -> Pair(uy, 1f - ux)
                    180 -> Pair(1f - ux, 1f - uy)
                    270 -> Pair(1f - uy, ux)
                    else -> Pair(ux, uy)
                }
                rawUnfixedPts[idx * 4] = rx
                rawUnfixedPts[idx * 4 + 1] = ry
                rawUnfixedPts[idx * 4 + 3] = 0.95f
                val (tx, ty) = NativeMlFrameProcessor.rotateNormalizedToUpright(rx, ry, rot)
                rotatedPts[idx * 4] = tx
                rotatedPts[idx * 4 + 1] = ty
                rotatedPts[idx * 4 + 3] = 0.95f
            }
            putUprightAsRaw(0, 0.50f, 0.22f)
            putUprightAsRaw(2, 0.45f, 0.20f)
            putUprightAsRaw(5, 0.55f, 0.20f)
            putUprightAsRaw(7, 0.40f, 0.22f)
            putUprightAsRaw(8, 0.60f, 0.22f)
            putUprightAsRaw(11, 0.38f, 0.45f)
            putUprightAsRaw(12, 0.62f, 0.45f)
            putUprightAsRaw(23, 0.42f, 0.75f)
            putUprightAsRaw(24, 0.58f, 0.75f)

            val light = metrics.computeLightFromPreparedGrid(rotatedPts)
            assertTrue("rot=$rot hasFace", light.hasFace)
            assertEquals("rot=$rot faceLuma", 40.0, light.faceLuma ?: -1.0, 2.0)
            if (rot != 0) {
                val unfixed = metrics.computeLightFromPreparedGrid(rawUnfixedPts)
                assertTrue("rot=$rot unfixed misses face", (unfixed.faceLuma ?: 0.0) > 150.0)
            }
        }
    }

    @Test
    fun viewportRebindDetectsSmallHeightChangesAnd180DegreeFlips() {
        assertTrue(CameraXController.shouldRebindViewport(390, 844, Surface.ROTATION_0, 390, 814, Surface.ROTATION_0))
        assertTrue(CameraXController.shouldRebindViewport(390, 844, Surface.ROTATION_0, 390, 844, Surface.ROTATION_180))
        assertFalse(CameraXController.shouldRebindViewport(390, 844, Surface.ROTATION_0, 391, 845, Surface.ROTATION_0))
    }

    @Test
    fun uniqueShotFilenamesPreventFileProviderUriReuseAfterRestart() {
        val a = NativeCaptureHelper.generateUniqueShotFilename(1L)
        val b = NativeCaptureHelper.generateUniqueShotFilename(1L)
        assertNotEquals(a, b)
        assertTrue(Regex("^shot-1-\\d+-[a-f0-9]{12}\\.jpg$").matches(a))
        assertTrue(Regex("^shot-1-\\d+-[a-f0-9]{12}\\.jpg$").matches(b))
    }

    @Test
    fun heavyModelVerificationRejectsCorruptFilesAndAcceptsExactSizeAndSha256() {
        val tmpDir = File(System.getProperty("java.io.tmpdir"), "pozy-codex-heavy-${System.nanoTime()}")
        tmpDir.mkdirs()
        try {
            val payload = "verified-heavy-model-bytes".toByteArray()
            val sha = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it) }
            val good = File(tmpDir, "good.task").apply { writeBytes(payload) }
            assertTrue(HeavyModelDownloader.isVerifiedModelFile(good, payload.size.toLong(), sha))
            assertFalse(HeavyModelDownloader.isVerifiedModelFile(good, payload.size.toLong() + 1L, sha))

            val corrupt = File(tmpDir, "corrupt.task").apply { writeBytes("corrupted-heavy-model-byte".toByteArray()) }
            assertFalse(HeavyModelDownloader.isVerifiedModelFile(corrupt, payload.size.toLong(), sha))
        } finally {
            tmpDir.deleteRecursively()
        }
    }

    @Test
    fun analysisResolutionRankingPrefersCompact43WithoutDroppingFallbacks() {
        val sizes = listOf(1600 to 1200, 1280 to 960, 640 to 480, 480 to 360, 640 to 360, 320 to 240, 176 to 144)
        val std = CameraXController.rankAnalysisItems(sizes, false, { it.first }, { it.second })
        assertEquals(sizes.size, std.size)
        assertEquals(480 to 360, std.first())
        assertEquals(176 to 144, std.last())
        assertTrue(std.indexOf(1280 to 960) < std.indexOf(1600 to 1200))

        val hd = CameraXController.rankAnalysisItems(sizes, true, { it.first }, { it.second })
        assertEquals(sizes.size, hd.size)
        assertEquals(640 to 480, hd.first())
        assertEquals(176 to 144, hd.last())

        val fallbackOnly = listOf(720 to 720, 960 to 720, 1280 to 960)
        val rankedFallback = CameraXController.rankAnalysisItems(fallbackOnly, false, { it.first }, { it.second })
        assertEquals(960 to 720, rankedFallback.first())
    }

    @Test
    fun telemetryFloatRoundingCompactsPrecisionSafely() {
        assertEquals(0.1235, NativeMlFrameProcessor.roundTelemetryDouble(0.1234567f), 1e-9)
        assertEquals(-0.9876, NativeMlFrameProcessor.roundTelemetryDouble(-0.98761f), 1e-9)
        assertEquals(0.0, NativeMlFrameProcessor.roundTelemetryDouble(Float.NaN), 1e-9)
        assertEquals(0.0, NativeMlFrameProcessor.roundTelemetryDouble(Float.POSITIVE_INFINITY), 1e-9)
        assertEquals(2e9, NativeMlFrameProcessor.roundTelemetryDouble(2e9f), 1.0)
    }
}
