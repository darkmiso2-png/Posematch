/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatCalibrationHeaderSubtitle } from "../src/core/calibrationFramingLogic.js";
import {
  CALIBRATION_FRAMING_OPTIONS,
  createCalibrationSnapshot
} from "../src/core/calibrationLoupeLogic.js";
import { formatTargetPitchPillLabel } from "../src/core/pitchGuidanceLogic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  isDraftNoHumanBlocked,
  resolveInitialCalibrationTrackingMode,
  validateCalibrationForMode
} from "../src/core/trackingModeLogic.js";
import * as audioFxBasket2 from "../src/services/audioFxBasket2.js";
import {
  cancelCalibrationDraft,
  clearActivePose,
  deleteSavedCalibration,
  getState,
  navigateTo,
  openCalibrationDraft,
  updateSettings
} from "../src/state/store.js";
import * as squircleMascotMod from "../src/ui/squircleMascot.js";
import { renderCalibrationStageCanvas } from "../src/ui/screens/calibrationCanvasRenderer.js";
import {
  CALIBRATION_MENTOR_TIPS,
  getPitchMentorTipKey
} from "../src/ui/screens/calibrationMentorView.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const CTX_FNS =
  "clearRect fillRect save restore translate scale clip drawImage beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill fillText setLineDash".split(
    " "
  );

function makeCtxSpy() {
  const ctx = Object.fromEntries(CTX_FNS.map((k) => [k, vi.fn()]));
  return Object.assign(ctx, {
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round"
  });
}

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] @returns {import("../src/core/types.js").PoseReference} */
function makeDraft(o = {}) {
  const lms = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "b2-calib-1",
    name: "Тест Корзина 2",
    source: "upload",
    category: "saved",
    framing: "full",
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,AAA",
    photoUrl: "data:image/jpeg;base64,AAA",
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: cloneLandmarks(lms),
    autoDetected: true,
    trackingMode: "skeleton",
    createdAt: 1700000000000,
    ...o
  });
}

/** @param {string} css */
function findUnwrappedHovers(css) {
  /** @type {string[]} */
  const bad = [];
  let depth = 0;
  let hoverDepth = -1;
  for (const line of css.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/)) {
    if (/@media[^{]*hover\s*:\s*hover/i.test(line)) hoverDepth = depth + 1;
    if (/:hover\b/.test(line) && (hoverDepth < 0 || depth < hoverDepth)) bad.push(line.trim());
    for (const ch of line) {
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        if (depth === hoverDepth) hoverDepth = -1;
        depth = Math.max(0, depth - 1);
      }
    }
  }
  return bad;
}

