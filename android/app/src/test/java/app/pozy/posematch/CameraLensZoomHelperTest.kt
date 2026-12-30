package app.pozy.posematch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CameraLensZoomHelperTest {

    @Test
    fun computeAvailableLensLabelsCoversAllHonestRangesAndGuards() {
        assertEquals(
            listOf("0.5x", "1x", "2x"),
            CameraLensZoomHelper.computeAvailableLensLabels(0.5f, 10f, "environment")
        )
        assertEquals(
            listOf("0.6x", "1x", "2x"),
            CameraLensZoomHelper.computeAvailableLensLabels(0.6f, 8f, "environment")
        )
        assertEquals(
            listOf("0.6x", "1x"),
            CameraLensZoomHelper.computeAvailableLensLabels(0.61f, 1.5f, "environment")
        )
        assertEquals(
            listOf("0.5x", "1x", "2x"),
            CameraLensZoomHelper.computeAvailableLensLabels(0.5000001f, 1.99999f, "environment")
        )
        assertEquals(
            listOf("1x", "2x"),
            CameraLensZoomHelper.computeAvailableLensLabels(1.0f, 4.0f, "environment")
        )

        // Hidden / invalid & tight-tolerance boundary cases (P2-2)
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(0.625f, 1.5f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(1.0f, 1.995f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(0.65f, 1.5f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(1.0f, 1.5f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(2.0f, 0.5f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(0.5f, 10f, "user").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(Float.NaN, 10f, "environment").isEmpty())
        assertTrue(CameraLensZoomHelper.computeAvailableLensLabels(0f, 10f, "environment").isEmpty())
    }

    @Test
    fun clampZoomRatioHandlesBoundsNaNAndInvertedRanges() {
        assertEquals(0.5f, CameraLensZoomHelper.clampZoomRatio(0.4f, 0.5f, 10f), 1e-5f)
        assertEquals(2.0f, CameraLensZoomHelper.clampZoomRatio(2.5f, 0.5f, 2.0f), 1e-5f)
        assertEquals(1.0f, CameraLensZoomHelper.clampZoomRatio(Float.NaN, 0.5f, 10f), 1e-5f)
        assertEquals(1.0f, CameraLensZoomHelper.clampZoomRatio(-3f, 0.5f, 10f), 1e-5f)
        assertEquals(1.0f, CameraLensZoomHelper.clampZoomRatio(1.2f, 2.0f, 0.5f), 1e-5f)
        assertEquals(1.0f, CameraLensZoomHelper.clampZoomRatio(1.5f, Float.NaN, 4f), 1e-5f)
    }

    @Test
    fun epochAndSequenceGuardsRejectStaleZoomResponsesAndEvents() {
        assertTrue(CameraLensZoomHelper.isZoomResponseValid(3L, 3L, 7L, 7L))
        assertFalse(CameraLensZoomHelper.isZoomResponseValid(2L, 3L, 7L, 7L))
        assertFalse(CameraLensZoomHelper.isZoomResponseValid(3L, 3L, 6L, 7L))
        assertFalse(CameraLensZoomHelper.isZoomResponseValid(0L, 0L, 1L, 1L))

        assertTrue(CameraLensZoomHelper.shouldAcceptZoomEvent(4L, 4L))
        assertFalse(CameraLensZoomHelper.shouldAcceptZoomEvent(3L, 4L))
        assertFalse(CameraLensZoomHelper.shouldAcceptZoomEvent(0L, 0L))
    }

    @Test
    fun formatDeviceModelAndZoomRangeProduceCleanStrings() {
        assertEquals("vivo V2324A", CameraLensZoomHelper.formatDeviceModel("vivo", "V2324A"))
        assertEquals("Google Pixel 9 Pro", CameraLensZoomHelper.formatDeviceModel("Google", "Pixel 9 Pro"))
        assertEquals("Samsung SM-S928B", CameraLensZoomHelper.formatDeviceModel("Samsung", "Samsung SM-S928B"))
        assertEquals("Android", CameraLensZoomHelper.formatDeviceModel("", ""))
        assertEquals("0.5x-10.0x", CameraLensZoomHelper.formatZoomRange(0.5f, 10.0f))
        assertEquals("", CameraLensZoomHelper.formatZoomRange(2.0f, 0.5f))
    }
}
