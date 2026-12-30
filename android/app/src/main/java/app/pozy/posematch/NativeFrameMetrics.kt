package app.pozy.posematch

import com.getcapacitor.JSObject
import org.json.JSONObject
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

class NativeFrameMetrics {

    data class LightMetricsData(
        val globalLuma: Double,
        val faceLuma: Double?,
        val torsoLuma: Double?,
        val backgroundLuma: Double?,
        val faceClipRatio: Double,
        val figureBgContrast: Double?,
        val hasFace: Boolean,
        val hasTorso: Boolean
    ) {
        fun toJSObject(): JSObject = JSObject()
            .put("globalLuma", globalLuma)
            .put("faceLuma", faceLuma ?: JSONObject.NULL)
            .put("torsoLuma", torsoLuma ?: JSONObject.NULL)
            .put("backgroundLuma", backgroundLuma ?: JSONObject.NULL)
            .put("faceClipRatio", faceClipRatio)
            .put("figureBgContrast", figureBgContrast ?: JSONObject.NULL)
            .put("hasFace", hasFace)
            .put("hasTorso", hasTorso)
    }

    data class SharpnessMetricsData(
        val valid: Boolean,
        val variance: Double,
        val sampleCount: Int,
        val usedRoi: Boolean
    ) {
        fun toJSObject(): JSObject = JSObject()
            .put("valid", valid)
            .put("variance", variance)
            .put("sampleCount", sampleCount)
            .put("usedRoi", usedRoi)
    }

    companion object {
        const val LIGHT_GRID_SIZE = 64
        const val SHARPNESS_GRID_SIZE = 96
        private const val JOINT_VISIBILITY_THRESHOLD = 0.35f
        private const val FACE_CLIP_PIXEL_THRESHOLD = 245.0
        private const val MIN_BG_SAMPLES = 32
        private const val MIN_RING_SAMPLES = 16

        fun normalizeRotation(rotationDegrees: Int): Int {
            val norm = ((rotationDegrees % 360) + 360) % 360
            return when (norm) {
                90, 180, 270 -> norm
                else -> 0
            }
        }

        fun uprightDimensions(rawW: Int, rawH: Int, rotationDegrees: Int): Pair<Int, Int> {
            val rot = normalizeRotation(rotationDegrees)
            return if (rot == 90 || rot == 270) Pair(rawH, rawW) else Pair(rawW, rawH)
        }

        fun mapUprightToRaw(
            ux: Int,
            uy: Int,
            rawW: Int,
            rawH: Int,
            rotationDegrees: Int
        ): Pair<Int, Int> = when (normalizeRotation(rotationDegrees)) {
            90 -> Pair(uy, rawH - 1 - ux)
            180 -> Pair(rawW - 1 - ux, rawH - 1 - uy)
            270 -> Pair(rawW - 1 - uy, ux)
            else -> Pair(ux, uy)
        }

        fun sampleLightFromRgbaBytes(
            rgba: ByteArray,
            rawW: Int,
            rawH: Int,
            rotationDegrees: Int,
            landmarksFlat: FloatArray? = null
        ): LightMetricsData {
            if (rawW <= 0 || rawH <= 0 || rgba.size < rawW * rawH * 4) {
                return LightMetricsData(0.0, null, null, null, 0.0, null, false, false)
            }
            val metrics = NativeFrameMetrics()
            return metrics.computeLightMetrics(
                ByteBuffer.wrap(rgba),
                rawW,
                rawH,
                rotationDegrees,
                landmarksFlat
            )
        }

        fun sampleSharpnessFromRgbaBytes(
            rgba: ByteArray,
            rawW: Int,
            rawH: Int,
            rotationDegrees: Int,
            landmarksFlat: FloatArray? = null
        ): SharpnessMetricsData {
            if (rawW <= 0 || rawH <= 0 || rgba.size < rawW * rawH * 4) {
                return SharpnessMetricsData(false, 0.0, 0, false)
            }
            val metrics = NativeFrameMetrics()
            return metrics.computeSharpnessMetrics(
                ByteBuffer.wrap(rgba),
                rawW,
                rawH,
                rotationDegrees,
                landmarksFlat
            )
        }
    }

