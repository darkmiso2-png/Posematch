/* global document, localStorage */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCameraFramePipeline } from "../src/core/cameraFramePipeline.js";
import * as cameraHudLogic from "../src/core/cameraHudLogic.js";
import * as engineProfileLogic from "../src/core/engineProfileLogic.js";
import { createFacePoseEvaluator } from "../src/core/facePoseEvaluator.js";
import { mergeSettingsPatch, normalizeSettings } from "../src/core/settingsLogic.js";
import * as trackLogic from "../src/core/trackingModeLogic.js";
import { scheduleThemeChordCue } from "../src/services/audioUiCues.js";
import * as store from "../src/state/store.js";
import { createCameraFrameGates } from "../src/ui/cameraFrameGates.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import {
  SAMPLE_FACE_DATA,
  clickEl,
  fireEv,
  importOptional,
  makeSettingsActions,
  makeWave2Pose,
  qAll,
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

describe("Wave 2 Audit Polish — Frozen Acceptance Cases (AC-201..AC-209)", () => {
  it("AC-201: normalizes 4 coatings, shootingRole, showRefPip, friend+auto->manual, and rolls back on QuotaExceededError", () => {
    setupWave2Dom();
    const def = /** @type {any} */ (normalizeSettings({}));
    expect([def.coating, def.shootingRole, def.showRefPip]).toEqual(["opal", "solo", false]);
    for (const c of ["opal", "sakura", "champagne", "mint"]) {
      expect(normalizeSettings({ coating: c }).coating).toBe(c);
    }
    expect(normalizeSettings({ coating: "neon" }).coating).toBe("opal");
    expect(/** @type {any} */ (normalizeSettings({ shootingRole: "bad" })).shootingRole).toBe(
      "solo"
    );

    const friendAuto = /** @type {any} */ (
      normalizeSettings({ shootingRole: "friend", captureMode: "auto", showRefPip: true })
    );
    expect([friendAuto.shootingRole, friendAuto.captureMode, friendAuto.showRefPip]).toEqual([
      "friend",
      "manual",
      true
    ]);
    const friendBurst = /** @type {any} */ (
      mergeSettingsPatch(def, /** @type {any} */ ({ shootingRole: "friend", captureMode: "burst" }))
    );
    expect([friendBurst.shootingRole, friendBurst.captureMode]).toEqual(["friend", "burst"]);

    store.updateSettings({ coating: "opal" });
    const notifySpy = vi.fn();
    const unsub = store.subscribe(notifySpy);
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    const res = /** @type {any} */ (
      store.updateSettings(/** @type {any} */ ({ coating: "champagne" }))
    );
    expect(res).toMatchObject({ ok: false, quotaExceeded: true });
    expect(store.getState().settings.coating).toBe("opal");
    expect(notifySpy).toHaveBeenCalled();
    unsub();

    vi.stubGlobal("localStorage", undefined);
    const memRes = /** @type {any} */ (store.updateSettings({ coating: "sakura" }));
    expect(store.getState().settings.coating).toBe("sakura");
    expect(Boolean(memRes?.quotaExceeded)).toBe(false);
  });

  it("AC-202: keeps overlayStyle rules across tracking modes and strictly 1 active video model in basic profile", () => {
    const fn = trackLogic.resolveEffectiveCameraOverlayStyle;
    expect(fn({ trackingMode: "skeleton" }, "outline")).toBe("outline");
    expect(fn({ trackingMode: "silhouette" }, "photo")).toBe("photo");
    expect(fn({ trackingMode: "silhouette" }, "skeleton")).toBe("ghost");
    expect(fn({ trackingMode: "face" }, "photo")).toBe("photo");
    expect(fn({ trackingMode: "face" }, "ghost")).toBe("outline");
    expect(fn(null, "skeleton")).toBe("skeleton");
    expect(engineProfileLogic.resolveActiveVideoModel("basic", "face")).toBe("face");
    expect(engineProfileLogic.resolveActiveVideoModel("basic", "silhouette")).toBe("none");
    expect(engineProfileLogic.resolveActiveVideoModel("basic", "skeleton")).toBe("pose");
  });

  it("AC-203: suppresses auto-shutter in friend role (skeleton, face, burst) and formats friend hints cleanly", async () => {
    const roleLogic = await importOptional("../src/core/cameraRoleLogic.js");
    expect(roleLogic).toBeTruthy();

    expect(
      roleLogic.resolveRoleSwitchPatch({
        nextRole: "friend",
        currentCaptureMode: "auto",
        isSilhouette: false
      })
    ).toMatchObject({ shootingRole: "friend", captureMode: "manual" });
    expect(
      roleLogic.resolveRoleSwitchPatch({
        nextRole: "solo",
        currentCaptureMode: "manual",
        prevSoloCaptureMode: "auto",
        isSilhouette: true
      })
    ).toMatchObject({ shootingRole: "solo", captureMode: "manual" });
    expect(
      roleLogic.resolveRoleSwitchPatch({
        nextRole: "solo",
        currentCaptureMode: "manual",
        isSilhouette: false
      })
    ).toMatchObject({ shootingRole: "solo", captureMode: "auto" });

    expect(roleLogic.formatRoleCameraHint("Подними подбородок", "friend", "in_frame")).toBe(
      "Скажи модели: «Подними подбородок»"
    );
    expect(roleLogic.formatRoleCameraHint("Снимок сохранён!", "friend", "locked")).toBe(
      "Снимок сохранён!"
    );
    expect(roleLogic.formatRoleCameraHint("Держи позу", "friend", "locked")).toBe("Держи позу");
    expect(roleLogic.formatRoleCameraHint("", "friend", "in_frame")).toBe("");
    expect(roleLogic.formatRoleCameraHint("Шаг назад", "solo", "in_frame")).toBe("Шаг назад");

    const pose = makeWave2Pose();
    const skelDec = createCameraFramePipeline().evaluateFrame({
      ref: pose,
      userLandmarks: pose.landmarks,
      userWorldLandmarks: null,
      videoAspect: 0.75,
      mirrorCamera: false,
      dtMs: 100,
      timestamp: 1000,
      streamReady: true,
      isTimerRunning: false,
      settings: /** @type {any} */ ({
        ...normalizeSettings({ shootingRole: "friend", captureMode: "burst", threshold: 70 })
      }),
      overlayTransform: null,
      runtime: {
        mpStatus: "gpu",
        mpMessage: "",
        cameraReady: true,
        cameraError: null,
        holdMs: 790,
        shutterCooldownMs: 0
      }
    });
    expect([skelDec.shouldShoot, skelDec.holdMs]).toEqual([false, 0]);

    const faceRef = makeWave2Pose({ trackingMode: "face", faceData: { ...SAMPLE_FACE_DATA } });
    const faceDec = createFacePoseEvaluator().evaluateFaceFrame(
      /** @type {any} */ ({
        ref: faceRef,
        faceDetection: faceRef.faceData,
        dtMs: 100,
        timestamp: 1000,
        threshold: 70,
        captureMode: "burst",
        shootingRole: "friend",
        streamReady: true,
        isTimerRunning: false,
        prevHoldMs: 790,
        prevCooldownMs: 0
      })
    );
    expect([faceDec.shouldShoot, faceDec.holdMs]).toEqual([false, 0]);

    const qGateEval = vi.fn(() => ({
      blocked: false,
      yielded: false,
      reason: null,
      hintId: null,
      hint: ""
    }));
    const gates = createCameraFrameGates({
      shutterQualityGateService: /** @type {any} */ ({
        evaluate: qGateEval,
        reset: vi.fn(),
        dispose: vi.fn()
      }),
      faceLandmarkerService: /** @type {any} */ ({
        detectForVideo: vi.fn(() => ({ blendshapes: null })),
        dispose: vi.fn()
      }),
      lightSamplerService: /** @type {any} */ ({
        sample: vi.fn(() => null),
        reset: vi.fn(),
        dispose: vi.fn()
      })
    });
    const gatesRes = gates.evaluateGates(
      /** @type {any} */ ({
        decision: { mode: "detected", score: 95, shouldShoot: false, holdMs: 0, cooldownMs: 0 },
        ref: pose,
        video: {},
        preparedSource: null,
        candidates: [pose.landmarks],
        userLandmarks: pose.landmarks,
        threshold: 70,
        captureMode: "burst",
        shootingRole: "friend",
        isTimerRunning: false,
        dtMs: 100,
        now: 1000,
        lastTimestamp: 1000,
        engineProfile: "advanced"
      })
    );
    expect(gatesRes.gateBlocked).toBe(false);
    expect(qGateEval).toHaveBeenCalledWith(expect.objectContaining({ autoEnabled: false }));
    gates.dispose();
  });

  it("AC-204: maps HUD match tiers and status labels strictly keeping lock on score >= threshold", async () => {
    const roleLogic = await importOptional("../src/core/cameraRoleLogic.js");
    expect(roleLogic).toBeTruthy();

    for (const threshold of [70, 80, 85, 95]) {
      const check = (/** @type {number} */ score, /** @type {any} */ trackingState = "in_frame") =>
        cameraHudLogic.resolveHudMatchVisual({
          trackingState,
          score,
          threshold,
          hint: "Подсказка",
          hasCameraError: false
        });
      expect([check(44).tier, roleLogic.resolveHudStatusLabel(check(44).tier)]).toEqual([
        "search",
        "Наводим"
      ]);
      expect([check(45).tier, roleLogic.resolveHudStatusLabel(check(45).tier)]).toEqual([
        "hint",
        "Почти!"
      ]);
      expect(check(threshold - 1).tier).toBe("hint");
      const lock = check(threshold, "locked");
      expect([lock.tier, roleLogic.resolveHudStatusLabel(lock.tier)]).toEqual(["lock", "Готово!"]);
    }
    for (const st of /** @type {const} */ (["waiting", "free"])) {
      const v = cameraHudLogic.resolveHudMatchVisual({
        trackingState: st,
        score: 95,
        threshold: 80,
        hint: "",
        hasCameraError: false
      });
      expect(v.tier).not.toBe("lock");
    }
  });

  it("AC-205: getEngineProfileSubtitle returns honest RU descriptions with 0 middot", () => {
    const fn = /** @type {any} */ (engineProfileLogic).getEngineProfileSubtitle;
    expect(typeof fn).toBe("function");
    expect(fn("basic")).toBe("Базовый: лёгкий и быстрый — бережёт заряд телефона");
    expect(fn("advanced")).toBe("Продвинутый: контроль прохожих, света и мимики");
    expect(fn(undefined)).toBe("Базовый: лёгкий и быстрый — бережёт заряд телефона");
    expect(fn("unknown")).toBe("Базовый: лёгкий и быстрый — бережёт заряд телефона");
    expect(`${fn("basic")}${fn("advanced")}`).not.toContain("\u00B7");
  });

  it("AC-206: defines 4 coating palettes on html, smoky switch, glass segments, and champagne audio chord", () => {
    const [html, tokens, glass, controls, cards, welcomeOv] = [
      "index.html",
      "styles/tokens.css",
      "styles/glass.css",
      "styles/controls.css",
      "styles/settingsCards.css",
      "styles/welcomeOverlay.css"
    ].map(readRel);

    expect(html).toMatch(/<html\s+lang="ru"\s+data-coating="opal">/i);
    expect(tokens).toMatch(
      /\[data-coating\]\s*\{[^}]*--opal-rim:[^}]*--glass-shadow:[^}]*--pearl-shadow:/s
    );
    expect(tokens).toMatch(
      /\[data-coating="opal"\][^}]*--coat-c1:\s*#c7d2fe[^}]*--coat-c4:\s*#99f6e4/is
    );
    expect(tokens).toMatch(
      /\[data-coating="sakura"\][^}]*--coat-c1:\s*#fbcfe8[^}]*--coat-c2:\s*#f472b6/is
    );
    expect(tokens).toMatch(
      /\[data-coating="champagne"\][^}]*--coat-c1:\s*#fef3c7[^}]*--coat-c2:\s*#dda458/is
    );
    expect(tokens).toMatch(
      /\[data-coating="mint"\][^}]*--coat-c1:\s*#f1f5f9[^}]*--coat-c2:\s*#72b8f8/is
    );
    expect(tokens).not.toMatch(/\[data-coating="mint"\][^}]*#99f6e4/is);

    expect(glass).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*:root/s);
    expect(welcomeOv).not.toContain("--opal-rim:");
    expect(controls).toMatch(/\.switch\.is-on\s*\{[^}]*color-mix\(/s);
    expect(controls).toMatch(/\[data-coating="opal"\]\s*\.switch\.is-on\s*\{[^}]*#c7d2fe/is);
    expect(controls).toMatch(/\.switch\.is-on::after\s*\{[^}]*#fff(?:fff)?/is);
    expect(controls).toMatch(/\.seg-sliding-thumb\s*\{[^}]*var\(--coat-/s);
    expect(controls).toMatch(
      /\.app-toast\.is-show\.is-interactive\s*\{[^}]*pointer-events:\s*auto/s
    );
    expect(cards).toMatch(/repeat\(\s*4\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)/);
    for (const css of [tokens, glass, controls, cards, welcomeOv]) {
      expect(css).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }

    const playChamp = vi.fn();
    const playOpal = vi.fn();
    scheduleThemeChordCue(
      /** @type {any} */ ({ now: () => 0, playTone: playChamp }),
      /** @type {any} */ ({}),
      "kalimba",
      /** @type {any} */ ("champagne")
    );
    scheduleThemeChordCue(
      /** @type {any} */ ({ now: () => 0, playTone: playOpal }),
      /** @type {any} */ ({}),
      "kalimba",
      "opal"
    );
    expect(playChamp.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(playChamp.mock.calls.map((c) => c[2])).not.toEqual(playOpal.mock.calls.map((c) => c[2]));
  });

  it("AC-207: Settings places 4-lens coating card at top, collapses disabled subrows, updates vocabulary, toasts quota error", () => {
    setupWave2Dom();
    store.updateSettings({
      coating: "opal",
      voiceHints: false,
      audioFxEnabled: false,
      engineProfile: "basic"
    });
    const root = document.createElement("section");
    const onToast = vi.fn();
    const screen = createSettingsScreen(root, makeSettingsActions({ onToast }));
    screen.render(store.getState());

    const scrollKids = Array.from(qEl(root, ".settings-scroll")?.children || []);
    expect(scrollKids[0]?.classList.contains("sec-head")).toBe(true);
    expect(scrollKids[1]?.classList.contains("coating-card")).toBe(true);
    const coatBtns = qAll(root, "[data-coating]");
    expect(coatBtns.map((b) => b.getAttribute("data-coating"))).toEqual([
      "opal",
      "sakura",
      "champagne",
      "mint"
    ]);
    expect(coatBtns.map((b) => b.textContent?.trim())).toEqual([
      "Опал",
      "Сакура",
      "Шампань",
      "Лунный лёд"
    ]);
    expect(scrollKids[1]?.textContent || "").not.toContain("Тема:");

    const allText = root.textContent || "";
    expect(allText).toContain("Сигналы наведения");
    expect(allText).toContain("Точность распознавания");
    expect(allText).toContain("Базовый: лёгкий и быстрый — бережёт заряд телефона");
    expect(allText).not.toMatch(/парктроник|профиль движка|лунная мята/i);

    const subrows = qAll(root, ".set-voice-subrow");
    expect(subrows.length).toBeGreaterThanOrEqual(3);
    for (const row of subrows)
      expect(row.hidden || row.classList.contains("is-collapsed")).toBe(true);

    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    clickEl(root, '[data-coating="champagne"]');
    expect(store.getState().settings.coating).toBe("opal");
    expect(onToast).toHaveBeenCalledWith(expect.any(String), { tone: "error" });
    screen.destroy();
  });

  it("AC-208: Calibration removes layer dock, preserves camera overlayStyle, and enforces B5 inline name buffer", () => {
    vi.useFakeTimers();
    const env = setupWave2Dom();
    store.updateSettings({ overlayStyle: "ghost" });
    const pose = makeWave2Pose({ id: "saved-c1", name: "Исходная поза" });
    store.getState().savedCalibrations = [pose];
    store.openCalibrationDraft(pose);

    const root = document.createElement("section");
    const onOpenShareQr = vi.fn();
    const screen = createCalibrationScreen(root, { onOpenShareQr });
    screen.render(store.getState());

    expect(qAll(root, ".calib-layer-btn")).toHaveLength(0);
    expect(qEl(root, ".calib-layer-dock")).toBeNull();
    const head = qEl(root, ".calib-head");
    const titleBtn = /** @type {HTMLButtonElement | null} */ (qEl(head, "#calib-title-btn"));
    const nameInput = /** @type {HTMLInputElement | null} */ (qEl(head, "#calib-name-input"));
    const backBtn = qEl(root, "#calib-btn-cancel");
    const confirmBtn = qEl(root, "#calib-btn-confirm");
    const qrBtn = qEl(root, "#calib-btn-qr");
    expect(Boolean(titleBtn && nameInput)).toBe(true);
    expect(qEl(root, ".calib-actions #calib-name-input")).toBeNull();

    const setItemSpy = vi.spyOn(localStorage, "setItem");
    titleBtn?.click();
    if (nameInput) nameInput.value = "Черновое имя";
    fireEv(nameInput, "input");
    vi.advanceTimersByTime(500);
    expect(setItemSpy).toHaveBeenCalledTimes(0);
    expect(store.getState().draftCalibration?.name).toBe("Исходная поза");

    fireEv(nameInput, "keydown", { key: "Escape" });
    expect(setItemSpy).toHaveBeenCalledTimes(0);
    expect(titleBtn?.focus).toHaveBeenCalled();

    titleBtn?.click();
    if (nameInput) nameInput.value = "Отменённое имя";
    fireEv(backBtn, "pointerdown", { button: 0 });
    fireEv(nameInput, "blur", { relatedTarget: null });
    backBtn?.click();
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    store.openCalibrationDraft(pose);
    screen.render(store.getState());
    titleBtn?.click();
    if (nameInput) nameInput.value = "Новое имя";
    fireEv(backBtn, "pointerdown", { button: 0 });
    env.dispatchDoc("pointerup", { target: root });
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(store.getState().draftCalibration?.name).toBe("Новое имя");

    setItemSpy.mockClear();
    setItemSpy.mockImplementation(() => {
      throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
    });
    titleBtn?.click();
    if (nameInput) nameInput.value = "Сбойное имя";
    fireEv(nameInput, "blur", { relatedTarget: null });
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(store.getState().draftCalibration?.name).toBe("Новое имя");
    confirmBtn?.click();
    qrBtn?.click();
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(onOpenShareQr).not.toHaveBeenCalled();
    expect(qEl(root, "#calib-notice")?.hidden).toBe(false);

    setItemSpy.mockRestore();
    clickEl(root, ".app-notice-close");
    confirmBtn?.click();
    expect(store.getState().settings.overlayStyle).toBe("ghost");

    const calibCss = readRel("styles/calibration.css");
    const modeCss = readRel("styles/calibrationMode.css");
    expect(calibCss).toMatch(/overflow:\s*clip/);
    expect(calibCss + modeCss).toMatch(/:focus:not\(:focus-visible\)/);
    expect(modeCss).toMatch(/\.calib-mode-controls\s*\{[^}]*height:\s*auto/s);
    expect(readRel("src/ui/screens/calibrationMentorView.js")).toContain("Л ↔ П");
    screen.cleanup();
  });

  it("AC-209: computes photo-aligned HUD insets, disconnects ResizeObserver on cleanup, prevents pitch scroll jump", async () => {
    const env = setupWave2Dom();
    const hudGeo = await importOptional("../src/core/calibrationHudGeometry.js");
    expect(hudGeo).toBeTruthy();

    const se = hudGeo.computeCalibrationHudInsets({
      stageWidth: 375,
      stageHeight: 420,
      canvasLeft: 44,
      canvasWidth: 287
    });
    expect(se.leftPx).toBeGreaterThanOrEqual(44);
    expect(se.rightPx).toBeGreaterThanOrEqual(44);
    expect(
      hudGeo.computeCalibrationHudInsets({
        stageWidth: Number.NaN,
        stageHeight: 0,
        canvasLeft: Number.NaN,
        canvasWidth: 0
      })
    ).toEqual({ leftPx: 10, rightPx: 10 });

    store.openCalibrationDraft(makeWave2Pose({ id: "pitch-pose" }));
    const root = document.createElement("section");
    const screen = createCalibrationScreen(root);
    screen.render(store.getState());
    root.scrollTop = 0;
    clickEl(root, "#calib-btn-pitch");
    expect(root.scrollTop).toBe(0);
    expect(env.resizeObservers.length).toBeGreaterThanOrEqual(1);
    screen.cleanup();
    expect(env.resizeObservers.some((ro) => ro.disconnect.mock.calls.length > 0)).toBe(true);
  });
});
