/* global document */
import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyCameraError } from "../src/core/cameraHudLogic.js";
import { PRECACHE_ASSETS_URLS } from "../src/core/pwaPrecacheAssets.js";
import { WELCOME_STEP_COPY, WELCOME_STYLE_META } from "../src/core/welcomeContentData.js";
import * as diagSvc from "../src/services/diagnosticsService.js";
import * as store from "../src/state/store.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { createToastController } from "../src/ui/toastController.js";
import { createWelcomeOverlay } from "../src/ui/welcomeOverlay.js";
import {
  clickEl,
  fireEv,
  makeCamActions,
  makeSettingsActions,
  makeWave2Pose,
  qAll,
  qEl,
  readRel,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";

afterEach(() => {
  store.clearActivePose();
  store.clearPoseQueue();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 2 Audit Polish — Frozen Acceptance Cases (AC-210..AC-219)", () => {
  it("AC-210: Camera has 3-item header with ••• menu (no anchor dup), role switch in Mode, clear-pose in View, 0.28 horizon", () => {
    setupWave2Dom();
    store.updateSettings(/** @type {any} */ ({ shootingRole: "solo", parktronic: false }));
    store.setActiveReference(makeWave2Pose({ id: "cam-p1" }));
    store.navigateTo("camera");

    const root = document.createElement("section");
    const cam = createCameraScreen(root, makeCamActions());
    cam.render(store.getState());

    expect(qEl(root, "#cam-btn-hub")).toBeTruthy();
    expect(qEl(root, "#hud-pill")?.classList.contains("clear-glass")).toBe(true);
    const moreMenu = qEl(root, "#cam-more-menu");
    expect(Boolean(qEl(root, "#btn-cam-more") && moreMenu)).toBe(true);
    expect(qEl(moreMenu, "#btn-cam-timer")).toBeTruthy();
    expect(qEl(moreMenu, "#btn-cam-flash")).toBeTruthy();
    expect(qEl(moreMenu, "#btn-cam-settings")).toBeTruthy();
    expect(moreMenu?.textContent || "").not.toMatch(/метка на полу/i);

    const paneMode = qEl(root, "#morph-pane-mode");
    const paneView = qEl(root, "#morph-pane-view");
    expect(qEl(paneMode, '[data-role="solo"]')).toBeTruthy();
    expect(qEl(paneMode, '[data-role="friend"]')).toBeTruthy();
    expect(qEl(paneView, "#btn-clear-pose")).toBeTruthy();
    expect(qEl(paneMode, "#btn-clear-pose")).toBeNull();

    const parkMuted = qEl(root, "#cam-park-muted");
    expect(parkMuted?.textContent || "").not.toMatch(/парктроник/i);
    expect(parkMuted?.textContent || "").toContain("Сигналы наведения");

    expect(readRel("styles/cameraHeader.css")).toContain(".hud-pill.is-lock");
    expect(readRel("styles/cameraGuides.css")).toMatch(
      /\.cam-horizon\.is-on\s*\{[^}]*opacity:\s*0\.28/s
    );
    cam.cleanup();
  });

  it("AC-211: Camera View dock uses 4 toggleable chips (0 Выкл), eye toggle to 0%, and independent Образец PiP card", () => {
    setupWave2Dom();
    store.updateSettings(
      /** @type {any} */ ({ overlayStyle: "outline", overlayOpacity: 80, showRefPip: false })
    );
    store.setActiveReference(makeWave2Pose({ id: "pip-p1" }));
    store.navigateTo("camera");

    const root = document.createElement("section");
    const cam = createCameraScreen(root, makeCamActions());
    cam.render(store.getState());

    const styleBtns = qAll(root, "#ov-subpane-style [data-overlay-style]");
    expect(styleBtns.map((b) => b.textContent?.trim())).toEqual([
      "Скелет",
      "Контур",
      "Призрак",
      "Фото"
    ]);
    expect(styleBtns.some((b) => b.textContent?.trim() === "Выкл")).toBe(false);

    styleBtns[1].click();
    expect(store.getState().settings.overlayOpacity).toBe(0);
    cam.render(store.getState());
    styleBtns[1].click();
    expect(store.getState().settings.overlayOpacity).toBeGreaterThan(0);

    const eyeBtn = qEl(root, "#btn-cam-eye");
    expect(eyeBtn).toBeTruthy();
    eyeBtn?.click();
    expect(store.getState().settings.overlayOpacity).toBe(0);
    eyeBtn?.click();
    expect(store.getState().settings.overlayOpacity).toBeGreaterThan(0);

    const refSw = qEl(root, "#sw-cam-ref");
    expect(refSw).toBeTruthy();
    refSw?.click();
    cam.render(store.getState());
    const pipCard = qEl(root, "#cam-pip-card");
    expect(pipCard).toBeTruthy();
    expect(pipCard?.hidden).toBe(false);
    expect(store.getState().settings.overlayStyle).toBe("outline");
    expect(pipCard?.getAttribute("aria-expanded")).toBe("false");
    pipCard?.click();
    expect(pipCard?.getAttribute("aria-expanded")).toBe("true");

    store.setActiveReference(makeWave2Pose({ id: "pip-p2", name: "Другая поза" }));
    cam.render(store.getState());
    expect(pipCard?.getAttribute("aria-expanded")).toBe("false");
    store.updateRuntime({ cameraError: "Нет доступа" });
    cam.render(store.getState());
    expect(pipCard?.hidden).toBe(true);
    expect(pipCard?.innerHTML || "").not.toMatch(/#34d399|52,\s*211,\s*153/i);
    cam.cleanup();
  });

  it("AC-212: Camera Adjust has 100% scale tick at 44.44%, single Floor Anchor with whisper, and clean Series bar (0 anchor dup)", () => {
    setupWave2Dom();
    const p1 = makeWave2Pose({ id: "ser-1", name: "Поза 1", framing: "full" });
    const p2 = makeWave2Pose({ id: "ser-2", name: "Поза 2", framing: "full" });
    store.getState().savedCalibrations = [p1, p2];
    store.startPoseQueue(["ser-1", "ser-2"], 0);
    store.updateRuntime({ cameraError: null, cameraReady: true });
    store.navigateTo("camera");

    const root = document.createElement("section");
    const cam = createCameraScreen(root, makeCamActions());
    cam.render(store.getState());

    expect(qEl(root, "#cam-series-bar #cam-anchor-toggle")).toBeNull();
    expect(qEl(root, "#cam-series-bar .cam-playlist-info-ic")).toBeTruthy();
    expect(qEl(root, "#ov-subpane-adjust .adj-scale-tick")).toBeTruthy();
    expect(readRel("styles/cameraDockControls.css")).toMatch(
      /\.adj-scale-tick[\s\S]*?left:\s*44\.44%/
    );

    expect(cam.toggleSpotAnchor()).toBe(true);
    const whisper = qEl(root, "#cam-spot-whisper");
    expect(whisper?.hidden).toBe(false);
    expect(whisper?.textContent || "").toContain("Стой здесь — метка на полу закреплена");
    expect(whisper?.innerHTML || "").not.toMatch(/#34d399|52,\s*211,\s*153/i);

    expect(cam.toggleSpotAnchor()).toBe(false);
    expect(whisper?.hidden).toBe(true);
    cam.cleanup();
  });

  it("AC-213: enforces >= 44x44 touch targets layer, precache sync, and 0 #34D399", () => {
    const touchCss = readRel("styles/touchTargets.css");
    const sheetCss = readRel("styles/sheet.css");
    expect(readRel("index.html")).toContain('./styles/touchTargets.css"');
    expect(PRECACHE_ASSETS_URLS).toContain("./styles/touchTargets.css");
    expect(touchCss).toMatch(/\.dock-info-btn::after\s*\{[^}]*inset:\s*-14px/s);
    expect(sheetCss).toMatch(/\.sheet-close-btn::after\s*\{[^}]*inset:\s*-6px/s);
    expect(touchCss).toContain("#calib-title-btn");
    expect(touchCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });

  it("AC-214: enforces Wave 2 UI vocabulary (0 парктроник, профиль движка, лунная мята, Я один/Снимает друг, middot)", () => {
    const uiFiles = [
      "src/core/welcomeContentData.js",
      "src/ui/welcomeAudioGameView.js",
      "src/ui/screens/settingsCoreSections.js",
      "src/ui/screens/settingsExtraSections.js",
      "src/ui/screens/settingsCoatingCard.js",
      "src/ui/screens/cameraHeaderHud.js",
      "src/ui/screens/cameraHudMentor.js"
    ];
    for (const rel of uiFiles) {
      const src = readRel(rel).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(src, rel).not.toMatch(/парктроник|профиль движка|лунная мята|я один|снимает друг/i);
      expect(src, rel).not.toContain("\u00B7");
    }
    expect(WELCOME_STYLE_META.coatShort.mint).toBe("Лёд");
    expect(WELCOME_STYLE_META.coatLabels.mint).toBe("Лунный лёд");
  });

  it("AC-215: cache reset opens alertdialog warning about session shots; Cancel/Escape aborts; Confirm resets and reloads", async () => {
    vi.useFakeTimers();
    const env = setupWave2Dom();
    const resetSpy = vi
      .spyOn(diagSvc, "resetServiceWorkerCache")
      .mockResolvedValue({ ok: true, clearedCaches: 1, unregisteredWorkers: 1 });
    const [onToast, onReload] = [vi.fn(), vi.fn()];

    const root = document.createElement("section");
    const screen = createSettingsScreen(root, makeSettingsActions({ onToast, onReload }));
    screen.render(store.getState());

    const resetBtn = qEl(root, '[data-action="reset-sw-cache"]');
    resetBtn?.click();
    expect(resetSpy).not.toHaveBeenCalled();

    const dialog = qEl(root, '[role="alertdialog"]');
    expect(dialog?.hidden).toBe(false);
    expect(dialog?.textContent || "").toMatch(/снимк.*сесси/i);

    clickEl(root, '[data-action="cache-reset-cancel"]');
    expect(dialog?.hidden).toBe(true);
    expect(resetSpy).not.toHaveBeenCalled();

    resetBtn?.click();
    expect(dialog?.hidden).toBe(false);
    env.dispatchWin("keydown", { key: "Escape" });
    expect(dialog?.hidden).toBe(true);
    expect(resetSpy).not.toHaveBeenCalled();

    resetBtn?.click();
    clickEl(root, '[data-action="cache-reset-confirm"]');
    await vi.advanceTimersByTimeAsync(0);
    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(onToast).toHaveBeenCalledWith("Кэш сброшен — обновляю...");
    await vi.advanceTimersByTimeAsync(400);
    expect(onReload).toHaveBeenCalledTimes(1);
    screen.destroy();
  });

  it("AC-216: toastController renders clean toasts with 0 ✦ sparkles while preserving star option, queue, and Undo action", () => {
    vi.useFakeTimers();
    setupWave2Dom();
    const el = document.createElement("div");
    const toast = createToastController(el);

    toast.show("Ссылка скопирована", { star: true, durationMs: 1000 });
    expect(el.textContent).toBe("Ссылка скопирована");
    expect(el.textContent).not.toContain("✦");
    expect(qEl(el, ".toast-star")).toBeNull();

    toast.showCaptureToast({ mode: "auto", score: 88 });
    expect(el.textContent).toContain("88%");
    expect(el.textContent).not.toContain("✦");

    const onUndo = vi.fn();
    toast.show("Снимок удалён", { action: { label: "Отменить", onClick: onUndo } });
    clickEl(el, ".toast-action-btn");
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(toast.isVisible()).toBe(false);
    toast.destroy();
  });

  it("AC-217: Poses renders compact 1-row header (0 .hub-subbar) and TabBar renders SVG Compass on Ideas tab", () => {
    setupWave2Dom();
    const posesRoot = document.createElement("section");
    const posesScreen = createPosesScreen(posesRoot, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    posesScreen.render(store.getState());

    expect(qEl(posesRoot, ".hub-subbar")).toBeNull();
    const head = qEl(posesRoot, ".hub-head");
    expect(qEl(head, ".hub-count")).toBeTruthy();
    const seriesBtn = qEl(head, "#poses-btn-series");
    expect(seriesBtn?.getAttribute("aria-label")).toBe("Собрать подборку");
    expect(qEl(head, "#poses-btn-fav")).toBeTruthy();
    expect(qEl(head, "#poses-btn-upload")?.textContent?.trim()).toBe("Из фото");
    posesScreen.cleanup();

    const tabHost = document.createElement("div");
    const tabBar = createFloatingTabBar({ container: tabHost, onNavigate: vi.fn() });
    tabBar.render(store.getState());
    const ideasBtn = qEl(tabHost, '[data-tab="ideas"]');
    expect(Boolean(qEl(ideasBtn, "circle") && qEl(ideasBtn, "polygon"))).toBe(true);
    tabBar.destroy();
  });

  it("AC-218: Camera denied overlay shows recovery steps for permission error and clean copy for busy/not_found", () => {
    setupWave2Dom();
    const root = document.createElement("section");
    const cam = createCameraScreen(root, makeCamActions());

    const permInfo = classifyCameraError({ name: "NotAllowedError" });
    cam.setCameraErrorInfo(permInfo);
    store.updateRuntime({ cameraReady: false, cameraError: permInfo.message });
    cam.render(store.getState());
    const stepsEl = qEl(root, "#camera-error-steps");
    expect(qEl(root, "#camera-error-title")?.textContent).toBe("Нет доступа к камере");
    expect(stepsEl?.hidden).toBe(false);
    expect(stepsEl?.textContent || "").toMatch(/замк|АА/i);

    for (const [errName, expectedTitle] of [
      ["NotReadableError", "Камера занята"],
      ["NotFoundError", "Камера не найдена"]
    ]) {
      const info = classifyCameraError({ name: errName });
      cam.setCameraErrorInfo(info);
      store.updateRuntime({ cameraReady: false, cameraError: info.message });
      cam.render(store.getState());
      expect(qEl(root, "#camera-error-title")?.textContent).toBe(expectedTitle);
      expect(stepsEl?.hidden).toBe(true);
    }
    cam.cleanup();
  });

  it("AC-219: Welcome uses 4 compact steps while applying 4 coatings on Step 3, 85% title on Step 2, 0 парктроник, 0 ✦ on Step 4", () => {
    setupWave2Dom();
    expect(WELCOME_STYLE_META.coatOrder).toEqual(["opal", "sakura", "champagne", "mint"]);
    expect(WELCOME_STEP_COPY.s2Title).toContain("85%");
    expect(WELCOME_STEP_COPY.s2Title).not.toContain("88%");

    const root = document.createElement("div");
    const overlay = createWelcomeOverlay(root, { onExit: vi.fn() });
    overlay.open({ mode: "firstRun", initialStep: "v13-welcome-step3" });
    expect(qAll(root, "[data-style-coat]").map((p) => p.getAttribute("data-style-coat"))).toEqual([
      "opal",
      "sakura",
      "champagne",
      "mint"
    ]);

    overlay.goToStep("v13-welcome-step4", 1);
    const surpriseBtn = qEl(root, "#wb-s8-bubble-surprise");
    expect(surpriseBtn).toBeTruthy();
    expect(surpriseBtn?.textContent || "").not.toContain("✦");
    expect(fireEv(surpriseBtn, "click")).toBeTruthy();
    overlay.destroy();
  });
});