    private val lightLumaGrid = DoubleArray(LIGHT_GRID_SIZE * LIGHT_GRID_SIZE)
    private val sharpnessLumaGrid = IntArray(SHARPNESS_GRID_SIZE * SHARPNESS_GRID_SIZE)
    private var preparedLightValid = false
    private var preparedSharpW = 0
    private var preparedSharpH = 0

    // [fx0, fy0, fx1, fy1, tx0, ty0, tx1, ty1, sx0, sy0, sx1, sy1]
    private val boxScratch = IntArray(12)
    private val regionFlags = BooleanArray(3)
    private val roiScratch = IntArray(4)
    private val regionBounds = DoubleArray(15)

    fun prepareLightGrid(rgba: ByteBuffer, rawW: Int, rawH: Int, rotationDegrees: Int): Boolean {
        if (rawW <= 0 || rawH <= 0 || rgba.remaining() < rawW * rawH * 4) {
            preparedLightValid = false
            return false
        }
        val rot = normalizeRotation(rotationDegrees)
        val upW = if (rot == 90 || rot == 270) rawH else rawW
        val upH = if (rot == 90 || rot == 270) rawW else rawH
        val basePos = rgba.position()
        val rowStride = rawW * 4

        for (gy in 0 until LIGHT_GRID_SIZE) {
            val uy = (((gy * 2 + 1) * upH) / (LIGHT_GRID_SIZE * 2)).coerceIn(0, upH - 1)
            val dstRow = gy * LIGHT_GRID_SIZE
            for (gx in 0 until LIGHT_GRID_SIZE) {
                val ux = (((gx * 2 + 1) * upW) / (LIGHT_GRID_SIZE * 2)).coerceIn(0, upW - 1)
                val off = basePos + rawPixelOffset(ux, uy, rawW, rawH, rot, rowStride)
                val r = rgba.get(off).toInt() and 0xFF
                val g = rgba.get(off + 1).toInt() and 0xFF
                val b = rgba.get(off + 2).toInt() and 0xFF
                lightLumaGrid[dstRow + gx] = 0.299 * r + 0.587 * g + 0.114 * b
            }
        }
        preparedLightValid = true
        return true
    }

    fun computeLightMetrics(
        rgba: ByteBuffer,
        rawW: Int,
        rawH: Int,
        rotationDegrees: Int,
        landmarksFlat: FloatArray? = null
    ): LightMetricsData {
        if (!prepareLightGrid(rgba, rawW, rawH, rotationDegrees)) {
            return LightMetricsData(0.0, null, null, null, 0.0, null, false, false)
        }
        return computeLightFromPreparedGrid(landmarksFlat)
    }

    fun computeLightFromPreparedGrid(landmarksFlat: FloatArray?): LightMetricsData {
        if (!preparedLightValid) {
            return LightMetricsData(0.0, null, null, null, 0.0, null, false, false)
        }
        val w = LIGHT_GRID_SIZE
        val h = LIGHT_GRID_SIZE
        extractLightRegions(landmarksFlat, w, h)
        val hasFaceBox = regionFlags[0]
        val hasTorsoBox = regionFlags[1]
        val hasSubjectBox = regionFlags[2]
        val ringX = max(1, floor(w * 0.12).toInt())
        val ringY = max(1, floor(h * 0.12).toInt())

        var totalLuma = 0.0
        var faceSum = 0.0
        var faceCount = 0
        var faceClipCount = 0
        var torsoSum = 0.0
        var torsoCount = 0
        var bgSum = 0.0
        var bgCount = 0
        var ringSum = 0.0
        var ringCount = 0

        for (y in 0 until h) {
            val row = y * w
            for (x in 0 until w) {
                val luma = lightLumaGrid[row + x]
                val onFace = hasFaceBox &&
                    x >= boxScratch[0] && x <= boxScratch[2] &&
                    y >= boxScratch[1] && y <= boxScratch[3]
                val onTorso = hasTorsoBox &&
                    x >= boxScratch[4] && x <= boxScratch[6] &&
                    y >= boxScratch[5] && y <= boxScratch[7]
                val onSubject = hasSubjectBox &&
                    x >= boxScratch[8] && x <= boxScratch[10] &&
                    y >= boxScratch[9] && y <= boxScratch[11]
                val bgOk = hasSubjectBox && !onSubject
                val inRing = x < ringX || x >= w - ringX || y < ringY
                val ringOk = hasSubjectBox && !onFace && !onTorso && inRing

                totalLuma += luma
                if (onFace) {
                    faceSum += luma
                    faceCount += 1
                    if (luma >= FACE_CLIP_PIXEL_THRESHOLD) faceClipCount += 1
                }
                if (onTorso) {
                    torsoSum += luma
                    torsoCount += 1
                }
                if (bgOk) {
                    bgSum += luma
                    bgCount += 1
                }
                if (ringOk) {
                    ringSum += luma
                    ringCount += 1
                }
            }
        }

        val faceLuma = if (faceCount > 0) faceSum / faceCount else null
        val torsoLuma = if (torsoCount > 0) torsoSum / torsoCount else null
        val bgLuma = when {
            bgCount >= MIN_BG_SAMPLES -> bgSum / bgCount
            ringCount >= MIN_RING_SAMPLES -> ringSum / ringCount
            else -> null
        }
        val contrast = if (torsoLuma != null && bgLuma != null) abs(torsoLuma - bgLuma) else null

        return LightMetricsData(
            globalLuma = totalLuma / (w * h),
            faceLuma = faceLuma,
            torsoLuma = torsoLuma,
            backgroundLuma = bgLuma,
            faceClipRatio = if (faceCount > 0) faceClipCount.toDouble() / faceCount else 0.0,
            figureBgContrast = contrast,
            hasFace = faceCount > 0,
            hasTorso = torsoCount > 0
        )
    }

