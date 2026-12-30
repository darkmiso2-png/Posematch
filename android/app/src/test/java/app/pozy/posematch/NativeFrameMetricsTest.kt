package app.pozy.posematch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeFrameMetricsTest {

    private fun buildPoseLandmarksInRegion(
        centerX: Float,
        faceY: Float,
        torsoTopY: Float,
        torsoBotY: Float
    ): FloatArray {
        val lms = FloatArray(33 * 4)
        for (i in 0 until 33) {
            lms[i * 4] = centerX
            lms[i * 4 + 1] = torsoBotY
            lms[i * 4 + 2] = 0f
            lms[i * 4 + 3] = 0.0f
        }
        fun setPt(id: Int, x: Float, y: Float) {
            lms[id * 4] = x
            lms[id * 4 + 1] = y
            lms[id * 4 + 2] = 0f
            lms[id * 4 + 3] = 0.95f
        }
        setPt(0, centerX, faceY)
        setPt(2, centerX - 0.02f, faceY - 0.01f)
        setPt(5, centerX + 0.02f, faceY - 0.01f)
        setPt(11, centerX - 0.12f, torsoTopY)
        setPt(12, centerX + 0.12f, torsoTopY)
        setPt(23, centerX - 0.10f, torsoBotY)
        setPt(24, centerX + 0.10f, torsoBotY)
        return lms
    }

    /**
     * Создаёт сырой буфер RGBA такого размера (rawW x rawH), чтобы после поворота по часовой
     * стрелке на rotationDegrees получилось upright-изображение размера (upW x upH) из uprightPixels.
     */
    private fun encodeRawFromUpright(
        uprightRgba: ByteArray,
        upW: Int,
        upH: Int,
        rotationDegrees: Int
    ): Triple<ByteArray, Int, Int> {
        val rot = NativeFrameMetrics.normalizeRotation(rotationDegrees)
        val rawW = if (rot == 90 || rot == 270) upH else upW
        val rawH = if (rot == 90 || rot == 270) upW else upH
        val raw = ByteArray(rawW * rawH * 4)
        for (uy in 0 until upH) {
            for (ux in 0 until upW) {
                val (rx, ry) = NativeFrameMetrics.mapUprightToRaw(ux, uy, rawW, rawH, rot)
                val srcOff = (uy * upW + ux) * 4
                val dstOff = (ry * rawW + rx) * 4
                raw[dstOff] = uprightRgba[srcOff]
                raw[dstOff + 1] = uprightRgba[srcOff + 1]
                raw[dstOff + 2] = uprightRgba[srcOff + 2]
                raw[dstOff + 3] = uprightRgba[srcOff + 3]
            }
        }
        return Triple(raw, rawW, rawH)
    }

    private fun fillSolidRgba(w: Int, h: Int, r: Int, g: Int, b: Int): ByteArray {
        val out = ByteArray(w * h * 4)
        for (i in 0 until w * h) {
            val off = i * 4
            out[off] = r.toByte()
            out[off + 1] = g.toByte()
            out[off + 2] = b.toByte()
            out[off + 3] = 255.toByte()
        }
        return out
    }

    @Test
    fun uprightCoordinateMappingMatchesAllFourRotationAngles() {
        val rawW = 6
        val rawH = 4

        assertEquals(Pair(6, 4), NativeFrameMetrics.uprightDimensions(rawW, rawH, 0))
        assertEquals(Pair(4, 6), NativeFrameMetrics.uprightDimensions(rawW, rawH, 90))
        assertEquals(Pair(6, 4), NativeFrameMetrics.uprightDimensions(rawW, rawH, 180))
        assertEquals(Pair(4, 6), NativeFrameMetrics.uprightDimensions(rawW, rawH, 270))

        // 0°: identity
        assertEquals(Pair(0, 0), NativeFrameMetrics.mapUprightToRaw(0, 0, rawW, rawH, 0))
        assertEquals(Pair(5, 3), NativeFrameMetrics.mapUprightToRaw(5, 3, rawW, rawH, 0))

        // 90° CW: upright top-left (0, 0) comes from raw bottom-left (0, rawH - 1)
        assertEquals(Pair(0, 3), NativeFrameMetrics.mapUprightToRaw(0, 0, rawW, rawH, 90))
        assertEquals(Pair(0, 0), NativeFrameMetrics.mapUprightToRaw(3, 0, rawW, rawH, 90))
        assertEquals(Pair(5, 3), NativeFrameMetrics.mapUprightToRaw(0, 5, rawW, rawH, 90))
        assertEquals(Pair(5, 0), NativeFrameMetrics.mapUprightToRaw(3, 5, rawW, rawH, 90))

        // 180°: inverted X and Y
        assertEquals(Pair(5, 3), NativeFrameMetrics.mapUprightToRaw(0, 0, rawW, rawH, 180))
        assertEquals(Pair(0, 0), NativeFrameMetrics.mapUprightToRaw(5, 3, rawW, rawH, 180))

        // 270° CW (90° CCW): upright top-left (0, 0) comes from raw top-right (rawW - 1, 0)
        assertEquals(Pair(5, 0), NativeFrameMetrics.mapUprightToRaw(0, 0, rawW, rawH, 270))
        assertEquals(Pair(5, 3), NativeFrameMetrics.mapUprightToRaw(3, 0, rawW, rawH, 270))
        assertEquals(Pair(0, 0), NativeFrameMetrics.mapUprightToRaw(0, 5, rawW, rawH, 270))
        assertEquals(Pair(0, 3), NativeFrameMetrics.mapUprightToRaw(3, 5, rawW, rawH, 270))
    }

    @Test
    fun lightMetricsAreRotationInvariantForAsymmetricBacklitScene() {
        val upW = 64
        val upH = 64
        val upright = fillSolidRgba(upW, upH, 230, 230, 230)
        // Тёмный человек в верхней-центральной части upright-кадра (x in 18..46, y in 8..38)
        for (y in 8..38) {
            for (x in 18..46) {
                val off = (y * upW + x) * 4
                upright[off] = 40.toByte()
                upright[off + 1] = 40.toByte()
                upright[off + 2] = 40.toByte()
            }
        }
        val lms = buildPoseLandmarksInRegion(
            centerX = 0.5f,
            faceY = 0.22f,
            torsoTopY = 0.34f,
            torsoBotY = 0.55f
        )

        val baseline = NativeFrameMetrics.sampleLightFromRgbaBytes(upright, upW, upH, 0, lms)
        assertTrue(baseline.hasFace)
        assertTrue(baseline.hasTorso)
        assertNotNull(baseline.faceLuma)
        assertNotNull(baseline.backgroundLuma)
        assertTrue("Expected dark face", baseline.faceLuma!! < 65.0)
        assertTrue("Expected bright background", baseline.backgroundLuma!! > 200.0)
        assertTrue("Expected backlight diff >= 120", baseline.backgroundLuma!! - baseline.faceLuma!! >= 120.0)

        for (rot in listOf(90, 180, 270)) {
            val (raw, rawW, rawH) = encodeRawFromUpright(upright, upW, upH, rot)
            val rotated = NativeFrameMetrics.sampleLightFromRgbaBytes(raw, rawW, rawH, rot, lms)
            assertEquals("globalLuma mismatch at $rot", baseline.globalLuma, rotated.globalLuma, 1e-6)
            assertEquals("faceLuma mismatch at $rot", baseline.faceLuma!!, rotated.faceLuma!!, 1e-6)
            assertEquals("torsoLuma mismatch at $rot", baseline.torsoLuma!!, rotated.torsoLuma!!, 1e-6)
            assertEquals("backgroundLuma mismatch at $rot", baseline.backgroundLuma!!, rotated.backgroundLuma!!, 1e-6)
        }
    }

    @Test
    fun darkFrameProducesLowGlobalLuma() {
        val dark = fillSolidRgba(64, 64, 20, 20, 20)
        val res = NativeFrameMetrics.sampleLightFromRgbaBytes(dark, 64, 64, 0, null)
        assertEquals(20.0, res.globalLuma, 0.5)
        assertFalse(res.hasFace)
        assertFalse(res.hasTorso)
    }

    @Test
    fun sharpnessLaplacianDistinguishesSharpCheckerboardFromBlurredAndRespectsRotationRoi() {
        val w = 64
        val h = 64
        val sharp = ByteArray(w * h * 4)
        for (y in 0 until h) {
            for (x in 0 until w) {
                val v = if ((x + y) % 2 == 0) 240 else 16
                val off = (y * w + x) * 4
                sharp[off] = v.toByte()
                sharp[off + 1] = v.toByte()
                sharp[off + 2] = v.toByte()
                sharp[off + 3] = 255.toByte()
            }
        }
        val blurred = fillSolidRgba(w, h, 128, 128, 128)

        val sharpRes = NativeFrameMetrics.sampleSharpnessFromRgbaBytes(sharp, w, h, 0, null)
        val blurRes = NativeFrameMetrics.sampleSharpnessFromRgbaBytes(blurred, w, h, 0, null)

        assertTrue(sharpRes.valid)
        assertFalse(sharpRes.usedRoi)
        assertTrue("Expected high Laplacian variance, got ${sharpRes.variance}", sharpRes.variance > 1000.0)
        assertTrue(blurRes.valid)
        assertTrue("Expected near-zero variance for flat/blurred, got ${blurRes.variance}", blurRes.variance < 1.0)

        // Асимметричный паттерн: резкая верхняя половина upright, гладкая нижняя
        val splitUpright = fillSolidRgba(w, h, 128, 128, 128)
        for (y in 0 until h / 2) {
            for (x in 0 until w) {
                val v = if ((x + y) % 2 == 0) 235 else 20
                val off = (y * w + x) * 4
                splitUpright[off] = v.toByte()
                splitUpright[off + 1] = v.toByte()
                splitUpright[off + 2] = v.toByte()
            }
        }
        val topPose = buildPoseLandmarksInRegion(0.5f, 0.15f, 0.22f, 0.32f)
        val bottomPose = buildPoseLandmarksInRegion(0.5f, 0.68f, 0.76f, 0.88f)

        for (rot in listOf(0, 90, 180, 270)) {
            val (raw, rawW, rawH) = encodeRawFromUpright(splitUpright, w, h, rot)
            val topSharp = NativeFrameMetrics.sampleSharpnessFromRgbaBytes(raw, rawW, rawH, rot, topPose)
            val botBlur = NativeFrameMetrics.sampleSharpnessFromRgbaBytes(raw, rawW, rawH, rot, bottomPose)
            assertTrue("Expected usedRoi=true at rot=$rot", topSharp.usedRoi)
            assertTrue("Expected sharp top ROI at rot=$rot", topSharp.variance > 1000.0)
            assertTrue("Expected blurred bottom ROI at rot=$rot", botBlur.variance < 1.0)
        }
    }
}
