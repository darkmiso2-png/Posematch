/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCalibrationSnapshot } from "../src/core/calibrationLoupeLogic.js";
import {
  CALIBRATION_UNCLUMP_MIN_DIST,
  computeShoulderSideBadgePositions,
  getCalibrationJointSide,
  hasSwappablePairedJoints,
  swapLeftRightLandmarks,
  unclumpLandmarks
} from "../src/core/calibrationUnclumpLogic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import {
  cancelCalibrationDraft,
  getState,
  openCalibrationDraft,
  updateSettings
} from "../src/state/store.js";
import * as squircleMascotMod from "../src/ui/squircleMascot.js";
import {
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "../src/ui/screens/calibrationCanvasRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const PALETTE = { c1: "#c7d2fe", c2: "#f9a8d4" };
const CTX_FNS =
  "clearRect fillRect save restore translate scale clip drawImage beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill setLineDash".split(
    " "
  );

/** @param {{ withFillText?: boolean }} [opts] */
function makeCanvasCtx(opts = {}) {
  /** @type {string[]} */
  const fillStyles = [];
  /** @type {Array<{ text: string, x: number, y: number }>} */
  const textCalls = [];
  const noop = vi.fn();
  const base = {
    fillStyles,
    textCalls,
    set fillStyle(val) {
      fillStyles.push(String(val));
    },
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    font: "",
    textAlign: "",
    textBaseline: "",
    createLinearGradient: () => ({ addColorStop: noop }),
    ...Object.fromEntries(CTX_FNS.map((k) => [k, noop]))
  };
  if (opts.withFillText !== false) {
    /** @type {any} */ (base).fillText = vi.fn((text, x, y) =>
      textCalls.push({ text: String(text), x, y })
    );
  }
  return base;
}

/** @param {Partial<import("../src/core/types.js").PoseReference>} [o] @returns {import("../src/core/types.js").PoseReference} */
function makeDraft(o = {}) {
  const lms = createDefaultSkeleton();
  return {
    id: "ai45-pose-1",
    name: "Тест AI-45",
    source: /** @type {const} */ ("upload"),
    category: /** @type {const} */ ("saved"),
    framing: /** @type {const} */ ("full"),
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,AAA",
    photoUrl: "data:image/jpeg;base64,AAA",
    aspect: 0.75,
    landmarks: lms,
    autoLandmarks: cloneLandmarks(lms),
    autoDetected: true,
    trackingMode: /** @type {const} */ ("skeleton"),
    createdAt: 1700000000000,
    ...o
  };
}

function makeClumpedSkeleton() {
  const skel = createDefaultSkeleton();
  skel[15] = { x: 0.56, y: 0.56, z: -0.12, visibility: 0.92 };
  skel[23] = { x: 0.56, y: 0.56, z: 0.04, visibility: 0.88 };
  skel[13] = { x: 0.565, y: 0.562, z: -0.05, visibility: 0.9 };
  return skel;
}

describe("calibrationUnclumpLogic [AI-45] — DOM-free geometry", () => {
  it("separates coincident/clumped joints deterministically without NaN, preserving z/visibility", () => {
    const src = fs.readFileSync(path.resolve("src/core/calibrationUnclumpLogic.js"), "utf8");
    expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);

    expect(unclumpLandmarks(createDefaultSkeleton())).toMatchObject({
      unclumped: false,
      movedIndices: []
    });

    const clumped = makeClumpedSkeleton();
    const origSnap = cloneLandmarks(clumped);
    const res1 = unclumpLandmarks(clumped);
    const res2 = unclumpLandmarks(clumped);

    expect(clumped).toEqual(origSnap);
    expect(res1.unclumped).toBe(true);
    expect(res1.movedIndices.length).toBeGreaterThanOrEqual(2);
    expect(res1.landmarks).toEqual(res2.landmarks);

    for (const idx of [13, 15, 23]) {
      const p = res1.landmarks[idx];
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x >= 0.03 && p.x <= 0.97 && p.y >= 0.03 && p.y <= 0.97).toBe(true);
      expect([p.z, p.visibility]).toEqual([origSnap[idx].z, origSnap[idx].visibility]);
    }
    expect(
      Math.hypot(
        res1.landmarks[15].x - res1.landmarks[23].x,
        res1.landmarks[15].y - res1.landmarks[23].y
      )
    ).toBeGreaterThanOrEqual(CALIBRATION_UNCLUMP_MIN_DIST * 0.9);
  });

  it("swaps L/R without 1-x mirror, validates swappability, side tags & shoulder badges", () => {
    const skel = createDefaultSkeleton();
    skel[11].x = 0.61;
    skel[12].x = 0.39;
    const [orig11, orig12] = [{ ...skel[11] }, { ...skel[12] }];

    const swapped = swapLeftRightLandmarks(skel);
    expect(skel[11].x).toBe(0.61);
    expect([swapped[11], swapped[12]]).toEqual([orig12, orig11]);
    expect(swapLeftRightLandmarks(swapped)).toEqual(skel);

    expect([11, 27, 12, 28, 0].map(getCalibrationJointSide)).toEqual([
      "left",
      "left",
      "right",
      "right",
      "center"
    ]);
    expect(hasSwappablePairedJoints(skel)).toBe(true);
    const sparse = skel.map((p) => ({ ...p, visibility: 0 }));
    sparse[0].visibility = sparse[11].visibility = 1;
    expect(hasSwappablePairedJoints(sparse)).toBe(false);

    const pos = computeShoulderSideBadgePositions(skel, 320, 420);
    expect(pos.left && pos.right).toBeTruthy();
    expect(pos.left?.x).toBeGreaterThan(skel[11].x * 320);
    expect(pos.right?.x).toBeLessThan(skel[12].x * 320);
    expect(pos.left?.y).toBeLessThan(skel[11].y * 420);

    const edge = createDefaultSkeleton();
    edge[11] = { x: 0.99, y: 0.01, z: 0, visibility: 1 };
    edge[12] = { x: 0.01, y: 0.01, z: 0, visibility: 1 };
    const clamped = computeShoulderSideBadgePositions(edge, 320, 420);
    expect(clamped.left?.x).toBeLessThanOrEqual(306);
    expect(clamped.right?.x).toBeGreaterThanOrEqual(14);
    expect(clamped.left?.y).toBeGreaterThanOrEqual(14);
    expect(createCalibrationSnapshot(skel, false, true).isSwappedLr).toBe(true);
  });
});

