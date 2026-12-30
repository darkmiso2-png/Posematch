package app.pozy.posematch

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

class HeavyModelDownloaderTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    private fun sha256Hex(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    @Test
    fun constantsMatchPinnedHeavyManifest() {
        assertEquals(
            "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
            HeavyModelDownloader.HEAVY_MODEL_SHA256
        )
        assertEquals(40_000_000L, HeavyModelDownloader.MAX_BYTES)
    }

    @Test
    fun isAllowedModelUrlAllowsOnlyGoogleStorageHttpsMediapipeModels() {
        assertTrue(HeavyModelDownloader.isAllowedModelUrl(HeavyModelDownloader.HEAVY_MODEL_URL))
        assertTrue(
            HeavyModelDownloader.isAllowedModelUrl(
                "https://storage.googleapis.com:443/mediapipe-models/pose_landmarker/test.task"
            )
        )

        val rejected = listOf(
            null,
            "",
            "http://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy.task",
            "https://evil.example.com/mediapipe-models/pose_landmarker_heavy.task",
            "https://storage.googleapis.com.evil.com/mediapipe-models/pose_landmarker_heavy.task",
            "https://storage.googleapis.com/other-bucket/pose_landmarker_heavy.task",
            "https://storage.googleapis.com/mediapipe-models/../other/pose_landmarker_heavy.task",
            "https://storage.googleapis.com/mediapipe-models/%2e%2e/other/pose.task",
            "https://user:pass@storage.googleapis.com/mediapipe-models/pose.task",
            "https://storage.googleapis.com:8443/mediapipe-models/pose.task"
        )
        for (url in rejected) {
            assertFalse("Expected URL rejected: $url", HeavyModelDownloader.isAllowedModelUrl(url))
        }
    }

    @Test
    fun downloadStreamToAtomicFileCommitsValidPayloadAndRemovesPart() {
        val payload = "pozy-heavy-model-payload-1234567890".toByteArray(Charsets.UTF_8)
        val expectedSha = sha256Hex(payload)
        val target = File(tempFolder.root, "models/pose_landmarker_heavy.task")
        val part = File(tempFolder.root, "models/pose_landmarker_heavy.task.part")

        val result = HeavyModelDownloader.downloadStreamToAtomicFile(
            input = ByteArrayInputStream(payload),
            targetFile = target,
            expectedSha256 = expectedSha,
            maxBytes = 1024L
        )

        assertTrue(result.ok)
        assertEquals(payload.size.toLong(), result.bytes)
        assertNull(result.error)
        assertTrue(target.isFile)
        assertFalse(part.exists())
        assertArrayEquals(payload, target.readBytes())
    }

    @Test
    fun downloadStreamToAtomicFileRejectsSha256MismatchAndDeletesPart() {
        val payload = "corrupted-model-bytes".toByteArray(Charsets.UTF_8)
        val target = File(tempFolder.root, "models/pose_landmarker_heavy.task")
        val part = File(tempFolder.root, "models/pose_landmarker_heavy.task.part")

        val result = HeavyModelDownloader.downloadStreamToAtomicFile(
            input = ByteArrayInputStream(payload),
            targetFile = target,
            expectedSha256 = HeavyModelDownloader.HEAVY_MODEL_SHA256,
            maxBytes = 1024L
        )

        assertFalse(result.ok)
        assertEquals("sha256_mismatch", result.error)
        assertFalse(target.exists())
        assertFalse(part.exists())
    }

    @Test
    fun downloadStreamToAtomicFileEnforcesMaxBytesLimitAndDeletesPart() {
        val oversized = ByteArray(2048) { (it % 251).toByte() }
        val target = File(tempFolder.root, "models/pose_landmarker_heavy.task")
        val part = File(tempFolder.root, "models/pose_landmarker_heavy.task.part")

        val result = HeavyModelDownloader.downloadStreamToAtomicFile(
            input = ByteArrayInputStream(oversized),
            targetFile = target,
            expectedSha256 = sha256Hex(oversized),
            maxBytes = 1024L
        )

        assertFalse(result.ok)
        assertEquals("max_bytes_exceeded", result.error)
        assertFalse(target.exists())
        assertFalse(part.exists())
    }

    @Test
    fun singleFlightPreventsDuplicateOverlappingDownloads() {
        val flag = AtomicBoolean(false)
        assertTrue(HeavyModelDownloader.tryAcquireSingleFlight(flag))
        assertFalse(HeavyModelDownloader.tryAcquireSingleFlight(flag))
        flag.set(false)
        assertTrue(HeavyModelDownloader.tryAcquireSingleFlight(flag))
    }

    @Test
    fun wifiPrefetchPolicyCoversAllStates() {
        val ready = HeavyModelDownloader.evaluateWifiPrefetchPolicy(
            alreadyReady = true,
            alreadyDownloading = false,
            hasPermission = true,
            isUnmeteredWifi = false
        )
        assertFalse(ready.started)
        assertTrue(ready.alreadyReady)
        assertNull(ready.skippedReason)

        val downloading = HeavyModelDownloader.evaluateWifiPrefetchPolicy(
            alreadyReady = false,
            alreadyDownloading = true,
            hasPermission = true,
            isUnmeteredWifi = true
        )
        assertFalse(downloading.started)
        assertFalse(downloading.alreadyReady)
        assertEquals("already_downloading", downloading.skippedReason)

        val noPerm = HeavyModelDownloader.evaluateWifiPrefetchPolicy(
            alreadyReady = false,
            alreadyDownloading = false,
            hasPermission = false,
            isUnmeteredWifi = true
        )
        assertFalse(noPerm.started)
        assertEquals("no_permission", noPerm.skippedReason)

        val metered = HeavyModelDownloader.evaluateWifiPrefetchPolicy(
            alreadyReady = false,
            alreadyDownloading = false,
            hasPermission = true,
            isUnmeteredWifi = false
        )
        assertFalse(metered.started)
        assertEquals("metered_or_no_wifi", metered.skippedReason)

        val allowed = HeavyModelDownloader.evaluateWifiPrefetchPolicy(
            alreadyReady = false,
            alreadyDownloading = false,
            hasPermission = true,
            isUnmeteredWifi = true
        )
        assertTrue(allowed.started)
        assertFalse(allowed.alreadyReady)
        assertNull(allowed.skippedReason)
    }
}
