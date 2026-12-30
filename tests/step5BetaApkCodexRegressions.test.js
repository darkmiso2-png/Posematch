/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FORBIDDEN_PERMS,
  REQUIRED_DEX_PLUGINS,
  REQUIRED_DEX_RUNTIME_CLASSES,
  checkElf16KbAlignment,
  verifyApksignerOutput
} from "../scripts/verify-apk-release.mjs";
import { computeAvailableLensSteps } from "../src/core/cameraLensLogic.js";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import {
  appendDiagnosticError,
  formatDiagnosticsReport,
  toSafeNativeErrorCode
} from "../src/core/diagnosticsLogic.js";
import { t } from "../src/core/i18n.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { getCapacitorGlobal, setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import * as clipboardService from "../src/services/clipboardService.js";
import { collectDiagnosticsSnapshot } from "../src/services/diagnosticsService.js";
import { createNativeCameraSessionAdapter } from "../src/services/nativeCameraSessionAdapter.js";
import {
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraController } from "../src/ui/cameraController.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installNativeCameraBridgeMock } from "./helpers/nativeCameraBridgeMock.js";
import {
  clickEl,
  fireEv,
  makeCamActions,
  makeSettingsActions,
  makeWave2Pose,
  qAll,
  qEl,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";

const flushMicro = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

afterEach(() => {
  registerNativeCameraBackend(null);
  setActiveCameraAdapter(null);
  setCapacitorGlobalForTest(undefined);
  clearActivePose();
  clearShots();
  updateSettings({ ...DEFAULT_SETTINGS });
  updateRuntime({ cameraReady: false, cameraError: null, holdMs: 0, shutterCooldownMs: 0 });
  navigateTo("hub");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Pozy Beta v1.5 — Codex Sterile Review Regressions (P1-1..P1-6, P2-1..P2-7)", () => {
  it("P1-1 & P2-1: blocks shutter/timer during pending zoom and ignores late same-epoch zoomStateChanged", async () => {
    setupWave2Dom();
    const mock = installNativeCameraBridgeMock({
      zoomState: { zoomRatio: 1, minZoomRatio: 0.5, maxZoomRatio: 10 }
    });
    const adapter = createNativeCameraSessionAdapter();
    const root = document.createElement("section");
    root.id = "screen-camera";
    document.body.appendChild(root);
    const camScreen = createCameraScreen(root, makeCamActions());
    const controller = createCameraController(camScreen, { cameraAdapter: adapter });

    setActiveReference(makeWave2Pose());
    navigateTo("camera");
    updateSettings({ defaultCamera: "rear", captureMode: "manual", timer: 0 });
    controller.activate();
    await flushMicro();

    /** @type {(v: any) => void} */
    let resolveZoom = () => {};
    mock.cameraPlugin.setZoomRatio.mockImplementationOnce(
      () => new Promise((res) => void (resolveZoom = res))
    );

    const btn2x = qAll(root, ".cam-lens-btn").find((b) => b.textContent === "2x");
    btn2x?.click();
    await flushMicro();

    // Shutter must be blocked while zoom is pending
    await controller.takeManualShot();
    expect(mock.cameraPlugin.captureShot).not.toHaveBeenCalled();

    // Intermediate zoomStateChanged while 2x is pending must be ignored
    mock.emitZoomState({
      zoomRatio: 0.5,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      bindEpoch: 1,
      zoomSeq: 1
    });

    resolveZoom({
      ok: true,
      zoomRatio: 2,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      bindEpoch: 1,
      zoomSeq: 2,
      zoomEpoch: 3
    });
    await flushMicro();
    expect(adapter.getZoomState?.()?.zoomRatio).toBe(2);

    // Late same-epoch event with older zoomSeq must NOT revert confirmed 2x to 0.5x
    mock.emitZoomState({
      zoomRatio: 0.5,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      bindEpoch: 1,
      zoomSeq: 1
    });
    await flushMicro();
    expect(adapter.getZoomState?.()?.zoomRatio).toBe(2);
    expect(btn2x?.getAttribute("aria-pressed")).toBe("true");

    // Once zoom settles, shutter works again
    await controller.takeManualShot();
    expect(mock.cameraPlugin.captureShot).toHaveBeenCalledTimes(1);

    controller.deactivate();
    adapter.dispose();
  });

  it("P1-2: invalidates pre-zoom telemetry packets and filters stale zoomEpoch frames", async () => {
    const mock = installNativeCameraBridgeMock({
      zoomState: { zoomRatio: 1, minZoomRatio: 0.5, maxZoomRatio: 10 }
    });
    const adapter = createNativeCameraSessionAdapter();
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();

    // Emit 1x telemetry frame before zoom switch (not yet read by UI)
    mock.emitTelemetry({ frameId: 10, zoomEpoch: 1 });

    // Switch zoom to 2x with zoomEpoch=3 -> pre-zoom pkt MUST be invalidated
    mock.cameraPlugin.setZoomRatio.mockResolvedValueOnce({
      ok: true,
      zoomRatio: 2,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      bindEpoch: 1,
      zoomSeq: 1,
      zoomEpoch: 3
    });
    await adapter.setZoomRatio?.(2);

    const afterZoom = adapter.readTelemetryFrame({
      ref: null,
      now: 1000,
      activeModel: "pose",
      engineProfile: "basic",
      facingMode: "environment",
      videoAspect: 0.75
    });
    expect(afterZoom.fresh).toBe(false);

    // Late 1x frame with old zoomEpoch=1 must be dropped
    mock.emitTelemetry({ frameId: 11, zoomEpoch: 1 });
    const afterStale = adapter.readTelemetryFrame({
      ref: null,
      now: 1020,
      activeModel: "pose",
      engineProfile: "basic",
      facingMode: "environment",
      videoAspect: 0.75
    });
    expect(afterStale.fresh).toBe(false);

    // Fresh post-zoom frame with zoomEpoch=3 is accepted
    mock.emitTelemetry({ frameId: 12, zoomEpoch: 3 });
    const afterFresh = adapter.readTelemetryFrame({
      ref: null,
      now: 1040,
      activeModel: "pose",
      engineProfile: "basic",
      facingMode: "environment",
      videoAspect: 0.75
    });
    expect(afterFresh.fresh).toBe(true);
    adapter.dispose();
  });

  it("P1-3: cancelling burst mid-capture keeps zoom locked until in-flight takeShot settles", async () => {
    setupWave2Dom();
    const mock = installNativeCameraBridgeMock({
      zoomState: { zoomRatio: 1, minZoomRatio: 0.5, maxZoomRatio: 10 }
    });
    const adapter = createNativeCameraSessionAdapter();
    const root = document.createElement("section");
    root.id = "screen-camera";
    document.body.appendChild(root);
    const camScreen = createCameraScreen(root, makeCamActions());
    const controller = createCameraController(camScreen, { cameraAdapter: adapter });

    setActiveReference(makeWave2Pose());
    navigateTo("camera");
    updateSettings({ defaultCamera: "rear", captureMode: "burst", timer: 0 });
    controller.activate();
    await flushMicro();

    /** @type {(v: any) => void} */
    let resolveBurstShot = () => {};
    mock.cameraPlugin.captureShot.mockImplementationOnce(
      () => new Promise((res) => void (resolveBurstShot = res))
    );

    const burstPromise = controller.takeManualShot();
    await flushMicro();

    // Simulate swipe to next pose cancelling burst while frame 1 JPEG is still in-flight
    controller.onSeriesPoseStep();
    await flushMicro();

    const btn2x = qAll(root, ".cam-lens-btn").find((b) => b.textContent === "2x");
    btn2x?.click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).not.toHaveBeenCalled();

    // Now finish the in-flight capture -> zoom unlocks cleanly
    resolveBurstShot({
      ok: true,
      nativeFilePath: "pozy_shots/burst-1.jpg",
      fileUri: "file:///data/user/0/app.pozy.posematch/cache/pozy_shots/burst-1.jpg",
      width: 720,
      height: 1280,
      flashMethod: "none"
    });
    await burstPromise;
    await flushMicro();

    btn2x?.click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).toHaveBeenCalledTimes(1);

    controller.deactivate();
    adapter.dispose();
  });

  it("P1-4 & P2-4: sanitizes path=/data, Windows spaces, relative ?token/#pose and prevents duplicate native ML error flood", async () => {
    const buf = appendDiagnosticError(
      [],
      "camera_capture",
      "open failed path=/data/user/0/TEST.jpg a1=/storage/emulated/0/DCIM/Private Shot.jpg?token=SECRET_Q1 a2=/storage/emulated/0/DCIM/My Album.jpg#pose=POSE_M1 w1=C:\\Users\\My Name\\Private Shot.jpg?key=KEY_W1 w2=C:\\Users\\My Name\\My Album.jpg#token=TOK_W2 inline=photo#token=TOK_ABC frag=#pose=MARKER"
    );
    const snap = {
      appVersion: "Pozy v1.5 Beta",
      cacheName: "posematch-shell-v7",
      userAgent: "Android",
      platform: "capacitor-android",
      webgl: /** @type {const} */ ("webgl2"),
      camera: "camerax",
      serviceWorker: "disabled (native)",
      errors: buf
    };
    const ru = formatDiagnosticsReport(snap, "RU");
    const en = formatDiagnosticsReport(snap, "EN");
    for (const report of [ru, en]) {
      expect(report).not.toContain("/data/user/0/TEST.jpg");
      expect(report).not.toContain("DCIM");
      expect(report).not.toContain("My Name");
      expect(report).not.toContain("Private");
      expect(report).not.toContain("Shot.jpg");
      expect(report).not.toContain("Album.jpg");
      expect(report).not.toContain("SECRET_Q1");
      expect(report).not.toContain("POSE_M1");
      expect(report).not.toContain("KEY_W1");
      expect(report).not.toContain("TOK_W2");
      expect(report).not.toContain("TOK_ABC");
      expect(report).not.toContain("MARKER");
    }

    // Native error whitelist strips arbitrary prose/paths
    expect(toSafeNativeErrorCode("open /data/user/0/secret.jpg failed", "capture_failed")).toBe(
      "capture_failed"
    );
    expect(toSafeNativeErrorCode("hal_zoom_timeout", "zoom_failed")).toBe("hal_zoom_timeout");

    // P2-4: 1 ML init failure records strictly 1 native_ml entry (no 4x flood)
    const mock = installNativeCameraBridgeMock({
      mlDelegate: "error",
      gpuFallbackReason: "gpu_init_boom"
    });
    const adapter = createNativeCameraSessionAdapter();
    await adapter.initPoseEngine(() => {});
    mock.emitMlStatus({
      status: "error",
      fallbackReason: "gpu_init_boom",
      message: "GPU init failed"
    });
    const diag = await collectDiagnosticsSnapshot();
    const boomEntries = diag.errors.filter((e) => e.message.includes("gpu_init_boom"));
    expect(boomEntries).toHaveLength(1);
    adapter.dispose();
  });

  it("P1-5 & P2-5: settings cleanup cancels pending copy/share across re-enter and empty Share result emits no success toast", async () => {
    installNativeCameraBridgeMock();
    setupWave2Dom();
    const shareMock = vi.fn(async () => ({}));
    const cap = getCapacitorGlobal();
    setCapacitorGlobalForTest({
      ...cap,
      Plugins: { ...(cap?.Plugins || {}), Share: { share: shareMock } }
    });

    /** @type {(v: boolean) => void} */
    let resolveCopy = () => {};
    vi.spyOn(clipboardService, "copyTextSafe").mockImplementation(
      () => new Promise((res) => void (resolveCopy = res))
    );

    const onToast = vi.fn();
    const root = document.createElement("section");
    const screen = createSettingsScreen(root, makeSettingsActions({ onToast }));
    screen.render(getState());

    clickEl(root, '[data-action="copy-diagnostics"]');
    await flushMicro();

    // User leaves Settings (router calls cleanup, NOT destroy) and re-enters
    screen.cleanup();
    screen.render(getState());
    resolveCopy(false);
    await flushMicro();
    expect(shareMock).not.toHaveBeenCalled();
    expect(onToast).not.toHaveBeenCalled();

    // P2-5: On fresh click, Share returning empty {} (dismissed) must NOT show success toast
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(false);
    clickEl(root, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(onToast).not.toHaveBeenCalled();

    // Non-empty activityType shows honest handoff copy
    shareMock.mockResolvedValueOnce({ activityType: "org.telegram.messenger" });
    clickEl(root, '[data-action="copy-diagnostics"]');
    await flushMicro();
    expect(onToast).toHaveBeenCalledWith(t("set.diagShared", "RU"), { star: true });
    screen.destroy();
  });

  it("P2-2 & P2-3: tightens lens tolerances (rejects 0.625/1.995) and syncs lensRail hidden on viewport tap Focus Mode & open dock", async () => {
    expect(
      computeAvailableLensSteps({
        minZoomRatio: 0.625,
        maxZoomRatio: 1.5,
        facingMode: "environment"
      }).visible
    ).toBe(false);
    expect(
      computeAvailableLensSteps({
        minZoomRatio: 1.0,
        maxZoomRatio: 1.995,
        facingMode: "environment"
      }).visible
    ).toBe(false);
    expect(
      computeAvailableLensSteps({
        minZoomRatio: 0.62,
        maxZoomRatio: 1.5,
        facingMode: "environment"
      }).steps.map((s) => s.label)
    ).toEqual(["0.6x", "1x"]);

    setupWave2Dom();
    const root = document.createElement("section");
    root.id = "screen-camera";
    document.body.appendChild(root);
    const camScreen = createCameraScreen(root, makeCamActions());
    setActiveReference(makeWave2Pose());
    navigateTo("camera");
    updateRuntime({ cameraReady: true, cameraError: null });
    camScreen.render(getState());
    camScreen.setLensState({
      zoomRatio: 1,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      facingMode: "environment"
    });

    const rail = qEl(root, ".cam-lens-rail");
    expect(rail?.hidden).toBe(false);

    // Real pointer tap on viewport toggles Focus Mode and syncs hidden/aria-hidden immediately
    fireEv(camScreen.viewportBox, "pointerdown", { button: 0, clientX: 180, clientY: 300 });
    fireEv(camScreen.viewportBox, "pointerup", { button: 0, clientX: 181, clientY: 301 });
    expect(rail?.hidden).toBe(true);
    expect(rail?.getAttribute("aria-hidden")).toBe("true");

    // Second tap exits Focus Mode
    fireEv(camScreen.viewportBox, "pointerdown", { button: 0, clientX: 180, clientY: 300 });
    fireEv(camScreen.viewportBox, "pointerup", { button: 0, clientX: 180, clientY: 300 });
    expect(rail?.hidden).toBe(false);

    camScreen.cleanup();
  });

  it("P1-6, P2-6 & P2-7: verify-apk-release requires exact single-signer cert SHA-256, rejects truncated ELF, checks full DEX descriptors & media perms", () => {
    const validSha = "a".repeat(64);
    const otherSha = "b".repeat(64);
    const singleSig = `Number of signers: 1\nSigner #1 certificate SHA-256 digest: ${validSha}\n`;

    // Missing expected cert must FAIL
    /** @type {string[]} */
    const vMissing = [];
    verifyApksignerOutput(singleSig, "", vMissing);
    expect(vMissing.length).toBeGreaterThan(0);

    // Wrong cert must FAIL
    /** @type {string[]} */
    const vWrong = [];
    verifyApksignerOutput(singleSig, otherSha, vWrong);
    expect(vWrong.some((s) => s.includes("mismatch"))).toBe(true);

    // Two signers must FAIL
    /** @type {string[]} */
    const vMulti = [];
    verifyApksignerOutput(
      `Number of signers: 2\nSigner #1 certificate SHA-256 digest: ${validSha}\nSigner #2 certificate SHA-256 digest: ${otherSha}\n`,
      validSha,
      vMulti
    );
    expect(vMulti.some((s) => s.includes("Expected exactly 1 APK signer"))).toBe(true);

    // Exact matching single signer passes
    /** @type {string[]} */
    const vOk = [];
    expect(verifyApksignerOutput(singleSig, validSha, vOk)).toBe(validSha);
    expect(vOk).toEqual([]);

    // P2-6: Truncated ELF program header table fails even if 1st PT_LOAD has p_align=16384
    const elf = Buffer.alloc(128, 0);
    elf[0] = 0x7f;
    elf.write("ELF", 1, "ascii");
    elf[4] = 2;
    elf[5] = 1;
    elf.writeBigUInt64LE(64n, 32); // e_phoff = 64
    elf.writeUInt16LE(56, 54); // e_phentsize = 56
    elf.writeUInt16LE(2, 56); // e_phnum = 2 -> requires 64 + 112 = 176 > 128!
    elf.writeUInt32LE(1, 64); // 1st PT_LOAD
    elf.writeBigUInt64LE(16384n, 64 + 48);
    /** @type {string[]} */
    const vElf = [];
    checkElf16KbAlignment(elf, "libfake.so", vElf);
    expect(vElf.some((s) => s.includes("Truncated"))).toBe(true);

    // P2-7: Exact full DEX descriptors & expanded media permissions
    expect(REQUIRED_DEX_PLUGINS).toHaveLength(7);
    expect(REQUIRED_DEX_PLUGINS.every((d) => /^L[a-z0-9_/]+\/[A-Za-z0-9]+Plugin;$/.test(d))).toBe(
      true
    );
    for (const p of [
      "MANAGE_EXTERNAL_STORAGE",
      "READ_MEDIA_AUDIO",
      "READ_MEDIA_VISUAL_USER_SELECTED"
    ]) {
      expect(FORBIDDEN_PERMS).toContain(p);
    }

    // Live-Vivo R8 & Light-Theme regressions: Flogger/Protobuf kept + dark status-bar style forced
    expect(REQUIRED_DEX_RUNTIME_CLASSES).toContain("Lcom/google/common/flogger/FluentLogger;");
    const pro = readFileSync(resolve(process.cwd(), "android/app/proguard-rules.pro"), "utf8");
    expect(pro).toContain("-keep class com.google.common.flogger.** { *; }");
    expect(pro).toContain("-keep class com.google.protobuf.** { *; }");
    const capCfg = JSON.parse(
      readFileSync(resolve(process.cwd(), "capacitor.config.json"), "utf8")
    );
    expect(capCfg.plugins?.SystemBars?.style).toBe("DARK");
    const stylesXml = readFileSync(
      resolve(process.cwd(), "android/app/src/main/res/values/styles.xml"),
      "utf8"
    );
    expect(stylesXml).toContain('<item name="android:windowLightStatusBar">false</item>');
  });
});