    fun prepareSharpnessGrid(rgba: ByteBuffer, rawW: Int, rawH: Int, rotationDegrees: Int): Boolean {
        if (rawW <= 0 || rawH <= 0 || rgba.remaining() < rawW * rawH * 4) {
            preparedSharpW = 0
            preparedSharpH = 0
            return false
        }
        val rot = normalizeRotation(rotationDegrees)
        val upW = if (rot == 90 || rot == 270) rawH else rawW
        val upH = if (rot == 90 || rot == 270) rawW else rawH
        if (upW < 3 || upH < 3) {
            preparedSharpW = 0
            preparedSharpH = 0
            return false
        }
        val gridW = min(SHARPNESS_GRID_SIZE, upW)
        val gridH = min(SHARPNESS_GRID_SIZE, upH)
        val basePos = rgba.position()
        val rowStride = rawW * 4

        for (gy in 0 until gridH) {
            val uy0 = (gy * upH) / gridH
            val uy1 = min(upH, max(uy0 + 1, ((gy + 1) * upH) / gridH))
            val stepY = max(1, (uy1 - uy0) / 8)
            val dstRow = gy * gridW
            for (gx in 0 until gridW) {
                val ux0 = (gx * upW) / gridW
                val ux1 = min(upW, max(ux0 + 1, ((gx + 1) * upW) / gridW))
                val stepX = max(1, (ux1 - ux0) / 8)
                var sum = 0
                var count = 0
                var uy = uy0
                while (uy < uy1) {
                    var ux = ux0
                    while (ux < ux1) {
                        val off = basePos + rawPixelOffset(ux, uy, rawW, rawH, rot, rowStride)
                        val r = rgba.get(off).toInt() and 0xFF
                        val g = rgba.get(off + 1).toInt() and 0xFF
                        val b = rgba.get(off + 2).toInt() and 0xFF
                        sum += (77 * r + 150 * g + 29 * b) shr 8
                        count += 1
                        ux += stepX
                    }
                    uy += stepY
                }
                sharpnessLumaGrid[dstRow + gx] = if (count > 0) sum / count else 0
            }
        }
        preparedSharpW = gridW
        preparedSharpH = gridH
        return true
    }

    fun computeSharpnessMetrics(
        rgba: ByteBuffer,
        rawW: Int,
        rawH: Int,
        rotationDegrees: Int,
        landmarksFlat: FloatArray? = null
    ): SharpnessMetricsData {
        if (!prepareSharpnessGrid(rgba, rawW, rawH, rotationDegrees)) {
            return SharpnessMetricsData(false, 0.0, 0, false)
        }
        return computeSharpnessFromPreparedGrid(landmarksFlat)
    }

