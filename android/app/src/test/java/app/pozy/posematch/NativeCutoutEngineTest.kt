package app.pozy.posematch

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeCutoutEngineTest {

    @Test
    fun smoothstepMatchesHermiteContractAndHandlesNaN() {
        assertEquals(0f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 0.0f), 1e-6f)
        assertEquals(0f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 0.32f), 1e-6f)
        assertEquals(0.5f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 0.50f), 1e-6f)
        assertEquals(1f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 0.68f), 1e-6f)
        assertEquals(1f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 1.0f), 1e-6f)
        assertEquals(0.15625f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, 0.41f), 1e-5f)
        assertEquals(0f, NativeCutoutEngine.smoothstep(0.32f, 0.68f, Float.NaN), 1e-6f)
    }

    @Test
    fun buildSoftAlphaMaskReturnsNullBelowMinCoverage() {
        val sparse = FloatArray(100) { if (it == 0) 0.9f else 0.1f } // 1% < 2%
        val res = NativeCutoutEngine.buildSoftAlphaMask(sparse, 10, 10, 10, 10)
        assertNull(res)
    }

    @Test
    fun buildSoftAlphaMaskSameSizeAndBilinearResizeProduceExpectedAlpha() {
        val mask = floatArrayOf(
            0.0f, 0.5f,
            0.5f, 1.0f
        )
        val same = NativeCutoutEngine.buildSoftAlphaMask(mask, 2, 2, 2, 2)
        assertNotNull(same)
        assertEquals(0.75f, same!!.coverage, 1e-6f)
        assertEquals(0, same.alpha[0].toInt() and 0xFF)
        assertEquals(128, same.alpha[1].toInt() and 0xFF)
        assertEquals(128, same.alpha[2].toInt() and 0xFF)
        assertEquals(255, same.alpha[3].toInt() and 0xFF)

        val resized = NativeCutoutEngine.buildSoftAlphaMask(mask, 2, 2, 4, 4)
        assertNotNull(resized)
        assertEquals(16, resized!!.alpha.size)
        assertEquals(0, resized.alpha[0].toInt() and 0xFF)
        assertEquals(255, resized.alpha[15].toInt() and 0xFF)
        assertEquals(0, resized.alpha[1 * 4 + 1].toInt() and 0xFF) // bilinear 0.25 < edgeLow 0.32
        val midAlpha = resized.alpha[1 * 4 + 2].toInt() and 0xFF // bilinear 0.50 -> smoothstep 0.5 -> 128
        assertEquals(128, midAlpha)
    }

    @Test
    fun featherAlphaMaskSoftensHardEdgeAndPreservesZeroRadiusCopy() {
        val w = 9
        val h = 9
        val hard = ByteArray(w * h) { idx ->
            val x = idx % w
            if (x >= 4) 255.toByte() else 0
        }

        val noFeather = NativeCutoutEngine.featherAlphaMask(hard, w, h, 0f)
        assertArrayEquals(hard, noFeather)

        val feathered = NativeCutoutEngine.featherAlphaMask(hard, w, h, 1.25f)
        assertEquals(0, feathered[4 * w + 0].toInt() and 0xFF)
        assertEquals(255, feathered[4 * w + 8].toInt() and 0xFF)
        val leftEdge = feathered[4 * w + 3].toInt() and 0xFF
        val rightEdge = feathered[4 * w + 4].toInt() and 0xFF
        assertTrue("Expected softened transition left of edge, got $leftEdge", leftEdge in 1..254)
        assertTrue("Expected softened transition on edge, got $rightEdge", rightEdge in 1..254)
        assertTrue("Expected monotonic edge gradient", leftEdge < rightEdge)
    }

    @Test
    fun applyMonochromeGhostSilhouettePreservesOriginalAlphaAndExactPalette() {
        // 4 пикселя: (0) маска=0, (1) кромка a=180 & origA=255, (2) тело a=255 & origA=255,
        // (3) тело a=255 & полупрозрачный исходник origA=128
        val pixels = byteArrayOf(
            100, 120, 140.toByte(), 255.toByte(),
            50, 60, 70, 255.toByte(),
            10, 20, 30, 255.toByte(),
            90, 80, 70, 128.toByte()
        )
        val alpha = byteArrayOf(0, 180.toByte(), 255.toByte(), 255.toByte())

        NativeCutoutEngine.applyMonochromeGhostSilhouette(pixels, alpha)

        // Пиксель 0: маска 0 -> полностью прозрачный чёрный
        assertEquals(0, pixels[0].toInt() and 0xFF)
        assertEquals(0, pixels[1].toInt() and 0xFF)
        assertEquals(0, pixels[2].toInt() and 0xFF)
        assertEquals(0, pixels[3].toInt() and 0xFF)

        // Пиксель 1: кромка (a < 235) -> RGB(248, 250, 252), alpha = round(180 * 0.62) = 112
        assertEquals(248, pixels[4].toInt() and 0xFF)
        assertEquals(250, pixels[5].toInt() and 0xFF)
        assertEquals(252, pixels[6].toInt() and 0xFF)
        assertEquals(112, pixels[7].toInt() and 0xFF)

        // Пиксель 2: тело (a >= 235) -> RGB(226, 232, 240), alpha = round(255 * 0.48) = 122
        assertEquals(226, pixels[8].toInt() and 0xFF)
        assertEquals(232, pixels[9].toInt() and 0xFF)
        assertEquals(240, pixels[10].toInt() and 0xFF)
        assertEquals(122, pixels[11].toInt() and 0xFF)

        // Пиксель 3: сохранение исходной альфы (origA = 128) -> round(128 * 0.48) = 61
        assertEquals(226, pixels[12].toInt() and 0xFF)
        assertEquals(232, pixels[13].toInt() and 0xFF)
        assertEquals(240, pixels[14].toInt() and 0xFF)
        assertEquals(61, pixels[15].toInt() and 0xFF)

        // Паритет ARGB-версии
        val argb = intArrayOf(
            (255 shl 24) or (100 shl 16) or (120 shl 8) or 140,
            (255 shl 24) or (50 shl 16) or (60 shl 8) or 70,
            (255 shl 24) or (10 shl 16) or (20 shl 8) or 30,
            (128 shl 24) or (90 shl 16) or (80 shl 8) or 70
        )
        NativeCutoutEngine.applyMonochromeGhostSilhouetteArgb(argb, alpha)
        assertEquals(0, argb[0])
        assertEquals((112 shl 24) or (248 shl 16) or (250 shl 8) or 252, argb[1])
        assertEquals((122 shl 24) or (226 shl 16) or (232 shl 8) or 240, argb[2])
        assertEquals((61 shl 24) or (226 shl 16) or (232 shl 8) or 240, argb[3])
    }
}
