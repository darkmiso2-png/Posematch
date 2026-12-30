package app.pozy.posematch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MlDelegateGuardTest {

    @Test
    fun cleanStartSelectsGpuWithBracketing() {
        val decision = MlDelegateGuard.evaluateDecision(
            probeInFlight = false,
            gpuDisabledPermanent = false,
            storedVersion = null,
            currentVersion = "1.0+1",
            glRenderer = "Adreno (TM) 740"
        )
        assertEquals(MlDelegateGuard.DELEGATE_GPU, decision.delegate)
        assertNull(decision.fallbackReason)
        assertTrue(decision.shouldBracketGpu)
    }

    @Test
    fun previousCrashDuringProbeTriggersCrashGuardCpuFallback() {
        val decision = MlDelegateGuard.evaluateDecision(
            probeInFlight = true,
            gpuDisabledPermanent = false,
            storedVersion = "1.0+1",
            currentVersion = "1.0+1",
            glRenderer = "Mali-G78"
        )
        assertEquals(MlDelegateGuard.DELEGATE_CPU, decision.delegate)
        assertEquals(MlDelegateGuard.REASON_CRASH_GUARD, decision.fallbackReason)
        assertFalse(decision.shouldBracketGpu)
    }

    @Test
    fun cachedPermanentDisableRemainsCpuOnSameVersion() {
        val decision = MlDelegateGuard.evaluateDecision(
            probeInFlight = false,
            gpuDisabledPermanent = true,
            storedVersion = "1.0+1",
            currentVersion = "1.0+1",
            glRenderer = "Adreno (TM) 740"
        )
        assertEquals(MlDelegateGuard.DELEGATE_CPU, decision.delegate)
        assertEquals(MlDelegateGuard.REASON_CACHED_DISABLED, decision.fallbackReason)
        assertFalse(decision.shouldBracketGpu)
    }

    @Test
    fun appVersionUpgradeResetsPermanentDisableAndProbeFlag() {
        val decision = MlDelegateGuard.evaluateDecision(
            probeInFlight = true,
            gpuDisabledPermanent = true,
            storedVersion = "1.0+1",
            currentVersion = "1.1+2",
            glRenderer = "Adreno (TM) 740"
        )
        assertEquals(MlDelegateGuard.DELEGATE_GPU, decision.delegate)
        assertNull(decision.fallbackReason)
        assertTrue(decision.shouldBracketGpu)
    }

    @Test
    fun gpuBlocklistForcesCpuAcrossKnownLegacyRenderers() {
        val blocked = listOf(
            "PowerVR Rogue GE8320",
            "Mali-T880",
            "Mali-T720",
            "Mali-T628",
            "Mali-400 MP",
            "Mali-450 MP",
            "Adreno (TM) 306",
            "Adreno (TM) 405",
            "Adreno 505",
            "Adreno (TM) 506",
            "Vivante GC7000",
            "Android Emulator OpenGL ES Translator (SwiftShader)",
            "llvmpipe (LLVM 15.0.0)"
        )
        for (renderer in blocked) {
            assertTrue("Expected blocklisted: $renderer", MlDelegateGuard.isBlocklistedRenderer(renderer))
            val decision = MlDelegateGuard.evaluateDecision(
                probeInFlight = false,
                gpuDisabledPermanent = false,
                storedVersion = "1.0+1",
                currentVersion = "2.0+5",
                glRenderer = renderer
            )
            assertEquals("Expected CPU for $renderer", MlDelegateGuard.DELEGATE_CPU, decision.delegate)
            assertEquals(MlDelegateGuard.REASON_GPU_BLOCKLIST, decision.fallbackReason)
            assertFalse(decision.shouldBracketGpu)
        }
    }

    @Test
    fun modernRenderersAreNotBlocklisted() {
        val allowed = listOf(
            "Adreno (TM) 740",
            "Adreno (TM) 650",
            "Mali-G78",
            "Mali-G715",
            "Immortalis-G715",
            null,
            ""
        )
        for (renderer in allowed) {
            assertFalse("Unexpectedly blocklisted: $renderer", MlDelegateGuard.isBlocklistedRenderer(renderer))
            val decision = MlDelegateGuard.evaluateDecision(
                probeInFlight = false,
                gpuDisabledPermanent = false,
                storedVersion = "1.0+1",
                currentVersion = "1.0+1",
                glRenderer = renderer
            )
            assertEquals(MlDelegateGuard.DELEGATE_GPU, decision.delegate)
            assertTrue(decision.shouldBracketGpu)
        }
    }
}