describe("Basket 2 Calibration — Variant A (0-human empty state) & Variant B (modes/pitch/mentor)", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof makeCtxSpy>} */
  let stageCtx;
  /** @type {any[]} */
  let createdImgs;
  /** @type {string[]} */
  const createdIds = [];

  beforeEach(() => {
    installPosesMinimalDom();
    stageCtx = makeCtxSpy();
    createdImgs = [];
    const origCreate = document.createElement.bind(document);
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      if (tag === "canvas") {
        el.getContext = () => stageCtx;
        el.toDataURL = () => "data:image/jpeg;base64,BAKED";
      }
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420 });
      return el;
    };
    /** @type {any} */ (document).querySelector = () => root;
    /** @type {any} */ (window).getComputedStyle = () => ({
      getPropertyValue: (/** @type {string} */ prop) =>
        prop === "--coat-c1" ? "#c7d2fe" : prop === "--coat-c2" ? "#f9a8d4" : ""
    });
    vi.stubGlobal("Image", function MockImage() {
      const img = { naturalWidth: 360, naturalHeight: 480, onload: null, onerror: null };
      createdImgs.push(img);
      return img;
    });
    root = document.createElement("section");
    root.id = "screen-calibration";
    updateSettings({ overlayStyle: "skeleton", overlayOpacity: 62, audioFxEnabled: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    cancelCalibrationDraft();
    clearActivePose();
    while (createdIds.length > 0) deleteSavedCalibration(/** @type {string} */ (createdIds.pop()));
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Variant A: blocks 0-human draft with puzzled Pozy card, 0 stickman on canvas, locks controls & supports opt-in manual unlock", () => {
    const emptyLms = createDefaultSkeleton().map((p) => ({ ...p, visibility: 0 }));
    const noHumanDraft = makeDraft({
      id: "no-human-pc-1",
      autoDetected: false,
      noHumanDetected: true,
      landmarks: emptyLms,
      autoLandmarks: cloneLandmarks(emptyLms)
    });

    expect(isDraftNoHumanBlocked(noHumanDraft)).toBe(true);
    expect(resolveInitialCalibrationTrackingMode(noHumanDraft)).toBe("skeleton");
    expect(validateCalibrationForMode(emptyLms, "skeleton", null, true).ok).toBe(false);

    /** @type {Array<ReturnType<typeof vi.fn>>} */
    const destroySpies = [];
    const origMascot = squircleMascotMod.createSquircleMascot;
    vi.spyOn(squircleMascotMod, "createSquircleMascot").mockImplementation((opts) => {
      const inst = origMascot(opts);
      const spy = vi.fn(() => inst.destroy());
      destroySpies.push(spy);
      return { ...inst, destroy: spy };
    });
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const onOpenShareQr = vi.fn();
    const onOpenUploadPhoto = vi.fn();

    const screen = createCalibrationScreen(root, { onOpenShareQr, onOpenUploadPhoto });
    openCalibrationDraft(noHumanDraft);
    screen.render(getState());

    // Clean photo ONLY on canvas (0 skeleton lines, 0 joint arcs, 0 shoulder badges)
    const mockImg = /** @type {any} */ ({ naturalWidth: 360, naturalHeight: 480 });
    const cleanCtx = makeCtxSpy();
    renderCalibrationStageCanvas(/** @type {any} */ (cleanCtx), {
      img: mockImg,
      width: 320,
      height: 420,
      landmarks: createDefaultSkeleton(),
      activeJointIdx: -1,
      isMirrored: false,
      palette: { c1: "#c7d2fe", c2: "#f9a8d4" },
      noHumanDetected: true
    });
    expect(cleanCtx.drawImage).toHaveBeenCalledTimes(1);
    expect([
      cleanCtx.stroke.mock.calls.length,
      cleanCtx.arc.mock.calls.length,
      cleanCtx.fillText.mock.calls.length
    ]).toEqual([0, 0, 0]);

    // Empty-state card visible with puzzled Pozy & warm RU copy
    const card = root.querySelector("#calib-no-human-card");
    expect(card.hidden).toBe(false);
    expect(card.querySelector(".pozy-squircle")?.dataset.emotion).toBe("puzzled");
    expect(card.querySelector(".calib-no-human-title")?.textContent).toBe(
      "Не нашёл человека на фото"
    );
    expect(root.querySelector("#calib-subtitle").textContent).toBe("Человек не найден");

    // Controls, CTA, mode tabs, pitch & name input locked; QR soft-disabled & explains via Pozy
    expect([
      root.querySelector("#calib-btn-confirm").disabled,
      root.querySelector("#calib-mode-skeleton").disabled,
      root.querySelector("#calib-mode-silhouette").disabled,
      root.querySelector("#calib-mode-face").disabled,
      root.querySelector("#calib-btn-pitch").disabled,
      root.querySelector("#calib-btn-mirror").disabled,
      root.querySelector("#calib-btn-reset").disabled,
      root.querySelector("#calib-name-input").disabled,
      root.querySelector("#calib-btn-qr").disabled,
      root.querySelector("#calib-btn-qr").getAttribute("aria-disabled"),
      root.querySelector("#calib-btn-qr").classList.contains("is-soft-disabled")
    ]).toEqual([true, true, true, true, true, true, true, true, false, "true", true]);

    root.querySelector("#calib-btn-qr").click();
    expect(onOpenShareQr).not.toHaveBeenCalled();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS.qr_locked_nohuman
    );

    // Primary Pearl CTA "Выбрать другое фото" calls onOpenUploadPhoto callback when supplied
    root.querySelector("#calib-btn-pick-other").click();
    expect(onOpenUploadPhoto).toHaveBeenCalledTimes(1);

    // Secondary opt-in "Расставить вручную" clears noHumanDetected, populates default skeleton & unlocks editor
    mentorSpy.mockClear();
    root.querySelector("#calib-btn-manual-place").click();
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    expect(draft.noHumanDetected).toBe(false);
    expect(card.hidden).toBe(true);
    expect([
      root.querySelector("#calib-btn-confirm").disabled,
      root.querySelector("#calib-mode-skeleton").disabled,
      root.querySelector("#calib-btn-pitch").disabled,
      root.querySelector("#calib-btn-qr").getAttribute("aria-disabled"),
      root.querySelector("#calib-name-input").disabled
    ]).toEqual([false, false, false, "false", false]);
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS.manual_unlocked
    );

    // After opt-in unlock, saving succeeds
    root.querySelector("#calib-btn-confirm").click();
    expect(getState().activeReference?.id).toBe("no-human-pc-1");
    createdIds.push("no-human-pc-1");

    // Cleanup destroys all 3 mascots (unclump + mentor strip + lazy noHuman)
    expect(destroySpies).toHaveLength(3);
    screen.cleanup();
    expect(destroySpies.every((s) => s.mock.calls.length === 1)).toBe(true);
    expect(root.querySelector("#calib-hint-pozy").querySelector(".pozy-squircle")).toBeNull();

    // Re-enter after cleanup remounts mentor strip & no-human mascots cleanly, then destroys them again
    openCalibrationDraft(makeDraft({ id: "no-human-reenter", noHumanDetected: true }));
    screen.render(getState());
    expect(
      root.querySelector("#calib-hint-pozy").querySelector(".pozy-squircle")?.dataset.emotion
    ).toBe("puzzled");
    expect(
      root.querySelector("#calib-no-human-card").querySelector(".pozy-squircle")?.dataset.emotion
    ).toBe("puzzled");
    expect(destroySpies).toHaveLength(5);
    screen.cleanup();
    expect(destroySpies[3]).toHaveBeenCalledTimes(1);
    expect(destroySpies[4]).toHaveBeenCalledTimes(1);
  });

  it("Variant A fallback: Выбрать другое фото closes draft and navigates to hub when onOpenUploadPhoto is omitted", () => {
    navigateTo("camera");
    const screen = createCalibrationScreen(root);
    openCalibrationDraft(makeDraft({ id: "no-human-fallback", noHumanDetected: true }));
    screen.render(getState());

    root.querySelector("#calib-btn-pick-other").click();
    expect(getState().draftCalibration).toBeNull();
    expect(getState().currentScreen).toBe("hub");
    screen.cleanup();
  });

  it("Variant B: supports Крупно/Линии renames, full Undo with currentFraming, live QR sync/soft-disabled, floating ∠ Ракурс & 1-tap Pozy mentor", async () => {
    vi.useFakeTimers();
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const onOpenShareQr = vi.fn();
    const detectFace = vi.fn().mockResolvedValue({ found: false, faceData: null });
    const screen = createCalibrationScreen(root, {
      onOpenShareQr,
      detectFaceOnImage: detectFace
    });

    expect(CALIBRATION_FRAMING_OPTIONS.map((o) => o.label)).toEqual([
      "Полный",
      "По пояс",
      "Крупно"
    ]);
    expect(formatCalibrationHeaderSubtitle("closeup", "closeup")).toBe("Крупно");
    expect([null, -15, 0, 15].map(formatTargetPitchPillLabel)).toEqual([
      "Ракурс",
      "−15°",
      "0°",
      "+15°"
    ]);
    expect(getPitchMentorTipKey(-15)).toBe("pitch_-15");
    expect(
      createCalibrationSnapshot(createDefaultSkeleton(), false, false, 0, "waist")
    ).toMatchObject({ targetPitchDeg: 0, currentFraming: "waist" });

    const clumped = createDefaultSkeleton();
    clumped[15] = { x: 0.55, y: 0.55, visibility: 1 };
    clumped[23] = { x: 0.55, y: 0.55, visibility: 1 };
    openCalibrationDraft(
      makeDraft({
        id: "b2-var-b",
        source: "upload",
        autoDetected: true,
        framing: "full",
        landmarks: clumped,
        autoLandmarks: cloneLandmarks(clumped)
      })
    );
    screen.render(getState());

    // Zero dead non-clickable stamps
    expect(root.querySelector("#calib-status-chip")).toBeNull();
    expect(root.innerHTML).not.toContain("Ориентиры лица");
    expect(root.innerHTML).not.toContain("Контур фигуры");

    // Floating ∠ Ракурс inside .calib-hud-top
    expect(root.querySelector(".calib-hud-top #calib-btn-pitch")).not.toBeNull();
    expect(root.querySelector(".calib-hud-top .calib-framing-bar")).not.toBeNull();
    expect(Array.from(root.querySelectorAll(".calib-layer-btn")).map((b) => b.textContent)).toEqual(
      ["Контур", "Линии", "Призрак"]
    );

    // Interactive unclump pill body tap explains via Pozy + playMentorTip(true)
    root.querySelector("#calib-unclump-body").click();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS.unclump
    );

    // Floating ∠ Ракурс cycles & plays playMentorTip(true) + updates strip
    mentorSpy.mockClear();
    root.querySelector("#calib-btn-pitch").click();
    expect(root.querySelector("#calib-pitch-label").textContent).toBe("−15°");
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS["pitch_-15"]
    );

    // 1-tap Pozy mentor strip cycles tips with temporary wink + playMentorTip(true)
    mentorSpy.mockClear();
    const strip = root.querySelector("#calib-info-label");
    strip.click();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(strip.querySelector(".pozy-squircle")?.dataset.emotion).toBe("wink");
    vi.advanceTimersByTime(700);
    expect(strip.querySelector(".pozy-squircle")?.dataset.emotion).toBe("happy");

    // Full Undo restores currentFraming + syncs draft.framing before QR opens
    const framingBtns = Array.from(root.querySelectorAll(".calib-framing-btn"));
    const waistBtn = framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "waist");
    const closeupBtn = framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "closeup");
    waistBtn.click();
    closeupBtn.click();
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    expect(draft.framing).toBe("closeup");

    // Undo steps back closeup -> waist
    root.querySelector("#calib-btn-undo").click();
    expect(draft.framing).toBe("waist");
    expect(waistBtn.classList.contains("is-active")).toBe(true);

    // Undo button uses fixed curved back arrow icon distinct from reset
    const undoPaths = Array.from(
      root.querySelector("#calib-btn-undo").querySelectorAll("path")
    ).map((/** @type {any} */ p) => p.getAttribute("d"));
    expect(undoPaths).toContain("M9 14L4 9l5-5");

    // QR opens with synced trackingMode & framing
    root.querySelector("#calib-btn-qr").click();
    expect(onOpenShareQr).toHaveBeenCalledWith("b2-var-b");
    expect([draft.trackingMode, draft.framing]).toEqual(["skeleton", "waist"]);

    // Reset restores initial framing (full) as well as pitch
    root.querySelector("#calib-btn-reset").click();
    expect(draft.framing).toBe("full");
    expect(root.querySelector("#calib-pitch-label").textContent).toBe("Ракурс");

    // Switching to Silhouette syncs draft.trackingMode & soft-disables QR with Pozy explanation
    onOpenShareQr.mockClear();
    mentorSpy.mockClear();
    root.querySelector("#calib-mode-silhouette").click();
    expect(draft.trackingMode).toBe("silhouette");
    expect(root.querySelector("#calib-btn-qr").getAttribute("aria-disabled")).toBe("true");
    root.querySelector("#calib-btn-qr").click();
    expect(onOpenShareQr).not.toHaveBeenCalled();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS.qr_locked_mode
    );

    // Empty Portrait disables Овал|Оси, Отразить, ∠ Ракурс, Сброс, CTA consistently
    root.querySelector("#calib-mode-face").click();
    createdImgs.at(-1)?.onload?.();
    await Promise.resolve();
    await Promise.resolve();
    screen.render(getState());
    expect([
      root.querySelector("#calib-face-style-oval").disabled,
      root.querySelector("#calib-btn-mirror").disabled,
      root.querySelector("#calib-btn-pitch").disabled,
      root.querySelector("#calib-btn-reset").disabled,
      root.querySelector("#calib-btn-confirm").disabled,
      root.querySelector("#calib-btn-qr").getAttribute("aria-disabled")
    ]).toEqual([true, true, true, true, true, "true"]);

    // Sparse skeleton soft-disables QR with sparse tip
    root.querySelector("#calib-mode-skeleton").click();
    for (const pt of draft.landmarks) pt.visibility = 0;
    screen.render(getState());
    mentorSpy.mockClear();
    root.querySelector("#calib-btn-qr").click();
    expect(onOpenShareQr).not.toHaveBeenCalled();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#calib-framing-hint-text").textContent).toBe(
      CALIBRATION_MENTOR_TIPS.qr_locked_sparse
    );

    screen.cleanup();
  });

  it("enforces static guardrails: 0 middle dots, 0 #34D399, 100% @media(hover), Opal Layer 2, DOM-free core & <=350 lines", () => {
    const coreFiles = [
      "src/core/trackingModeLogic.js",
      "src/core/calibrationLoupeLogic.js",
      "src/core/calibrationFramingLogic.js",
      "src/core/pitchGuidanceLogic.js"
    ];
    const uiFiles = [
      "src/ui/screens/calibrationScreen.js",
      "src/ui/screens/calibrationDomBuilder.js",
      "src/ui/screens/calibrationModeDom.js",
      "src/ui/screens/calibrationModeSync.js",
      "src/ui/screens/calibrationPortraitDom.js",
      "src/ui/screens/calibrationToolbarDom.js",
      "src/ui/screens/calibrationStageSync.js",
      "src/ui/screens/calibrationScreenBindings.js",
      "src/ui/screens/calibrationToolBindings.js",
      "src/ui/screens/calibrationCanvasRenderer.js",
      "src/ui/screens/calibrationMentorView.js"
    ];
    const cssFiles = [
      "styles/calibration.css",
      "styles/calibrationMode.css",
      "styles/calibrationTools.css",
      "styles/calibrationUnclump.css"
    ];

    for (const rel of coreFiles) {
      const src = fs.readFileSync(path.resolve(rel), "utf8");
      expect(src, `${rel} DOM-free`).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    }

    for (const rel of [...coreFiles, ...uiFiles, ...cssFiles]) {
      const src = fs.readFileSync(path.resolve(rel), "utf8");
      const lines = src.split(/\r?\n/).length;
      expect(lines, `${rel} <= 350`).toBeLessThanOrEqual(350);
      expect(src, `${rel} zero middle dot`).not.toContain("\u00B7");
      expect(src, `${rel} zero emerald`).not.toMatch(/#34d399|52,\s*211,\s*153|#00e676/i);
    }

    for (const rel of cssFiles) {
      const css = fs.readFileSync(path.resolve(rel), "utf8");
      expect(findUnwrappedHovers(css), `${rel} hovers`).toEqual([]);
    }

    const calCss = fs.readFileSync(path.resolve("styles/calibration.css"), "utf8");
    const modeCss = fs.readFileSync(path.resolve("styles/calibrationMode.css"), "utf8");
    const toolsCss = fs.readFileSync(path.resolve("styles/calibrationTools.css"), "utf8");
    const unclumpCss = fs.readFileSync(path.resolve("styles/calibrationUnclump.css"), "utf8");
    expect(calCss).toContain("padding: 8px 8px 6px;");
    expect(calCss).not.toContain("padding: 48px");
    expect(modeCss).not.toContain("top: 52px");
    expect(modeCss).not.toContain("padding-top: 12px");
    expect(toolsCss).not.toMatch(/\.calib-layer-thumb\s*\{[^}]*var\(--pearl\)/s);
    expect(unclumpCss).toMatch(/\.calib-no-human-card\s*\{[^}]*backdrop-filter:\s*none;/s);
  });
});