    fun computeSharpnessFromPreparedGrid(landmarksFlat: FloatArray?): SharpnessMetricsData {
        val w = preparedSharpW
        val h = preparedSharpH
        if (w < 3 || h < 3) return SharpnessMetricsData(false, 0.0, 0, false)

        val usedRoi = extractFocusRoi(landmarksFlat, w, h)
        val x0 = if (usedRoi) roiScratch[0] else 1
        val y0 = if (usedRoi) roiScratch[1] else 1
        val x1 = if (usedRoi) roiScratch[2] else w - 2
        val y1 = if (usedRoi) roiScratch[3] else h - 2

        var sum = 0.0
        var sumSq = 0.0
        var count = 0
        for (y in y0..y1) {
            val row = y * w
            for (x in x0..x1) {
                val idx = row + x
                val lap = sharpnessLumaGrid[idx - w] +
                    sharpnessLumaGrid[idx + w] +
                    sharpnessLumaGrid[idx - 1] +
                    sharpnessLumaGrid[idx + 1] -
                    4 * sharpnessLumaGrid[idx]
                val lapD = lap.toDouble()
                sum += lapD
                sumSq += lapD * lapD
                count += 1
            }
        }
        if (count <= 0) return SharpnessMetricsData(false, 0.0, 0, false)
        val mean = sum / count
        val variance = max(0.0, sumSq / count - mean * mean)
        return if (variance.isFinite()) {
            SharpnessMetricsData(true, variance, count, usedRoi)
        } else {
            SharpnessMetricsData(false, 0.0, 0, false)
        }
    }

    private fun rawPixelOffset(
        ux: Int,
        uy: Int,
        rawW: Int,
        rawH: Int,
        normRot: Int,
        rowStride: Int
    ): Int {
        val rx: Int
        val ry: Int
        when (normRot) {
            90 -> {
                rx = uy
                ry = rawH - 1 - ux
            }
            180 -> {
                rx = rawW - 1 - ux
                ry = rawH - 1 - uy
            }
            270 -> {
                rx = rawW - 1 - uy
                ry = ux
            }
            else -> {
                rx = ux
                ry = uy
            }
        }
        return ry * rowStride + rx * 4
    }

    private fun isVisiblePoint(lms: FloatArray, id: Int): Boolean {
        val off = id * 4
        if (off + 3 >= lms.size) return false
        val x = lms[off]
        val y = lms[off + 1]
        val vis = lms[off + 3]
        if (!x.isFinite() || !y.isFinite() || !vis.isFinite()) return false
        if (x < -0.05f || x > 1.05f || y < -0.05f || y > 1.05f) return false
        return vis >= JOINT_VISIBILITY_THRESHOLD
    }

    private fun extractLightRegions(lms: FloatArray?, w: Int, h: Int) {
        regionFlags[0] = false
        regionFlags[1] = false
        regionFlags[2] = false
        if (lms == null || lms.size < 4) return

        val r = regionBounds
        r[0] = 1.0; r[1] = 1.0; r[2] = 0.0; r[3] = 0.0; r[4] = 0.0
        r[5] = 1.0; r[6] = 1.0; r[7] = 0.0; r[8] = 0.0; r[9] = 0.0
        r[10] = 1.0; r[11] = 1.0; r[12] = 0.0; r[13] = 0.0; r[14] = 0.0

        val numPts = min(lms.size / 4, 29)
        for (id in 0 until numPts) {
            if (id in 17..22 || !isVisiblePoint(lms, id)) continue
            val px = lms[id * 4].toDouble()
            val py = lms[id * 4 + 1].toDouble()
            if (id <= 10) growBounds(0, px, py)
            if (id == 11 || id == 12 || id == 23 || id == 24) growBounds(5, px, py)
            growBounds(10, px, py)
        }

        val hasS = isVisiblePoint(lms, 11) && isVisiblePoint(lms, 12)
        val sLx = if (hasS) lms[11 * 4].toDouble() else 0.0
        val sLy = if (hasS) lms[11 * 4 + 1].toDouble() else 0.0
        val sRx = if (hasS) lms[12 * 4].toDouble() else 0.0
        val sRy = if (hasS) lms[12 * 4 + 1].toDouble() else 0.0
        val pad = if (hasS) (hypot(sLx - sRx, sLy - sRy) * 0.32).coerceIn(0.04, 0.16) else 0.06

        if (r[4] > 0.0) {
            val fCx = (r[0] + r[2]) * 0.5
            val fCy = (r[1] + r[3]) * 0.5
            val fHw = max((r[2] - r[0]) * 0.5 + 0.015, pad)
            val fHh = max((r[3] - r[1]) * 0.5 + 0.02, pad * 1.15)
            regionFlags[0] = writeBox(0, fCx - fHw, fCy - fHh, fCx + fHw, fCy + fHh, w, h)
            growBounds(10, fCx - fHw, fCy - fHh)
            growBounds(10, fCx + fHw, fCy + fHh)
        }

        val hasTorso = r[9] >= 3.0 || hasS
        if (hasTorso) {
            val tx0 = if (r[9] >= 3.0) r[5] else min(sLx, sRx)
            val tx1 = if (r[9] >= 3.0) r[7] else max(sLx, sRx)
            val ty0 = if (r[9] >= 3.0) r[6] else (sLy + sRy) * 0.5
            val ty1 = if (r[9] >= 3.0) r[8] else min(1.0, ty0 + max(0.12, (tx1 - tx0) * 0.9))
            val ins = (tx1 - tx0) * 0.1
            regionFlags[1] = writeBox(4, tx0 + ins, ty0, tx1 - ins, ty1, w, h)
        }

        if (r[14] > 0.0) {
            regionFlags[2] = writeBox(8, r[10] - 0.06, r[11] - 0.04, r[12] + 0.06, r[13] + 0.04, w, h)
        }
    }

