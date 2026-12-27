/* global document, localStorage */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as mediapipeService from "../src/services/mediapipeService.js";
import * as store from "../src/state/store.js";
import { createAppWelcomeWiring } from "../src/ui/appWelcomeWiring.js";
import { createCameraFrameProcessor } from "../src/ui/cameraFrameProcessor.js";
import { createCameraStreamActions } from "../src/ui/cameraStreamActions.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { createCameraRefPipCard } from "../src/ui/screens/cameraHeaderRoleAndPip.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import {
  clickEl,
  fireEv,
  makeSettingsActions,
  makeWave2Pose,
  qEl,
  readRel,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";

afterEach(() => {
  store.cancelCalibrationDraft();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 2 Codex Review Regressions (P1-1..P1-2, P2-1..P2-8)", () => {
  it("P1-1 & P2-5: re-attaches document pointer listeners after cleanup/re-enter, resets on pointercancel, clears error notice on retry", () => {
    const env = setupWave2Dom();
    const pose = makeWave2Pose({ id: "rev-cal-1", name: "Исходная" });
    store.getState().savedCalibrations = [pose];
    store.openCalibrationDraft(pose);

    const root = document.createElement("section");
    const screen = createCalibrationScreen(root);
    screen.render(store.getState());
    screen.cleanup();

    // Re-enter after cleanup: document pointerup/pointercancel must be active again
    store.openCalibrationDraft(pose);
    screen.render(store.getState());
    const titleBtn = qEl(root, "#calib-title-btn");
    const nameInput = /** @type {HTMLInputElement | null} */ (qEl(root, "#calib-name-input"));
    const backBtn = qEl(root, "#calib-btn-back");

    titleBtn?.click();
    if (nameInput) nameInput.value = "После возврата";
    fireEv(backBtn, "pointerdown", { button: 0 });
    env.dispatchDoc("pointerup", { target: root });
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(store.getState().draftCalibration?.name).toBe("После возврата");

    // pointercancel even when target is backBtn must unconditionally clear backPointerActive
    titleBtn?.click();
    if (nameInput) nameInput.value = "После отмены жеста";
    fireEv(backBtn, "pointerdown", { button: 0 });
    env.dispatchDoc("pointercancel", { target: backBtn });
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(store.getState().draftCalibration?.name).toBe("После отмены жеста");

    // Failed rename notice must clear automatically after a successful retry
    const spy = vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    titleBtn?.click();
    if (nameInput) nameInput.value = "Сбойное";
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(qEl(root, "#calib-notice")?.hidden).toBe(false);

    spy.mockRestore();
    titleBtn?.click();
    if (nameInput) nameInput.value = "Успешное";
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(store.getState().draftCalibration?.name).toBe("Успешное");
    expect(qEl(root, "#calib-notice")?.hidden).toBe(true);
    screen.cleanup();
  });

  it("P1-2 & P2-1: mirrors PiP thumbnail with overlay orientation and ignores stale image load on photo-less QR pose", () => {
    setupWave2Dom();
    const box = document.createElement("div");
    const pip = createCameraRefPipCard(box);
    const img = /** @type {HTMLImageElement | null} */ (qEl(pip.el, ".cam-pip-img"));
    const fb = qEl(pip.el, ".cam-pip-fallback");
    const photoPose = makeWave2Pose({
      id: "pip-a",
      name: "Фото А",
      photoUrl: "./assets/images/pose-stand-straight.webp"
    });
    const qrPose = makeWave2Pose({ id: "pip-qr", name: "QR поза", photoUrl: "", imageDataUrl: "" });

    // Front mirrored camera without flipX -> PiP mirrors to match overlay
    pip.sync({
      ref: photoPose,
      showRefPip: true,
      hasCameraError: false,
      mirrorRef: false,
      effectiveCameraMirror: true,
      flipX: false
    });
    expect(img?.classList.contains("is-mirrored")).toBe(true);
    expect(img?.style.transform).toBe("scaleX(-1)");

    // flipX XORs with effectiveCameraMirror -> unmirrored
    pip.sync({
      ref: photoPose,
      showRefPip: true,
      hasCameraError: false,
      mirrorRef: false,
      effectiveCameraMirror: true,
      flipX: true
    });
    expect(img?.classList.contains("is-mirrored")).toBe(false);
    expect(img?.style.transform).toBe("");

    // Switch to photo-less QR pose -> clears src and ignores stale load event from Photo A
    pip.sync({ ref: qrPose, showRefPip: true, hasCameraError: false });
    expect(img?.getAttribute("src")).toBeNull();
    expect([img?.hidden, fb?.hidden]).toEqual([true, false]);
    fireEv(img, "load");
    expect([img?.hidden, fb?.hidden]).toEqual([true, false]);
    pip.cleanup();

    // Live camera switch via setCameraMirrored immediately resyncs mounted PiP & photoOverlay without extra render()
    store.setActiveReference(photoPose);
    store.updateSettings({ showRefPip: true, mirrorRef: false, overlayStyle: "photo" });
    store.updateRuntime({ cameraReady: true, cameraError: null });
    store.navigateTo("camera");
    const camRoot = document.createElement("section");
    const cam = createCameraScreen(camRoot, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn()
    });
    cam.render(store.getState());
    const mountedPip = qEl(camRoot, "#cam-pip-card");
    const mountedPipImg = qEl(camRoot, "#cam-pip-card .cam-pip-img");
    const mountedPhotoImg = qEl(camRoot, "#cam-photo-overlay .cam-photo-overlay-img");
    cam.setCameraMirrored(true);
    expect(mountedPipImg?.classList.contains("is-mirrored")).toBe(true);
    expect(mountedPhotoImg?.classList.contains("is-mirrored")).toBe(true);
    expect(mountedPhotoImg?.style.transform).toContain("scaleX(-1)");
    cam.setCameraMirrored(false);
    expect(mountedPipImg?.classList.contains("is-mirrored")).toBe(false);
    expect(mountedPhotoImg?.classList.contains("is-mirrored")).toBe(false);
    expect(mountedPhotoImg?.style.transform || "").not.toContain("scaleX(-1)");

    // Leaving camera + deactivate resetSession (setCameraSwitchState) must NOT resurrect PiP or photoOverlay
    cam.cleanup();
    cam.setCameraSwitchState({ canSwitch: true, currentFacing: "user", isSwitching: false });
    expect(mountedPip?.hidden).toBe(true);
    expect(cam.hasActivePhotoOverlay()).toBe(false);

    // Re-enter camera re-enables live mirror resync
    cam.render(store.getState());
    cam.setCameraMirrored(false);
    expect(mountedPip?.hidden).toBe(false);
    expect(mountedPipImg?.classList.contains("is-mirrored")).toBe(false);
    cam.setCameraMirrored(true);
    expect(mountedPipImg?.classList.contains("is-mirrored")).toBe(true);
    cam.cleanup();
  });

  it("P2-2: settings cache reset dialog traps Tab, isolates scroll, elevates z-index class, and closes cleanly on screen cleanup", () => {
    const env = setupWave2Dom();
    const root = document.createElement("section");
    const screen = createSettingsScreen(root, makeSettingsActions());
    screen.render(store.getState());

    const resetBtn = qEl(root, '[data-action="reset-sw-cache"]');
    const cancelBtn = qEl(root, '[data-action="cache-reset-cancel"]');
    const confirmBtn = qEl(root, '[data-action="cache-reset-confirm"]');
    const dialog = qEl(root, '[role="alertdialog"]');
    const scroll = qEl(root, ".settings-scroll");

    resetBtn?.click();
    expect(dialog?.hidden).toBe(false);
    expect(root.classList.contains("has-alert-dialog")).toBe(true);
    expect(scroll?.getAttribute("aria-hidden")).toBe("true");
    expect(/** @type {any} */ (scroll)?.inert).toBe(true);

    // Tab and Shift+Tab cycle focus cleanly inside dialog
    /** @type {any} */ (document).activeElement = cancelBtn;
    env.dispatchWin("keydown", { key: "Tab", shiftKey: false });
    expect(confirmBtn?.focus).toHaveBeenCalled();
    /** @type {any} */ (cancelBtn)?.focus?.mockClear?.();
    /** @type {any} */ (document).activeElement = confirmBtn;
    env.dispatchWin("keydown", { key: "Tab", shiftKey: true });
    expect(cancelBtn?.focus).toHaveBeenCalledTimes(1);

    // Leaving Settings closes dialog without restoring focus and unbinds Escape listener
    /** @type {any} */ (resetBtn)?.focus?.mockClear?.();
    screen.cleanup();
    expect(dialog?.hidden).toBe(true);
    expect(root.classList.contains("has-alert-dialog")).toBe(false);
    expect(scroll?.getAttribute("aria-hidden")).toBe("false");
    expect(/** @type {any} */ (scroll)?.inert).toBe(false);
    expect(resetBtn?.focus).not.toHaveBeenCalled();

    // Subsequent Escape does not crash or touch opener focus
    env.dispatchWin("keydown", { key: "Escape" });
    expect(resetBtn?.focus).not.toHaveBeenCalled();
    screen.destroy();
  });

  it("P2-3 & P2-4: hides auto-shutter tick & updates HUD mentor in friend role, keeps waiting/pitch hints accurate", () => {
    setupWave2Dom();
    const pose = makeWave2Pose({ id: "friend-hud" });
    store.setActiveReference(pose);
    store.updateSettings({ shootingRole: "friend", captureMode: "burst", threshold: 80 });
    store.updateRuntime({ cameraReady: true, cameraError: null });
    store.navigateTo("camera");

    const root = document.createElement("section");
    const cam = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn()
    });
    cam.render(store.getState());
    cam.updateHud(72, "Скажи модели: «Правую руку выше»", 0, "in_frame");

    expect(qEl(root, "#hud-tick")?.classList.contains("is-hidden")).toBe(true);
    clickEl(root, "#hud-pill");
    const whisperText = qEl(root, "#cam-hud-whisper .cam-hud-whisper-text")?.textContent || "";
    expect(whisperText).toContain("Друг");
    expect(whisperText).not.toContain("снимется сам");

    // Behavioral frame-processor checks: waiting hint formats for friend; pitch hint stays unwrapped
    const noop = vi.fn();
    const ctx = /** @type {any} */ ({
      clearRect: noop,
      save: noop,
      restore: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      stroke: noop,
      rect: noop,
      clip: noop,
      arc: noop,
      ellipse: noop,
      fill: noop
    });
    const video = { videoWidth: 640, videoHeight: 480, readyState: 4, currentTime: 1 };
    const overlayCanvas = { width: 640, height: 480, getContext: () => ctx };
    const updateHudSpy = vi.fn();
    /** @type {any} */
    let pitchSnap = null;
    /** @type {import("../src/core/types.js").JointPoint[][]} */
    let cands = [];
    vi.spyOn(mediapipeService, "detectPosesOnVideo").mockImplementation(() => cands);
    const proc = createCameraFrameProcessor(
      /** @type {any} */ ({
        video,
        overlayCanvas,
        updateHud: updateHudSpy,
        triggerFlash: vi.fn(),
        notifyMissingRuVoice: vi.fn(),
        getPitchSnapshot: () => pitchSnap
      })
    );
    proc.processFrame(33, 100, true, false);
    expect(updateHudSpy).toHaveBeenLastCalledWith(0, "Попроси модель встать в кадр", 0, "waiting");

    const validLms = cloneLandmarks(createDefaultSkeleton()).map((p, idx) => ({
      ...p,
      x:
        idx === 14 || idx === 16 || idx === 26 || idx === 28
          ? p.x + 0.18
          : idx === 13 || idx === 15 || idx === 25 || idx === 27
            ? p.x - 0.18
            : p.x,
      y: idx >= 13 && idx <= 16 ? p.y - 0.3 : idx >= 25 && idx <= 28 ? p.y - 0.08 : p.y,
      visibility: (p.visibility ?? 1) > 0 ? 0.95 : 0
    }));
    pitchSnap = {
      active: true,
      hasData: true,
      targetPitchDeg: 15,
      currentPitchDeg: -10,
      deltaDeg: 25,
      isLocked: false,
      direction: "raise",
      label: "Верхний ракурс",
      hintId: "pitch_raise_camera",
      hint: "Наклони телефон вверх",
      targetPct: 31,
      currentPct: 63
    };
    video.currentTime = 2;
    cands = [validLms];
    proc.processFrame(33, 200, true, false);
    const pitchCall = updateHudSpy.mock.calls.at(-1);
    expect(pitchCall?.[3]).toBe("in_frame");
    expect(pitchCall?.[1]).toBe("Наклони телефон вверх");
    expect(pitchCall?.[1]).not.toContain("Скажи модели");
    proc.dispose();
    cam.cleanup();
  });

  it("P2-6 & cascade: fixes real 44px touch target selectors and puts compact calibration framing rule in calibrationMode.css", () => {
    const touchCss = readRel("styles/touchTargets.css");
    expect(touchCss).not.toContain(".cam-series-step");
    expect(touchCss).toMatch(/\.queue-pill-side::after\s*\{[^}]*inset:\s*-7px;/s);
    expect(touchCss).toMatch(/\.ideas-filter-chip::after[\s\S]*?inset:\s*-7px\s+0;/);
    expect(touchCss).toMatch(/\.idea-cond-chip::after\s*\{[^}]*inset:\s*-9px\s+0;/s);
    expect(readRel("styles/calibrationMode.css")).toMatch(
      /@media\s*\(max-width:\s*390px\)\s*\{[\s\S]*?\.calib-framing-btn/
    );
    expect(readRel("styles/sheet.css")).toContain("#screen-settings.has-alert-dialog");
  });

  it("P2-7: cameraStreamActions tracks live active deviceId when localStorage throws QuotaExceededError", async () => {
    setupWave2Dom();
    store.navigateTo("camera");
    store.updateSettings({ defaultCamera: "rear", activeDeviceId: "rear-1" });
    const devices = /** @type {any[]} */ ([
      { deviceId: "rear-1", kind: "videoinput", label: "Back Camera" },
      { deviceId: "front-1", kind: "videoinput", label: "Front Camera" }
    ]);
    /** @type {Array<{ id: string, facing: string }>} */
    const started = [];
    const actions = createCameraStreamActions({
      cameraView: /** @type {any} */ ({
        video: {},
        setCameraErrorInfo: vi.fn(),
        setCameraMirrored: vi.fn(),
        setCameraList: vi.fn(),
        setCameraSwitchState: vi.fn(),
        clearNotice: vi.fn(),
        showNotice: vi.fn(),
        updateHud: vi.fn()
      }),
      listDevices: vi.fn(async () => devices),
      startStream: /** @type {any} */ (
        vi.fn(async (_v, id, _onEnd, facing) => {
          started.push({ id, facing });
          const dev = devices.find((d) => d.deviceId === id) || devices[1];
          return {
            ok: true,
            deviceId: dev.deviceId,
            deviceLabel: dev.label,
            facingMode: dev.deviceId === "front-1" ? "user" : "environment",
            error: ""
          };
        })
      ),
      stopStream: vi.fn(),
      isActive: () => true,
      getSessionToken: () => 1,
      deactivate: vi.fn(),
      clearDetectionState: vi.fn()
    });

    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });

    await actions.connectCamera("front-1");
    expect(store.getState().settings.activeDeviceId).toBe("rear-1");
    await actions.switchCamera();
    expect(started[1]?.id).toBe("rear-1");
    expect(started[1]?.facing).toBe("environment");
    actions.resetSession();
  });

  it("P2-8: Welcome Step 3 rolls back optimistic coating & audio state and shows inline alert (0 toasts) on QuotaExceededError", () => {
    setupWave2Dom();
    store.updateSettings({ coating: "opal", audioFxEnabled: true, soundProfile: "kalimba" });
    AudioFX.setEnabled(true);
    AudioFX.setSoundProfile("kalimba");

    const welcomeRoot = document.createElement("div");
    const appShell = document.createElement("main");
    const wiring = createAppWelcomeWiring({
      welcomeRoot,
      appShell,
      tabBarWrap: null,
      screens: /** @type {any} */ ({}),
      mistLoader: null,
      bottomSheet: null,
      getState: store.getState,
      navigateTo: store.navigateTo,
      updateSettings: store.updateSettings,
      onActivateCamera: vi.fn(),
      onResumeSettings: vi.fn()
    });
    wiring.openReplay();
    const nextBtn = () => qEl(welcomeRoot, ".wb-step-panel.is-active button.btn-pearl");
    nextBtn()?.click();
    nextBtn()?.click();

    const errBanner = qEl(welcomeRoot, "#wb-style-err");
    expect(errBanner?.getAttribute("role")).toBe("alert");
    expect(errBanner?.hidden).toBe(true);

    const quotaSpy = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });

    qEl(welcomeRoot, '[data-style-coat="sakura"]')?.click();
    expect(store.getState().settings.coating).toBe("opal");
    expect(document.documentElement.dataset.coating).toBe("opal");
    expect(qEl(welcomeRoot, '[data-style-coat="opal"]')?.getAttribute("aria-checked")).toBe("true");
    expect(errBanner?.hidden).toBe(false);
    expect(errBanner?.textContent?.trim().length).toBeGreaterThan(5);

    qEl(welcomeRoot, '[data-style-profile="mute"]')?.click();
    expect(store.getState().settings.audioFxEnabled).toBe(true);
    expect(AudioFX.audioFxEnabled).toBe(true);
    expect(qEl(welcomeRoot, '[data-style-profile="kalimba"]')?.getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(errBanner?.hidden).toBe(false);

    // Next successful selection hides inline alert automatically
    quotaSpy.mockRestore();
    qEl(welcomeRoot, '[data-style-coat="sakura"]')?.click();
    expect(store.getState().settings.coating).toBe("sakura");
    expect(errBanner?.hidden).toBe(true);
    wiring.destroy();
  });

  it("TabBar Pozy polish: removes visible circular ring border and lifts Pozy cleanly above Камера label", () => {
    const css = readRel("styles/tabBar.css");
    const camBtn = css.match(/\.tab-cam-btn\s*\{([^}]*)\}/)?.[1] || "";
    const camWell = css.match(/\.tab-cam-btn::before\s*\{([^}]*)\}/)?.[1] || "";
    const mt = Number(camBtn.match(/margin-top:\s*(-?\d+)px/)?.[1] ?? 0);
    const ht = Number(camBtn.match(/height:\s*(\d+)px/)?.[1] ?? 0);
    expect(mt).toBeLessThanOrEqual(-28);
    expect(ht).toBeGreaterThanOrEqual(44);
    expect(ht).toBeLessThanOrEqual(48);
    expect(camWell).not.toMatch(/border:\s*1px\s+solid/i);
    expect(camWell).toMatch(/border:\s*none;/i);
    expect(camWell).not.toMatch(/box-shadow:\s*inset/i);
  });
});
