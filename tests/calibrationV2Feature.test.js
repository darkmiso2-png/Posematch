/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CALIBRATION_FRAMING_OPTIONS,
  CALIBRATION_LOUPE_SIZE,
  computeLoupePosition,
  createCalibrationSnapshot,
  popCalibrationHistory,
  pushCalibrationHistory
} from "../src/core/calibrationLoupeLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  cancelCalibrationDraft,
  deleteSavedCalibration,
  getState,
  openCalibrationDraft
} from "../src/state/store.js";
import {
  readCalibrationCoatingPalette,
  renderCalibrationStageCanvas
} from "../src/ui/screens/calibrationCanvasRenderer.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

function createMockCanvasContext() {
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
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn()
  };
}

/**
 * @param {string} type
 * @param {{ clientX: number, clientY: number, pointerId?: number, pointerType?: string, button?: number }} props
 */
function makePointerEvent(type, props) {
  return {
    type,
    pointerId: props.pointerId ?? 1,
    pointerType: props.pointerType ?? "touch",
    button: props.button ?? 0,
    clientX: props.clientX,
    clientY: props.clientY
  };
}

describe("calibrationLoupeLogic (0.6b)", () => {
  it("positions 112px loupe above joint and flips below/side near stage edges", () => {
    expect(CALIBRATION_LOUPE_SIZE).toBe(112);

    const mid = computeLoupePosition(180, 260, 360, 460);
    expect(mid.verticalSide).toBe("above");
    expect(mid.horizontalSide).toBe("center");
    expect(mid.y).toBeLessThan(260);

    const nearTop = computeLoupePosition(180, 40, 360, 460);
    expect(nearTop.verticalSide).toBe("below");
    expect(nearTop.y).toBeGreaterThan(40);

    const nearLeft = computeLoupePosition(20, 240, 360, 460);
    expect(nearLeft.horizontalSide).toBe("right");
    expect(nearLeft.x).toBeGreaterThan(60);

    const nearRight = computeLoupePosition(345, 240, 360, 460);
    expect(nearRight.horizontalSide).toBe("left");
    expect(nearRight.x).toBeLessThan(300);
  });

  it("manages immutable undo stack entries", () => {
    const skel = createDefaultSkeleton();
    const stack = pushCalibrationHistory([], createCalibrationSnapshot(skel, false));
    skel[0].x = 0.8;
    const popped = popCalibrationHistory(stack);
    expect(popped.entry?.landmarks[0].x).not.toBe(0.8);
    expect(popped.entry?.isMirrored).toBe(false);
    expect(popped.stack).toHaveLength(0);
  });
});