    private fun growBounds(offset: Int, x: Double, y: Double) {
        val r = regionBounds
        if (x < r[offset]) r[offset] = x
        if (y < r[offset + 1]) r[offset + 1] = y
        if (x > r[offset + 2]) r[offset + 2] = x
        if (y > r[offset + 3]) r[offset + 3] = y
        r[offset + 4] += 1.0
    }

    private fun writeBox(
        dstOffset: Int,
        x0: Double,
        y0: Double,
        x1: Double,
        y1: Double,
        w: Int,
        h: Int
    ): Boolean {
        val px0 = floor(x0 * w).toInt().coerceIn(0, w - 1)
        val py0 = floor(y0 * h).toInt().coerceIn(0, h - 1)
        val px1 = (ceil(x1 * w).toInt() - 1).coerceIn(0, w - 1)
        val py1 = (ceil(y1 * h).toInt() - 1).coerceIn(0, h - 1)
        if (px1 < px0 || py1 < py0) return false
        boxScratch[dstOffset] = px0
        boxScratch[dstOffset + 1] = py0
        boxScratch[dstOffset + 2] = px1
        boxScratch[dstOffset + 3] = py1
        return true
    }

    private fun extractFocusRoi(lms: FloatArray?, w: Int, h: Int): Boolean {
        if (lms == null || lms.size < 4) return false
        var minX = Double.POSITIVE_INFINITY
        var minY = Double.POSITIVE_INFINITY
        var maxX = Double.NEGATIVE_INFINITY
        var maxY = Double.NEGATIVE_INFINITY
        var count = 0
        val limit = min(lms.size / 4, 25)
        for (i in 0 until limit) {
            if (i in 13..22) continue
            val off = i * 4
            val x = lms[off]
            val y = lms[off + 1]
            val vis = lms[off + 3]
            if (!x.isFinite() || !y.isFinite() || !vis.isFinite() || vis < JOINT_VISIBILITY_THRESHOLD) {
                continue
            }
            if (abs(x - 0.5f) > 0.55f || abs(y - 0.5f) > 0.55f) continue
            if (x < minX) minX = x.toDouble()
            if (y < minY) minY = y.toDouble()
            if (x > maxX) maxX = x.toDouble()
            if (y > maxY) maxY = y.toDouble()
            count += 1
        }
        if (count == 0) return false
        val x0 = floor((minX - 0.06) * w).toInt().coerceIn(1, w - 2)
        val y0 = floor((minY - 0.06) * h).toInt().coerceIn(1, h - 2)
        val x1 = (ceil((maxX + 0.06) * w).toInt() - 1).coerceIn(1, w - 2)
        val y1 = (ceil((maxY + 0.06) * h).toInt() - 1).coerceIn(1, h - 2)
        if (x1 - x0 + 1 < 4 || y1 - y0 + 1 < 4) return false
        roiScratch[0] = x0
        roiScratch[1] = y0
        roiScratch[2] = x1
        roiScratch[3] = y1
        return true
    }
}
