/* global document */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import {
  registerNativeCameraBackend,
  setActiveCameraAdapter
} from "../src/services/cameraSessionAdapter.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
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
import { installNativeCameraBridgeMock } from "./helpers/nativeCameraBridgeMock.js";
import {
  importOptional,
  makeCamActions,
  makeWave2Pose,
  qAll,
  qEl,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";

const ROOT = process.cwd();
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

describe("Pozy Beta v1.5 — Echelon 2 Frozen Acceptance Cases (AC-901..AC-906)", () => {
  it("AC-901: computeAvailableLensSteps returns 0.5x / 1x / 2x for rear [0.5, 10]", async () => {
    const mod = await importOptional("../src/core/cameraLensLogic.js");
    expect(mod?.computeAvailableLensSteps).toBeTypeOf("function");

    const res = mod.computeAvailableLensSteps({
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      facingMode: "environment"
    });
    expect(res.visible).toBe(true);
    expect(res.steps).toEqual([
      { id: "0.5x", label: "0.5x", ratio: 0.5 },
      { id: "1x", label: "1x", ratio: 1 },
      { id: "2x", label: "2x", ratio: 2 }
    ]);
  });

  it("AC-902: computeAvailableLensSteps returns 0.6x / 1x / 2x for rear [0.6, 8]", async () => {
    const mod = await importOptional("../src/core/cameraLensLogic.js");
    expect(mod?.computeAvailableLensSteps).toBeTypeOf("function");

    const res = mod.computeAvailableLensSteps({
      minZoomRatio: 0.6,
      maxZoomRatio: 8,
      facingMode: "environment"
    });
    expect(res.visible).toBe(true);
    expect(res.steps).toEqual([
      { id: "0.6x", label: "0.6x", ratio: 0.6 },
      { id: "1x", label: "1x", ratio: 1 },
      { id: "2x", label: "2x", ratio: 2 }
    ]);
  });

  it("AC-903: handles boundary, inverted, front-facing, NaN/null and Float precision zoom ranges", async () => {
    const mod = await importOptional("../src/core/cameraLensLogic.js");
    expect(mod?.computeAvailableLensSteps).toBeTypeOf("function");

    const hiddenCases = [
      { minZoomRatio: 0.65, maxZoomRatio: 1.5, facingMode: "environment" },
      { minZoomRatio: 1.0, maxZoomRatio: 1.5, facingMode: "environment" },
      { minZoomRatio: 2.0, maxZoomRatio: 0.5, facingMode: "environment" },
      { minZoomRatio: 0.5, maxZoomRatio: 10, facingMode: "user" },
      { minZoomRatio: Number.NaN, maxZoomRatio: 10, facingMode: "environment" },
      null
    ];
    for (const c of hiddenCases) {
      const res = mod.computeAvailableLensSteps(c);
      expect(res.visible).toBe(false);
      expect(res.steps).toEqual([]);
    }

    const twoSteps = mod.computeAvailableLensSteps({
      minZoomRatio: 0.61,
      maxZoomRatio: 1.5,
      facingMode: "environment"
    });
    expect(twoSteps.visible).toBe(true);
    expect(twoSteps.steps.map((/** @type {any} */ s) => s.label)).toEqual(["0.6x", "1x"]);
    expect(twoSteps.steps[0].ratio).toBeCloseTo(0.61, 4);

    const floatEdge = mod.computeAvailableLensSteps({
      minZoomRatio: 0.5000001,
      maxZoomRatio: 1.99999,
      facingMode: "environment"
    });
    expect(floatEdge.visible).toBe(true);
    expect(floatEdge.steps.map((/** @type {any} */ s) => s.label)).toEqual(["0.5x", "1x", "2x"]);
    expect(floatEdge.steps[0].ratio).toBeGreaterThanOrEqual(0.5);
    expect(floatEdge.steps[2].ratio).toBeLessThanOrEqual(1.99999);
  });

  it("AC-904: clampLensZoomRatio and resolveActiveLensStepId handle boundaries, NaN and inverted ranges", async () => {
    const mod = await importOptional("../src/core/cameraLensLogic.js");
    expect(mod?.clampLensZoomRatio).toBeTypeOf("function");
    expect(mod?.resolveActiveLensStepId).toBeTypeOf("function");

    expect(mod.clampLensZoomRatio(0.4, 0.5, 10)).toBe(0.5);
    expect(mod.clampLensZoomRatio(2.5, 0.5, 2.0)).toBe(2.0);
    expect(mod.clampLensZoomRatio(Number.NaN, 0.5, 10)).toBe(1.0);
    expect(mod.clampLensZoomRatio(1.2, 2.0, 0.5)).toBe(1.0);

    const steps = [
      { id: "0.5x", label: "0.5x", ratio: 0.5 },
      { id: "1x", label: "1x", ratio: 1 },
      { id: "2x", label: "2x", ratio: 2 }
    ];
    expect(mod.resolveActiveLensStepId(0.52, steps)).toBe("0.5x");
    expect(mod.resolveActiveLensStepId(1.0, steps)).toBe("1x");
    expect(mod.resolveActiveLensStepId(1.8, steps)).toBe("2x");
    expect(mod.resolveActiveLensStepId(Number.NaN, steps)).toBe("1x");
    expect(mod.resolveActiveLensStepId(1.0, [])).toBe("");
  });

  it("AC-905: lens rail UI + E2E activate -> cleanup -> re-enter -> 2x calls setZoomRatio once with 0 #34D399 & 0 toasts", async () => {
    setupWave2Dom();
    const mock = installNativeCameraBridgeMock({
      zoomState: { zoomRatio: 1, minZoomRatio: 0.5, maxZoomRatio: 10 }
    });
    const adapter = createNativeCameraSessionAdapter();
    const root = document.createElement("section");
    root.id = "screen-camera";
    document.body.appendChild(root);

    const camScreen = createCameraScreen(root, makeCamActions());
    const camApi = /** @type {any} */ (camScreen);
    const controller = createCameraController(camScreen, { cameraAdapter: adapter });

    // 1. Unit-like visibility & busy checks through public cameraScreen API
    camApi.setLensState?.({
      zoomRatio: 1,
      minZoomRatio: 1.0,
      maxZoomRatio: 1.5,
      facingMode: "environment"
    });
    const rail = qEl(root, ".cam-lens-rail");
    expect(rail).toBeTruthy();
    expect(rail?.hidden).toBe(true);
    expect(rail?.getAttribute("aria-hidden")).toBe("true");

    // 2. Full E2E lifecycle: activate -> verify 3 buttons & focus stability -> deactivate+cleanup -> re-enter -> click 2x
    navigateTo("camera");
    updateSettings({ defaultCamera: "rear" });
    controller.activate();
    await flushMicro();

    const btnsBefore = qAll(root, ".cam-lens-btn");
    expect(rail?.hidden).toBe(false);
    expect(btnsBefore).toHaveLength(3);
    expect(btnsBefore.map((b) => b.textContent)).toEqual(["0.5x", "1x", "2x"]);
    expect(btnsBefore[1].getAttribute("aria-pressed")).toBe("true");
    expect(btnsBefore[2].getAttribute("aria-pressed")).toBe("false");

    // Focus preservation: active zoom update keeps the exact same DOM button element (no destroy/recreate)
    const btn2xRef = btnsBefore[2];
    mock.emitZoomState({ zoomRatio: 2, minZoomRatio: 0.5, maxZoomRatio: 10 });
    await flushMicro();
    expect(qAll(root, ".cam-lens-btn")[2]).toBe(btn2xRef);
    expect(btn2xRef.getAttribute("aria-pressed")).toBe("true");

    // Busy guard blocks clicks
    camApi.setLensBusy?.(true);
    btnsBefore[0].click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).not.toHaveBeenCalled();
    camApi.setLensBusy?.(false);

    // Hide on camera error, dock open, Focus Mode
    updateRuntime({ cameraError: "Camera busy" });
    camScreen.render(getState());
    expect(rail?.hidden).toBe(true);
    updateRuntime({ cameraError: null, cameraReady: true });
    camScreen.render(getState());
    expect(rail?.hidden).toBe(false);
    camScreen.setFocusMode(true);
    expect(root.classList.contains("cam-focus-mode")).toBe(true);
    camScreen.setFocusMode(false);

    // Deactivate + full screen cleanup + re-enter -> single click on 2x must call setZoomRatio EXACTLY once
    controller.deactivate();
    camScreen.cleanup();
    mock.cameraPlugin.setZoomRatio.mockClear();

    navigateTo("camera");
    controller.activate();
    await flushMicro();
    const btn2xAfterReenter = qAll(root, ".cam-lens-btn").find((b) => b.textContent === "2x");
    expect(btn2xAfterReenter).toBeTruthy();
    btn2xAfterReenter?.click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).toHaveBeenCalledTimes(1);
    expect(mock.cameraPlugin.setZoomRatio).toHaveBeenCalledWith(
      expect.objectContaining({ zoomRatio: 2 })
    );

    controller.deactivate();
    adapter.dispose();

    // Static CSS/JS checks: 0 #34D399, 0 toasts, >= 44px touch targets, prefers-reduced-motion, hidden selectors
    const cssPath = join(ROOT, "styles", "cameraLensRail.css");
    const jsPath = join(ROOT, "src", "ui", "screens", "cameraLensRail.js");
    expect(existsSync(cssPath)).toBe(true);
    expect(existsSync(jsPath)).toBe(true);
    const css = readFileSync(cssPath, "utf8");
    const js = readFileSync(jsPath, "utf8");
    expect(css.toLowerCase()).not.toContain("#34d399");
    expect(js.toLowerCase()).not.toContain("#34d399");
    expect(js).not.toMatch(/showToast|onToast/);
    expect(css).toContain("left: 12px");
    expect(css).toContain("44px");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("has-morph-open");
    expect(css).toContain("has-camera-error");
    expect(css).toContain("cam-focus-mode");
  });

  it("AC-906: blocks zoom when stopped or capturing, ignores stale zoomReqSeq/bindEpoch, resets hold/detection, and logs errors safely", async () => {
    setupWave2Dom();
    const mock = installNativeCameraBridgeMock({
      zoomState: { zoomRatio: 1, minZoomRatio: 0.5, maxZoomRatio: 10 }
    });
    const adapter = createNativeCameraSessionAdapter();

    // 1. Stopped adapter must not call plugin
    const stoppedRes = await adapter.setZoomRatio?.(2);
    expect(stoppedRes?.ok).toBe(false);
    expect(mock.cameraPlugin.setZoomRatio).not.toHaveBeenCalled();

    // 2. Rapid 0.5x -> 2x race: late 0.5x response & stale bindEpoch must not overwrite 2x
    await adapter.start({ connectGen: 1, preferredFacingMode: "environment" });
    await flushMicro();
    /** @type {(v: any) => void} */
    let resolveSlow05 = () => {};
    mock.cameraPlugin.setZoomRatio
      .mockImplementationOnce(() => new Promise((res) => void (resolveSlow05 = res)))
      .mockImplementationOnce(async () => ({
        ok: true,
        zoomRatio: 2,
        minZoomRatio: 0.5,
        maxZoomRatio: 10,
        bindEpoch: 1
      }));

    const p05 = adapter.setZoomRatio?.(0.5);
    const p2 = adapter.setZoomRatio?.(2);
    await p2;
    expect(adapter.getZoomState?.()?.zoomRatio).toBe(2);

    resolveSlow05({
      ok: true,
      zoomRatio: 0.5,
      minZoomRatio: 0.5,
      maxZoomRatio: 10,
      bindEpoch: 1
    });
    const slowRes = await p05;
    expect(slowRes?.aborted).toBe(true);
    expect(adapter.getZoomState?.()?.zoomRatio).toBe(2);

    // Stale bindEpoch event ignored
    mock.emitZoomState({ zoomRatio: 0.5, minZoomRatio: 0.5, maxZoomRatio: 10, bindEpoch: 0 });
    expect(adapter.getZoomState?.()?.zoomRatio).toBe(2);

    // 3. Plugin failure logs safe code to camera_zoom without throwing
    mock.cameraPlugin.setZoomRatio.mockRejectedValueOnce(new Error("hal_zoom_timeout"));
    const errRes = await adapter.setZoomRatio?.(0.5);
    expect(errRes?.ok).toBe(false);
    const diagSnap = await collectDiagnosticsSnapshot();
    expect(
      diagSnap.errors.some(
        (e) => e.source === "camera_zoom" && e.message.includes("hal_zoom_timeout")
      )
    ).toBe(true);
    adapter.stop();

    // 4. Controller integration: zoom blocked during active capture, and post-zoom resets holdMs + detection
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
    mock.cameraPlugin.setZoomRatio.mockClear();

    /** @type {(v: any) => void} */
    let resolveCapture = () => {};
    mock.cameraPlugin.captureShot.mockImplementationOnce(
      () => new Promise((res) => void (resolveCapture = res))
    );
    const shotPromise = controller.takeManualShot();
    await flushMicro();

    // Clicking 2x while capture is in-flight must be blocked
    const btn2x = qAll(root, ".cam-lens-btn").find((b) => b.textContent === "2x");
    btn2x?.click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).not.toHaveBeenCalled();

    resolveCapture({
      ok: true,
      nativeFilePath: "pozy_shots/shot-z.jpg",
      fileUri: "file:///data/user/0/app.pozy.posematch/cache/pozy_shots/shot-z.jpg",
      width: 720,
      height: 1280,
      flashMethod: "none"
    });
    await shotPromise;
    await flushMicro();

    // After capture finishes, zoom works and resets holdMs + detection
    const resetSpy = vi.spyOn(adapter, "resetDetection");
    updateRuntime({ holdMs: 550 });
    btn2x?.click();
    await flushMicro();
    expect(mock.cameraPlugin.setZoomRatio).toHaveBeenCalledTimes(1);
    expect(getState().runtime.holdMs).toBe(0);
    expect(resetSpy).toHaveBeenCalledWith(false);

    controller.deactivate();
    adapter.dispose();
  });
});