describe("calibrationScreen v1.2 UI, coating colors, loupe and framing (0.6b)", () => {
  /** @type {any} */
  let root;
  /** @type {ReturnType<typeof createMockCanvasContext>} */
  let mockCtx;

  beforeEach(() => {
    installPosesMinimalDom();
    mockCtx = createMockCanvasContext();
    const origCreate = document.createElement;
    /** @type {any} */ (document).createElement = (/** @type {string} */ tag) => {
      const el = /** @type {any} */ (origCreate(tag));
      if (tag === "canvas") el.getContext = () => mockCtx;
      el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 460 });
      return el;
    };
    /** @type {any} */ (document).querySelector = () => root;
    /** @type {any} */ (window).getComputedStyle = () => ({
      getPropertyValue: (/** @type {string} */ prop) =>
        prop === "--coat-c1" ? "#c7d2fe" : prop === "--coat-c2" ? "#f9a8d4" : ""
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

  it("renders cleanly into #screen-calibration without Подписи or #34D399", () => {
    const screen = createCalibrationScreen(root);
    openCalibrationDraft(getState().presets[0]);
    screen.render(getState());

    expect(root.innerHTML).not.toContain("Подписи");
    expect(root.innerHTML.toLowerCase()).not.toContain("#34d399");

    const css = fs.readFileSync(path.resolve("styles/calibration.css"), "utf8");
    expect(css.toLowerCase()).not.toContain("#34d399");
    expect(PRECACHE_URLS).toContain("./styles/calibration.css");
  });

  it("reads coating variables for canvas and draws active dragged joint in #FFFFFF", () => {
    const palette = readCalibrationCoatingPalette(root);
    expect(palette.c1).toBe("#c7d2fe");
    expect(palette.c2).toBe("#f9a8d4");

    const skel = createDefaultSkeleton();
    renderCalibrationStageCanvas(/** @type {any} */ (mockCtx), {
      img: null,
      width: 320,
      height: 420,
      landmarks: skel,
      activeJointIdx: 0,
      isMirrored: false,
      palette
    });

    expect(mockCtx.fillStyles).toContain("#c7d2fe");
    expect(mockCtx.fillStyles).toContain("#FFFFFF");
    expect(mockCtx.fillStyles.join(" ").toLowerCase()).not.toContain("#34d399");
  });

  it("switches framing capsule without toasts and persists new framing on save", () => {
    const screen = createCalibrationScreen(root);
    const preset = { ...getState().presets[0], framing: /** @type {const} */ ("full") };
    openCalibrationDraft(preset);
    screen.render(getState());

    expect(CALIBRATION_FRAMING_OPTIONS.map((o) => o.label)).toEqual([
      "Полный",
      "По пояс",
      "Портрет"
    ]);

    const portraitBtn = root
      .querySelectorAll(".calib-framing-btn")
      .find((/** @type {any} */ b) => b.dataset.framing === "closeup");
    portraitBtn.click();
    expect(portraitBtn.classList.contains("is-active")).toBe(true);
    expect(root.querySelector("#calib-notice")?.hidden).toBe(true);

    const nameInput = root.querySelector("#calib-name-input");
    nameInput.value = "Мой портрет";
    root.querySelector("#calib-btn-confirm").click();

    const active = getState().activeReference;
    expect(active?.framing).toBe("closeup");
    expect(active?.framingLabel).toBe("Крупный план");
    if (active?.id && active.id !== preset.id) {
      deleteSavedCalibration(active.id);
    }
  });

  it("shows 112px optical loupe during drag, flips near top edge, and hides on pointerup/cancel", () => {
    const screen = createCalibrationScreen(root);
    openCalibrationDraft(getState().presets[0]);
    screen.render(getState());

    const canvas = root.querySelector("#calib-canvas");
    const loupe = root.querySelector("#calib-loupe");
    canvas.width = 360;
    canvas.height = 460;

    const draft = /** @type {import("../src/core/types.js").PoseReference} */ (
      getState().draftCalibration
    );
    const headX = draft.landmarks[0].x * 360;
    const headY = draft.landmarks[0].y * 460;
    expect(loupe.hidden).toBe(true);

    canvas.dispatchEvent(makePointerEvent("pointerdown", { clientX: headX, clientY: headY }));
    canvas.dispatchEvent(makePointerEvent("pointermove", { clientX: headX + 12, clientY: 28 }));
    expect(loupe.hidden).toBe(false);
    expect(loupe.dataset.verticalSide).toBe("below");

    canvas.dispatchEvent(makePointerEvent("pointerup", { clientX: headX + 12, clientY: 28 }));
    expect(loupe.hidden).toBe(true);

    const undoBtn = root.querySelector("#calib-btn-undo");
    expect(undoBtn.disabled).toBe(false);
    undoBtn.click();
    expect(root.querySelector("#calib-notice")?.hidden).toBe(true);

    const nextHeadX = draft.landmarks[0].x * 360;
    const nextHeadY = draft.landmarks[0].y * 460;
    canvas.dispatchEvent(
      makePointerEvent("pointerdown", { clientX: nextHeadX, clientY: nextHeadY })
    );
    canvas.dispatchEvent(
      makePointerEvent("pointermove", { clientX: nextHeadX + 14, clientY: nextHeadY + 14 })
    );
    expect(loupe.hidden).toBe(false);
    canvas.dispatchEvent(
      makePointerEvent("pointercancel", { clientX: nextHeadX + 14, clientY: nextHeadY + 14 })
    );
    expect(loupe.hidden).toBe(true);
  });
});
