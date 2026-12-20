/* global document, window, localStorage */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  cancelCalibrationDraft,
  commitCalibrationDraft,
  deleteSavedCalibration,
  getState,
  openCalibrationDraft,
  updateSettings
} from "../src/state/store.js";
import {
  renderCalibrationStageCanvas,
  updateCalibrationLoupeOverlay
} from "../src/ui/screens/calibrationCanvasRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const CTX_METHODS =
  "clearRect fillRect save restore translate scale clip drawImage beginPath moveTo lineTo quadraticCurveTo closePath ellipse arc stroke fill setLineDash".split(
    " "
  );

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
    filter: "none",
    ...Object.fromEntries(CTX_METHODS.map((m) => [m, vi.fn()]))
  };
}

/** @param {string} type @param {{ clientX?: number, clientY?: number, key?: string }} [props] */
const makeEvt = (type, props = {}) => ({
  type,
  pointerId: 1,
  pointerType: "touch",
  button: 0,
  clientX: props.clientX ?? 0,
  clientY: props.clientY ?? 0,
  key: props.key ?? ""
});

describe("Wave 3 Calibration Parity (FT-23..FT-30, FT-32)", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof createCanvasCtxSpy>} */
  let stageCtx;

  beforeEach(() => {
    installPosesMinimalDom();
    stageCtx = createCanvasCtxSpy();
    const loupeCtx = createCanvasCtxSpy();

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
    vi.stubGlobal("Image", function MockImage() {
      return { naturalWidth: 360, naturalHeight: 460, src: "" };
    });

    root = document.createElement("section");
    root.id = "screen-calibration";
    updateSettings({ overlayStyle: "skeleton" });
  });

  afterEach(() => {
    cancelCalibrationDraft();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("FT-23: renders Ghost silhouette and persists selected layerMode into Camera overlayStyle", () => {
    const screen = createCalibrationScreen(root);
    const preset = { ...getState().presets[0] };
    openCalibrationDraft(preset);
    screen.render(getState());

    const ghostBtn = root
      .querySelectorAll(".calib-layer-btn")
      .find((/** @type {any} */ b) => b.dataset.layer === "ghost");
    ghostBtn.click();
    expect(ghostBtn.classList.contains("is-active")).toBe(true);
    expect(stageCtx.fillStyles.join(" ").toLowerCase()).not.toContain("#34d399");

    root.querySelector("#calib-name-input").value = "Призрак теста";
    root.querySelector("#calib-btn-confirm").click();
    expect(getState().settings.overlayStyle).toBe("ghost");

    const savedId = getState().activeReference?.id;
    if (savedId && savedId !== preset.id) deleteSavedCalibration(savedId);
  });

  it("FT-24: prevents no-op drag undo entries, unlocks on real edit, and steps back Restore All in 1 step", () => {
    const screen = createCalibrationScreen(root);
    openCalibrationDraft(getState().presets[0]);
    screen.render(getState());

    const canvas = root.querySelector("#calib-canvas");
    const undoBtn = root.querySelector("#calib-btn-undo");
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );

    const hx = draft.landmarks[0].x * 360;
    const hy = draft.landmarks[0].y * 460;
    // Simple tap / zero-displacement drag does NOT push undo
    canvas.dispatchEvent(makeEvt("pointerdown", { clientX: hx, clientY: hy }));
    canvas.dispatchEvent(makeEvt("pointerup", { clientX: hx + 1, clientY: hy + 1 }));
    expect(undoBtn.disabled).toBe(true);

    // Move >6px and then return to same coords before pointerup -> still zero landmark change
    canvas.dispatchEvent(makeEvt("pointerdown", { clientX: hx, clientY: hy }));
    canvas.dispatchEvent(makeEvt("pointermove", { clientX: hx + 12, clientY: hy }));
    canvas.dispatchEvent(makeEvt("pointermove", { clientX: hx, clientY: hy }));
    canvas.dispatchEvent(makeEvt("pointerup", { clientX: hx, clientY: hy }));
    expect(undoBtn.disabled).toBe(true);

    // Real drag unlocks Undo
    canvas.dispatchEvent(makeEvt("pointerdown", { clientX: hx, clientY: hy }));
    canvas.dispatchEvent(makeEvt("pointermove", { clientX: hx + 28, clientY: hy + 16 }));
    canvas.dispatchEvent(makeEvt("pointerup", { clientX: hx + 28, clientY: hy + 16 }));
    expect(undoBtn.disabled).toBe(false);

    // Hide two joints via contextmenu, then Restore All -> single Undo re-hides both
    const wx = draft.landmarks[15].x * 360;
    const wy = draft.landmarks[15].y * 460;
    const ex = draft.landmarks[16].x * 360;
    const ey = draft.landmarks[16].y * 460;
    canvas.dispatchEvent(makeEvt("contextmenu", { clientX: wx, clientY: wy }));
    canvas.dispatchEvent(makeEvt("contextmenu", { clientX: ex, clientY: ey }));
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("2");

    root.querySelector("#calib-btn-restore-all").click();
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("0");

    undoBtn.click();
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("2");
    expect(root.querySelector("#calib-notice").hidden).toBe(true);
  });

  it("FT-25: syncs rename in real time, keeps fallback on empty input, flushes before QR/Back without clearing Undo", () => {
    vi.useFakeTimers();
    const onOpenShareQr = vi.fn();
    const screen = createCalibrationScreen(root, { onOpenShareQr });

    const custom = {
      ...getState().presets[0],
      id: "custom-ft25",
      name: "Исходное имя",
      source: /** @type {const} */ ("upload"),
      isCustom: true,
      imageDataUrl: "data:image/jpeg;base64,AAA",
      landmarks: createDefaultSkeleton(),
      autoLandmarks: createDefaultSkeleton(),
      createdAt: Date.now()
    };
    const committed = commitCalibrationDraft(custom, true);
    expect(committed.ok).toBe(true);

    openCalibrationDraft(custom);
    screen.render(getState());

    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    const undoBtn = root.querySelector("#calib-btn-undo");
    root.querySelector("#calib-btn-mirror").click();
    expect(undoBtn.disabled).toBe(false);

    const nameInput = root.querySelector("#calib-name-input");
    const titleEl = root.querySelector("#calib-title");

    // Empty input keeps fallback without blanking title or draft
    nameInput.value = "   ";
    nameInput.dispatchEvent(makeEvt("input"));
    expect(titleEl.textContent).toBe("Исходное имя");
    expect(draft.name).toBe("Исходное имя");
    nameInput.dispatchEvent(makeEvt("blur"));
    expect(nameInput.value).toBe("Исходное имя");

    // Valid edit updates synchronously, preserves undo stack, and debounces to localStorage
    nameInput.value = "Новое имя";
    nameInput.dispatchEvent(makeEvt("input"));
    expect(titleEl.textContent).toBe("Новое имя");
    expect(draft.name).toBe("Новое имя");
    expect(undoBtn.disabled).toBe(false);

    vi.advanceTimersByTime(260);
    screen.render(getState());
    expect(getState().savedCalibrations.find((c) => c.id === "custom-ft25")?.name).toBe(
      "Новое имя"
    );
    expect(localStorage.getItem("posematch_calibrations_v1")).toContain("Новое имя");
    expect(undoBtn.disabled).toBe(false);

    // Enter key flushes synchronously
    nameInput.value = "Имя по Enter";
    nameInput.dispatchEvent(makeEvt("input"));
    nameInput.dispatchEvent(makeEvt("keydown", { key: "Enter" }));
    expect(getState().savedCalibrations.find((c) => c.id === "custom-ft25")?.name).toBe(
      "Имя по Enter"
    );

    // QR flush happens synchronously BEFORE onOpenShareQr without prior blur
    nameInput.value = "Имя для QR";
    nameInput.dispatchEvent(makeEvt("input"));
    root.querySelector("#calib-btn-qr").click();
    expect(onOpenShareQr).toHaveBeenCalledWith("custom-ft25");
    expect(getState().savedCalibrations.find((c) => c.id === "custom-ft25")?.name).toBe(
      "Имя для QR"
    );

    // Back button persists edited name while cancelling unsaved skeleton edits
    nameInput.value = "Имя после назад";
    nameInput.dispatchEvent(makeEvt("input"));
    root.querySelector("#calib-btn-cancel").click();
    expect(getState().savedCalibrations.find((c) => c.id === "custom-ft25")?.name).toBe(
      "Имя после назад"
    );
    expect(getState().draftCalibration).toBeNull();

    deleteSavedCalibration("custom-ft25");
  });

  it("FT-26..FT-30 & FT-32: clean subtitle, scoped toast CSS, 1-row collapse, smart portrait zoom, framing-filtered chips", () => {
    const cssParity = fs.readFileSync(path.resolve("styles/calibrationParity.css"), "utf8");
    expect(cssParity).not.toContain("transition: all");
    expect(cssParity.toLowerCase()).not.toContain("#34d399");
    expect(cssParity).toMatch(
      /\.app-shell\.is-calibration-screen\s+\.app-toast\s*\{[^}]*bottom:\s*calc\(240px\s*\+\s*var\(--safe-bottom\)\);/s
    );
    expect(cssParity).toContain("overflow-x: clip");
    expect(cssParity).toContain(".calib-stage::after");

    const screen = createCalibrationScreen(root);
    const preset = { ...getState().presets[0], framing: /** @type {const} */ ("full") };
    openCalibrationDraft(preset);
    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    draft.landmarks[0].x = 0.78;
    draft.landmarks[11].x = 0.74;
    draft.landmarks[12].x = 0.82;
    draft.landmarks[15].visibility = 0;
    draft.landmarks[25].visibility = 0;
    draft.landmarks[27].visibility = 0;
    screen.render(getState());

    expect(root.querySelector("#calib-subtitle").textContent).toBe("Полный рост");
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("3");
    expect(root.querySelector(".calib-hidden-box").classList.contains("is-collapsed")).toBe(false);

    // Switch full -> waist: leg joints filtered from chips/counter, NOT deleted from landmarks
    const framingBtns = root.querySelectorAll(".calib-framing-btn");
    framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "waist").click();
    expect(root.querySelector("#calib-subtitle").textContent).toBe("По пояс");
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("1");

    // Restore All in waist restores ONLY upper joint (15), collapses box smoothly, preserves leg joints (25, 27)
    root.querySelector("#calib-btn-restore-all").click();
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("0");
    const hiddenBox = root.querySelector(".calib-hidden-box");
    expect(hiddenBox.hidden).toBe(false);
    expect(hiddenBox.classList.contains("is-collapsed")).toBe(true);
    expect(hiddenBox.getAttribute("aria-hidden")).toBe("true");

    // Switching back to full shows hidden leg joints again
    framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "full").click();
    expect(root.querySelector("#calib-hidden-count").textContent).toBe("2");
    expect(hiddenBox.classList.contains("is-collapsed")).toBe(false);

    // Closeup framing sets dynamic transformOrigin for right-shifted subject
    framingBtns.find((/** @type {any} */ b) => b.dataset.framing === "closeup").click();
    expect(root.querySelector("#calib-subtitle").textContent).toBe("Крупно");
    const slotStyle = root.querySelector(".calib-canvas-slot").style.transformOrigin;
    expect(slotStyle).toMatch(/^7\d(\.\d)?%\s+\d+(\.\d)?%$/);

    // FT-23 & FT-32: Loupe ghost & dimmed restored leg joints in waist mode
    const restoredWaistSkel = createDefaultSkeleton();
    /** @type {number[]} */
    const alphas = [];
    const baseCtx = createCanvasCtxSpy();
    const alphaSpyCtx = new Proxy(baseCtx, {
      set(target, prop, value) {
        if (prop === "globalAlpha") alphas.push(Number(value));
        /** @type {any} */ (target)[prop] = value;
        return true;
      }
    });
    renderCalibrationStageCanvas(/** @type {any} */ (alphaSpyCtx), {
      img: null,
      width: 320,
      height: 420,
      landmarks: restoredWaistSkel,
      activeJointIdx: -1,
      isMirrored: false,
      palette: { c1: "#fbcfe8", c2: "#fde68a" },
      framing: "waist",
      layerMode: "ghost"
    });
    expect(alphas).toContain(0.16);
    updateCalibrationLoupeOverlay({
      loupeEl: root.querySelector("#calib-loupe"),
      stageEl: root.querySelector("#calib-stage"),
      canvas: root.querySelector("#calib-canvas"),
      loupeCtx: /** @type {any} */ (alphaSpyCtx),
      img: null,
      landmarks: restoredWaistSkel,
      activeJointIdx: 0,
      isMirrored: false,
      palette: { c1: "#fbcfe8", c2: "#fde68a" },
      framing: "waist",
      layerMode: "ghost"
    });
    expect(alphaSpyCtx.fillStyles.join(" ").toLowerCase()).not.toContain("#34d399");
  });

  it("FT-29 (Auto drag): skips framing/zoom recalculation during active drag and updates on pointerup", () => {
    const screen = createCalibrationScreen(root);
    const skel = createDefaultSkeleton();
    // Hide hips & legs so Auto resolves to closeup
    for (const idx of [13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) skel[idx].visibility = 0;
    skel[0].x = 0.5;
    skel[11].x = 0.42;
    skel[12].x = 0.58;
    const pose = {
      ...getState().presets[0],
      id: "auto-drag-pose",
      framing: /** @type {const} */ ("closeup"),
      landmarks: skel,
      autoLandmarks: skel.map((p) => ({ ...p }))
    };
    openCalibrationDraft(pose);
    screen.render(getState());

    const autoBtn = root
      .querySelectorAll(".calib-framing-btn")
      .find((/** @type {any} */ b) => b.dataset.framing === "auto");
    autoBtn.click();

    const slot = root.querySelector(".calib-canvas-slot");
    const originBeforeDrag = slot.style.transformOrigin;
    expect(slot.classList.contains("is-closeup-zoom")).toBe(true);

    const canvas = root.querySelector("#calib-canvas");
    const hx = 0.5 * 360;
    const hy = skel[0].y * 460;
    /** @param {string} type @param {number} clientX @param {number} clientY */
    const mkPtr = (type, clientX, clientY) => ({
      type,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      clientX,
      clientY
    });
    canvas.dispatchEvent(mkPtr("pointerdown", hx, hy));
    // Drag head far right: during active drag, transformOrigin must stay frozen
    canvas.dispatchEvent(mkPtr("pointermove", hx + 110, hy));
    expect(slot.style.transformOrigin).toBe(originBeforeDrag);
    expect(slot.classList.contains("is-closeup-zoom")).toBe(true);

    // On pointerup (onDragEnd), transformOrigin recalculates to follow the moved head
    canvas.dispatchEvent(mkPtr("pointerup", hx + 110, hy));
    expect(slot.style.transformOrigin).not.toBe(originBeforeDrag);
    screen.cleanup();
  });

  it("FT-25 (cleanup): flushes pending debounced rename to storage and clears timer on leave", () => {
    vi.useFakeTimers();
    try {
      const screen = createCalibrationScreen(root);
      const savedPose = {
        ...getState().presets[0],
        id: "cleanup-flush-pose",
        name: "Исходная поза",
        isCustom: true,
        source: /** @type {const} */ ("upload")
      };
      commitCalibrationDraft(savedPose, true);
      openCalibrationDraft(savedPose);
      screen.render(getState());

      const nameInput = root.querySelector("#calib-name-input");
      nameInput.value = "Сохранено при уходе";
      nameInput.dispatchEvent({ type: "input" });
      // Debounce timer (250ms) has not fired yet
      expect(getState().savedCalibrations.find((c) => c.id === "cleanup-flush-pose")?.name).toBe(
        "Исходная поза"
      );

      // Leaving Calibration via cleanup() flushes synchronously and clears timer
      screen.cleanup();
      expect(getState().savedCalibrations.find((c) => c.id === "cleanup-flush-pose")?.name).toBe(
        "Сохранено при уходе"
      );

      // Mutate draft name after leave; advancing timers must NOT re-trigger stale timer
      const draftAfterLeave = getState().draftCalibration;
      if (draftAfterLeave) draftAfterLeave.name = "Призрак таймера";
      vi.advanceTimersByTime(500);
      expect(getState().savedCalibrations.find((c) => c.id === "cleanup-flush-pose")?.name).toBe(
        "Сохранено при уходе"
      );
      deleteSavedCalibration("cleanup-flush-pose");
    } finally {
      vi.useRealTimers();
    }
  });
});