describe("calibrationScreen [AI-45] — 4-button dock, L/R swap, side badges, quiet pill & cleanup", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof makeCanvasCtx>} */
  let stageCtx;
  /** @type {ReturnType<typeof makeCanvasCtx>} */
  let loupeCtx;

  beforeEach(() => {
    installPosesMinimalDom();
    stageCtx = makeCanvasCtx({ withFillText: true });
    loupeCtx = makeCanvasCtx({ withFillText: true });

    const origCreate = document.createElement;
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      if (tag === "canvas") {
        el.getContext = () => (el.className === "calib-loupe-canvas" ? loupeCtx : stageCtx);
      }
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420 });
      return el;
    };
    /** @type {any} */ (document).querySelector = () => root;
    /** @type {any} */ (window).getComputedStyle = () => ({
      getPropertyValue: (/** @type {string} */ prop) =>
        prop === "--coat-c1" ? PALETTE.c1 : prop === "--coat-c2" ? PALETTE.c2 : ""
    });
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          this.naturalWidth = 320;
          this.naturalHeight = 420;
          this.onload = this.onerror = null;
        }
        set src(_v) {}
      }
    );

    root = document.createElement("section");
    root.id = "screen-calibration";
    updateSettings({ overlayStyle: "skeleton", audioFxEnabled: true });
  });

  afterEach(() => {
    cancelCalibrationDraft();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("wires 4-button dock, 1-Tap L/R swap, Undo/Reset, inline Pozy hint, and shoulder badges", () => {
    const toggleSoundSpy = vi.spyOn(AudioFX, "toggleSwitch").mockImplementation(() => {});
    const screen = createCalibrationScreen(root);
    const pose = makeDraft({ source: "custom" });
    openCalibrationDraft(pose);
    screen.render(getState());

    const dock = root.querySelector(".calib-dock");
    const undoBtn = root.querySelector("#calib-btn-undo");
    const swapBtn = root.querySelector("#calib-btn-swap-lr");
    const resetBtn = root.querySelector("#calib-btn-reset");
    const hintText = root.querySelector("#calib-framing-hint-text");
    const hintPozy = root.querySelector("#calib-hint-pozy");

    expect(dock.classList.contains("calib-dock--4")).toBe(true);
    expect([
      swapBtn.querySelector(".calib-lr-l")?.textContent,
      swapBtn.querySelector(".calib-lr-arrow")?.textContent,
      swapBtn.querySelector(".calib-lr-r")?.textContent
    ]).toEqual(["Л", "↔", "П"]);
    expect([undoBtn.disabled, resetBtn.disabled]).toEqual([true, true]);

    // Badges on stage, NOT in loupe, NOT in ghost, NOT when hidden, safe without fillText
    expect(stageCtx.textCalls.map((c) => c.text)).toEqual(["Л", "П"]);
    expect(stageCtx.fillStyles).toContain(PALETTE.c1);
    expect(stageCtx.fillStyles).toContain(PALETTE.c2);

    loupeCtx.textCalls.length = 0;
    updateCalibrationLoupeOverlay({
      loupeEl: root.querySelector("#calib-loupe"),
      stageEl: root.querySelector("#calib-stage"),
      canvas: root.querySelector("#calib-canvas"),
      loupeCtx: /** @type {any} */ (loupeCtx),
      img: null,
      landmarks: pose.landmarks,
      activeJointIdx: 11,
      isMirrored: false,
      palette: PALETTE
    });
    expect(loupeCtx.textCalls).toHaveLength(0);

    const ghostCtx = makeCanvasCtx({ withFillText: true });
    renderCalibrationStageCanvas(/** @type {any} */ (ghostCtx), {
      img: null,
      width: 320,
      height: 420,
      landmarks: pose.landmarks,
      activeJointIdx: -1,
      isMirrored: false,
      palette: PALETTE,
      layerMode: "ghost"
    });
    expect(ghostCtx.textCalls).toHaveLength(0);

    const noTextCtx = makeCanvasCtx({ withFillText: false });
    expect(() =>
      renderCalibrationStageCanvas(/** @type {any} */ (noTextCtx), {
        img: null,
        width: 320,
        height: 420,
        landmarks: pose.landmarks,
        activeJointIdx: -1,
        isMirrored: false,
        palette: PALETTE
      })
    ).not.toThrow();

    // 1-Tap L <-> P swap (no mirror, autoLandmarks untouched, 0 .app-toast)
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    const [origL, origR, origAutoL] = [
      draft.landmarks[11].x,
      draft.landmarks[12].x,
      draft.autoLandmarks[11].x
    ];

    swapBtn.click();
    expect([draft.landmarks[11].x, draft.landmarks[12].x, draft.autoLandmarks[11].x]).toEqual([
      origR,
      origL,
      origAutoL
    ]);
    expect(swapBtn.classList.contains("is-active")).toBe(true);
    expect(swapBtn.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector("#calib-btn-mirror").classList.contains("is-active")).toBe(false);
    expect(toggleSoundSpy).toHaveBeenCalledWith(true);
    expect([undoBtn.disabled, resetBtn.disabled]).toEqual([false, false]);
    expect(hintText.textContent).toBe(
      "Поменял левую и правую руку местами без разворота фото — выручает в позах со спины"
    );
    expect(hintPozy.hidden).toBe(false);
    expect(root.querySelector("#calib-info-label").classList.contains("is-explaining")).toBe(true);
    expect(root.querySelector(".app-toast")).toBeNull();

    // Undo restores landmarks & isSwappedLr; Reset clears swap + hint
    undoBtn.click();
    expect(draft.landmarks[11].x).toBe(origL);
    expect([
      swapBtn.classList.contains("is-active"),
      root.querySelector("#calib-info-label").classList.contains("is-explaining")
    ]).toEqual([false, false]);

    swapBtn.click();
    resetBtn.click();
    expect(draft.landmarks[11].x).toBe(origAutoL);
    expect([
      swapBtn.classList.contains("is-active"),
      root.querySelector("#calib-info-label").classList.contains("is-explaining"),
      resetBtn.disabled
    ]).toEqual([false, false, true]);

    // Silhouette switches dock--2 & hides swap; sparse disables swap
    root.querySelector("#calib-mode-silhouette").click();
    expect([
      swapBtn.hidden,
      dock.classList.contains("calib-dock--2"),
      dock.classList.contains("calib-dock--4")
    ]).toEqual([true, true, false]);
    root.querySelector("#calib-mode-skeleton").click();
    for (const pt of draft.landmarks) pt.visibility = 0;
    screen.render(getState());
    expect([swapBtn.disabled, swapBtn.getAttribute("aria-disabled")]).toEqual([true, "true"]);

    screen.cleanup();
  });

  it("auto-unclumps once on fresh upload with quiet pill + spark, skips saved poses, and destroys mascots", () => {
    /** @type {Array<ReturnType<typeof vi.fn>>} */
    const destroySpies = [];
    const origFactory = squircleMascotMod.createSquircleMascot;
    vi.spyOn(squircleMascotMod, "createSquircleMascot").mockImplementation((opts) => {
      const inst = origFactory(opts);
      const spy = vi.fn(() => inst.destroy());
      destroySpies.push(spy);
      return { ...inst, destroy: spy };
    });
    const sparkSpy = vi.spyOn(audioFxV13, "playUnclumpSpark").mockImplementation(() => {});

    const screen = createCalibrationScreen(root);
    expect(destroySpies).toHaveLength(2);

    // Saved pose with clumped joints -> NEVER unclumps
    openCalibrationDraft(
      makeDraft({
        id: "saved-clumped",
        source: "custom",
        landmarks: makeClumpedSkeleton(),
        autoLandmarks: makeClumpedSkeleton()
      })
    );
    screen.render(getState());
    expect(root.querySelector("#calib-unclump-pill").hidden).toBe(true);
    expect(root.querySelector("#calib-btn-undo").disabled).toBe(true);
    expect(sparkSpy).not.toHaveBeenCalled();

    // Fresh upload with clumped joints -> single-shot unclump, Undo ready, quiet pill, 0 .app-toast, mutual exclusion
    openCalibrationDraft(
      makeDraft({
        id: "upload-clumped",
        source: "upload",
        autoDetected: true,
        landmarks: makeClumpedSkeleton(),
        autoLandmarks: makeClumpedSkeleton()
      })
    );
    screen.render(getState());

    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    const pill = root.querySelector("#calib-unclump-pill");
    const undoBtn = root.querySelector("#calib-btn-undo");
    expect(pill.hidden).toBe(false);
    expect(root.querySelector("#calib-status-chip")).toBeNull();
    expect(pill.innerHTML).toContain("Развёл близкие точки");
    expect(undoBtn.disabled).toBe(false);
    expect(sparkSpy).toHaveBeenCalledTimes(1);
    expect(sparkSpy).toHaveBeenCalledWith(false);
    expect(root.querySelector(".app-toast")).toBeNull();

    // Re-render does not replay spark; × closes pill; Undo restores exact pre-unclump coords
    screen.render(getState());
    expect(sparkSpy).toHaveBeenCalledTimes(1);
    root.querySelector("#calib-unclump-close").click();
    expect(pill.hidden).toBe(true);
    undoBtn.click();
    expect([draft.landmarks[15].x, draft.landmarks[23].x]).toEqual([0.56, 0.56]);

    // Switching to silhouette also dismisses active unclump pill
    openCalibrationDraft(
      makeDraft({
        id: "upload-clumped-2",
        source: "upload",
        autoDetected: true,
        landmarks: makeClumpedSkeleton(),
        autoLandmarks: makeClumpedSkeleton()
      })
    );
    screen.render(getState());
    expect(pill.hidden).toBe(false);
    root.querySelector("#calib-mode-silhouette").click();
    expect(pill.hidden).toBe(true);

    // cleanup() destroys all 3 Pozy squircle mascots
    screen.cleanup();
    expect(destroySpies.every((s) => s.mock.calls.length === 1)).toBe(true);

    const css = fs.readFileSync(path.resolve("styles/calibrationUnclump.css"), "utf8");
    expect(css.toLowerCase()).not.toContain("#34d399");
    expect(css).toContain(".calib-dock.calib-dock--4");
    expect(css).toContain("var(--calib-tool-disabled)");
    expect(css).toContain(".calib-unclump-pill");
    expect(css).toContain(".calib-pozy-strip");
    expect(css).toContain(".calib-no-human-card");
  });
});
