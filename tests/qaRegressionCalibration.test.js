/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CALIBRATION_FRAMING_SELECTOR_OPTIONS,
  computeLoupePosition,
  computeLoupeSampleViewport,
  getExcludedJointsForFraming,
  resolveCalibrationFraming
} from "../src/core/calibrationLoupeLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  cancelCalibrationDraft,
  deleteSavedCalibration,
  getState,
  navigateTo,
  openCalibrationDraft
} from "../src/state/store.js";
import {
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "../src/ui/screens/calibrationCanvasRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function createCanvasCtxSpy() {
  /** @type {string[]} */
  const fillStyles = [];
  /** @type {string[]} */
  const strokeStyles = [];
  return {
    fillStyles,
    strokeStyles,
    set fillStyle(val) {
      fillStyles.push(String(val));
    },
    set strokeStyle(val) {
      strokeStyles.push(String(val));
    },
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    ellipse: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn()
  };
}

/** @param {string} type @param {{ clientX: number, clientY: number }} props */
const makePointerEvent = (type, props) => ({
  type,
  pointerId: 1,
  pointerType: "touch",
  button: 0,
  clientX: props.clientX,
  clientY: props.clientY
});

describe("QA Wave 4 Calibration regressions (BUG-55, BUG-56, BUG-49, BUG-50)", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof createCanvasCtxSpy>} */
  let stageCtx;
  /** @type {ReturnType<typeof createCanvasCtxSpy>} */
  let loupeCtx;

  beforeEach(() => {
    installPosesMinimalDom();
    stageCtx = createCanvasCtxSpy();
    loupeCtx = createCanvasCtxSpy();

    const origCreate = document.createElement;
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      if (tag === "canvas") {
        el.getContext = () => (el.className === "calib-loupe-canvas" ? loupeCtx : stageCtx);
      }
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 460 });
      return el;
    };
    /** @type {any} */ (document).querySelector = () => root;
    /** @type {any} */ (window).getComputedStyle = () => ({
      getPropertyValue: (/** @type {string} */ prop) =>
        prop === "--coat-c1" ? "#fbcfe8" : prop === "--coat-c2" ? "#fde68a" : ""
    });
    vi.stubGlobal(
      "Image",
      class MockImage {
        constructor() {
          this.naturalWidth = 360;
          this.naturalHeight = 460;
        }
        set src(_v) {}
      }
    );

    root = document.createElement("section");
    root.id = "screen-calibration";
  });

  afterEach(() => {
    cancelCalibrationDraft();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("BUG-55: keeps .calib-stage flexible (min-height: 0) so hidden joints never push CTA off-screen", () => {
    const cssMain = fs.readFileSync(path.resolve("styles/calibration.css"), "utf8");
    const cssTools = fs.readFileSync(path.resolve("styles/calibrationTools.css"), "utf8");

    expect(cssMain).not.toContain("min-height: 300px");
    expect(cssMain).toMatch(/\.calib-stage\s*\{[^}]*flex:\s*1\s+1\s+0;\s*min-height:\s*0;/s);
    expect(cssMain).toMatch(/#calib-canvas\s*\{[^}]*max-height:\s*100%;/s);
    expect(cssTools).toMatch(
      /\.calib-hidden-chips\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;/s
    );

    const screen = createCalibrationScreen(root);
    const preset = getState().presets[0];
    openCalibrationDraft(preset);
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    draft.landmarks[15].visibility = 0;
    draft.landmarks[16].visibility = 0;
    draft.landmarks[27].visibility = 0;
    screen.render(getState());

    expect(root.querySelector(".calib-hidden-box")?.hidden).toBe(false);
    expect(root.querySelector("#calib-hidden-count")?.textContent).toBe("3");
    expect(root.querySelector("#calib-name-input")).not.toBeNull();
    expect(root.querySelector("#calib-btn-confirm")).not.toBeNull();
  });

  it("BUG-56: offsets loupe ~88px above/below, removes center overexposure & yellow ring, pads edge sampling", () => {
    const cssTools = fs.readFileSync(path.resolve("styles/calibrationTools.css"), "utf8");
    expect(cssTools).not.toContain("var(--coat-c2),");
    expect(cssTools).toContain("var(--coat-rim-1)");
    expect(cssTools).toContain("var(--coat-rim-4)");
    expect(cssTools).toContain("transparent 72%");

    const above = computeLoupePosition(180, 260, 360, 460);
    expect(above).toMatchObject({ x: 180, y: 172, verticalSide: "above" });

    const below = computeLoupePosition(180, 70, 360, 460);
    expect(below).toMatchObject({ x: 180, y: 158, verticalSide: "below" });

    const shortStage = computeLoupePosition(180, 120, 360, 220);
    expect(shortStage.verticalSide).toBe("above");

    const vp = computeLoupeSampleViewport(0.02, 0.5, 360, 460, 112, 2.6);
    expect(vp.minX).toBeLessThan(0);

    const screen = createCalibrationScreen(root);
    openCalibrationDraft(getState().presets[0]);
    screen.render(getState());

    const skel = createDefaultSkeleton();
    skel[15].x = 0.02;
    const mockImg = /** @type {HTMLImageElement} */ (
      /** @type {unknown} */ ({ naturalWidth: 360, naturalHeight: 460 })
    );
    updateCalibrationLoupeOverlay({
      loupeEl: root.querySelector("#calib-loupe"),
      stageEl: root.querySelector("#calib-stage"),
      canvas: root.querySelector("#calib-canvas"),
      loupeCtx: /** @type {any} */ (loupeCtx),
      img: mockImg,
      landmarks: skel,
      activeJointIdx: 15,
      isMirrored: false,
      palette: { c1: "#fbcfe8", c2: "#fde68a" },
      framing: "full",
      layerMode: "skeleton"
    });

    // Edge-pad strips + main image draw = 5 drawImage calls (no vertical edge clip)
    expect(loupeCtx.drawImage).toHaveBeenCalledTimes(5);
    // No white center overexposure halo/blob inside loupe
    expect(loupeCtx.fillStyles).not.toContain("rgba(255, 255, 255, 0.24)");
    expect(loupeCtx.fillStyles).not.toContain("#FFFFFF");
    expect(loupeCtx.clip).toHaveBeenCalled();
  });

  it("BUG-49: adds Auto framing tab, dims excluded joints for waist/closeup, and toggles is-closeup-zoom", () => {
    expect(CALIBRATION_FRAMING_SELECTOR_OPTIONS.map((o) => o.key)).toEqual([
      "auto",
      "full",
      "waist",
      "closeup"
    ]);
    expect([...getExcludedJointsForFraming("waist")]).toEqual([25, 26, 27, 28]);
    expect([...getExcludedJointsForFraming("closeup")]).toEqual([
      13, 14, 15, 16, 23, 24, 25, 26, 27, 28
    ]);

    const screen = createCalibrationScreen(root);
    const preset = { ...getState().presets[0], framing: /** @type {const} */ ("full") };
    openCalibrationDraft(preset);
    screen.render(getState());

    const framingBtns = root.querySelectorAll(".calib-framing-btn");
    expect(framingBtns.map((/** @type {any} */ b) => b.dataset.framing)).toEqual([
      "auto",
      "full",
      "waist",
      "closeup"
    ]);

    const canvasSlot = root.querySelector(".calib-canvas-slot");
    expect(canvasSlot.classList.contains("is-closeup-zoom")).toBe(false);

    const waistBtn = framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "waist");
    waistBtn.click();
    expect(waistBtn.classList.contains("is-active")).toBe(true);
    expect(canvasSlot.classList.contains("is-closeup-zoom")).toBe(false);

    const closeupBtn = framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "closeup");
    closeupBtn.click();
    expect(closeupBtn.classList.contains("is-active")).toBe(true);
    expect(canvasSlot.classList.contains("is-closeup-zoom")).toBe(true);

    // Excluded joints dim on canvas and draw dashed cutoff line
    const skel = createDefaultSkeleton();
    stageCtx.setLineDash.mockClear();
    renderCalibrationStageCanvas(/** @type {any} */ (stageCtx), {
      img: null,
      width: 320,
      height: 420,
      landmarks: skel,
      activeJointIdx: -1,
      isMirrored: false,
      palette: { c1: "#fbcfe8", c2: "#fde68a" },
      framing: "closeup",
      layerMode: "skeleton"
    });
    expect(stageCtx.strokeStyles).toContain("rgba(255, 255, 255, 0.24)");

    // Selecting "auto" resolves to valid full|waist|closeup and saves backward-compatibly
    const autoBtn = framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "auto");
    autoBtn.click();
    expect(autoBtn.classList.contains("is-active")).toBe(true);
    const expectedResolved = resolveCalibrationFraming(
      "auto",
      getState().draftCalibration?.landmarks
    );
    expect(["full", "waist", "closeup"]).toContain(expectedResolved);

    root.querySelector("#calib-name-input").value = "Авто поза";
    root.querySelector("#calib-btn-confirm").click();
    const saved = getState().activeReference;
    expect(saved?.framing).toBe(expectedResolved);
    if (saved?.id && saved.id !== preset.id) {
      deleteSavedCalibration(saved.id);
    }
  });

  it("BUG-50: restores < Позы / < Камера, QR-поза callback, layer switcher Контур|Скелет|Призрак, camera CTA, and zero #34D399", () => {
    const onOpenShareQr = vi.fn();
    const screen = createCalibrationScreen(root, { onOpenShareQr });
    const preset = getState().presets[0];
    navigateTo("camera");
    openCalibrationDraft(preset);
    screen.render(getState());
    expect(root.querySelector("#calib-btn-cancel")?.innerHTML).toContain("Камера");
    cancelCalibrationDraft();

    navigateTo("hub");
    openCalibrationDraft(preset);
    screen.render(getState());

    expect(root.querySelector("#calib-btn-cancel")?.innerHTML).toContain("Позы");
    const qrBtn = root.querySelector("#calib-btn-qr");
    expect(qrBtn?.innerHTML).toContain("QR-поза");
    qrBtn.click();
    expect(onOpenShareQr).toHaveBeenCalledWith(preset.id);

    expect(root.querySelector("#calib-btn-confirm")?.innerHTML).toContain("Снимать эту позу");
    expect(root.querySelector("#calib-btn-undo")).not.toBeNull();
    expect(root.querySelector("#calib-btn-mirror")).not.toBeNull();
    expect(root.querySelector("#calib-btn-reset")).not.toBeNull();
    expect(root.querySelector("#calib-name-input")).not.toBeNull();

    const layerBtns = root.querySelectorAll(".calib-layer-btn");
    expect(layerBtns.map((/** @type {any} */ b) => b.textContent)).toEqual([
      "Контур",
      "Скелет",
      "Призрак"
    ]);
    expect(root.innerHTML).not.toContain("Подписи");

    const ghostBtn = layerBtns.find((/** @type {any} */ b) => b.dataset.layer === "ghost");
    stageCtx.quadraticCurveTo.mockClear();
    ghostBtn.click();
    expect(ghostBtn.classList.contains("is-active")).toBe(true);
    expect(stageCtx.quadraticCurveTo).toHaveBeenCalled();

    const outlineBtn = layerBtns.find((/** @type {any} */ b) => b.dataset.layer === "outline");
    stageCtx.quadraticCurveTo.mockClear();
    outlineBtn.click();
    expect(outlineBtn.classList.contains("is-active")).toBe(true);
    expect(stageCtx.quadraticCurveTo).toHaveBeenCalled();

    // Ensure no #34D399 anywhere in Calibration JS, CSS, or rendered DOM
    expect(root.innerHTML.toLowerCase()).not.toContain("#34d399");
    for (const file of [
      "src/core/calibrationLoupeLogic.js",
      "src/ui/screens/calibrationCanvasRenderer.js",
      "src/ui/screens/calibrationLoupeOverlay.js",
      "src/ui/screens/calibrationSilhouetteHelper.js",
      "src/ui/screens/calibrationDomBuilder.js",
      "src/ui/screens/calibrationScreen.js",
      "src/ui/screens/calibrationScreenBindings.js",
      "styles/calibration.css",
      "styles/calibrationTools.css"
    ]) {
      expect(fs.readFileSync(path.resolve(file), "utf8").toLowerCase()).not.toContain("#34d399");
    }

    // Verify loupe still hides cleanly on pointercancel
    const canvas = root.querySelector("#calib-canvas");
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    const hx = draft.landmarks[0].x * 360;
    const hy = draft.landmarks[0].y * 460;
    canvas.dispatchEvent(makePointerEvent("pointerdown", { clientX: hx, clientY: hy }));
    canvas.dispatchEvent(makePointerEvent("pointermove", { clientX: hx + 12, clientY: hy + 12 }));
    expect(root.querySelector("#calib-loupe").hidden).toBe(false);
    canvas.dispatchEvent(makePointerEvent("pointercancel", { clientX: hx + 12, clientY: hy + 12 }));
    expect(root.querySelector("#calib-loupe").hidden).toBe(true);
  });
});
