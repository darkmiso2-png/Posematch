import { describe, expect, it } from "vitest";
import {
  canvasToNormalized,
  computeCalibrationCanvasSize,
  findNearestJoint,
  moveJoint
} from "../src/core/calibrationLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";

describe("calibrationLogic coordinates and canvas sizing edge cases", () => {
  it("clamps coordinates outside canvas bounds to [0.01..0.99]", () => {
    expect(canvasToNormalized(-120, -1, 360, 480)).toEqual({ x: 0.01, y: 0.01 });
    expect(canvasToNormalized(500, 999, 360, 480)).toEqual({ x: 0.99, y: 0.99 });
    expect(canvasToNormalized(0, 480, 360, 480)).toEqual({ x: 0.01, y: 0.99 });
  });

  it("returns safe center fallback on zero, negative, NaN or Infinity inputs", () => {
    expect(canvasToNormalized(100, 100, 0, 480)).toEqual({ x: 0.5, y: 0.5 });
    expect(canvasToNormalized(100, 100, 360, 0)).toEqual({ x: 0.5, y: 0.5 });
    expect(canvasToNormalized(100, 100, -360, 480)).toEqual({ x: 0.5, y: 0.5 });
    expect(canvasToNormalized(Number.NaN, 120, 360, 480)).toEqual({ x: 0.5, y: 0.5 });
    expect(canvasToNormalized(120, Number.POSITIVE_INFINITY, 360, 480)).toEqual({
      x: 0.5,
      y: 0.5
    });
    expect(canvasToNormalized(120, 120, Number.NaN, 480)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("computes calibration canvas size without upscaling and handles invalid dimensions", () => {
    expect(computeCalibrationCanvasSize(720, 920)).toEqual({ width: 360, height: 460 });
    expect(computeCalibrationCanvasSize(200, 300)).toEqual({ width: 200, height: 300 });
    expect(computeCalibrationCanvasSize(1000, 500)).toEqual({ width: 360, height: 180 });
    expect(computeCalibrationCanvasSize(0, Number.NaN)).toEqual({ width: 345, height: 460 });
  });
});

describe("calibrationLogic hit-test edge cases", () => {
  it("returns -1 when clicking outside hit radius or on invalid inputs", () => {
    const skel = createDefaultSkeleton();
    expect(findNearestJoint(skel, 0, 0, 360, 480, 10)).toBe(-1);
    expect(findNearestJoint([], 180, 240, 360, 480, 26)).toBe(-1);
    expect(findNearestJoint(skel, Number.NaN, 240, 360, 480, 26)).toBe(-1);
    expect(findNearestJoint(skel, 180, 240, 0, 480, 26)).toBe(-1);
    expect(findNearestJoint(skel, 180, 240, 360, 480, -5)).toBe(-1);
  });

  it("picks strictly the nearest joint when two editable joints overlap in hit radius", () => {
    const skel = createDefaultSkeleton();
    skel[11] = { x: 0.5, y: 0.5, z: 0, visibility: 1 };
    skel[12] = { x: 0.52, y: 0.5, z: 0, visibility: 1 };

    // 0.5 * 360 = 180, 0.52 * 360 = 187.2
    expect(findNearestJoint(skel, 181, 240, 360, 480, 26)).toBe(11);
    expect(findNearestJoint(skel, 186, 240, 360, 480, 26)).toBe(12);
  });

  it("handles incomplete landmarks arrays and ignores non-editable or non-finite joints", () => {
    /** @type {import("../src/core/types.js").JointPoint[]} */
    const partial = [];
    partial[1] = { x: 0.5, y: 0.5, z: 0, visibility: 1 }; // non-editable
    partial[11] = { x: Number.NaN, y: 0.5, z: 0, visibility: 1 };
    partial[12] = { x: 0.5, y: 0.5, z: 0, visibility: 1 };

    expect(findNearestJoint(partial, 180, 240, 360, 480, 26)).toBe(12);
  });
});

describe("calibrationLogic immutable drag updates", () => {
  it("clones landmarks on moveJoint without mutating previous snapshots", () => {
    const snapshot = createDefaultSkeleton();
    const origX = snapshot[15].x;
    const origY = snapshot[15].y;
    snapshot[15].visibility = 0;

    const updated = moveJoint(snapshot, 15, 0.25, 0.75);

    expect(updated).not.toBe(snapshot);
    expect(updated[15]).not.toBe(snapshot[15]);
    expect(updated[15]).toMatchObject({ x: 0.25, y: 0.75, visibility: 1 });
    expect(snapshot[15]).toMatchObject({ x: origX, y: origY, visibility: 0 });
  });

  it("clamps dragged joint coordinates and returns original array on invalid inputs", () => {
    const skel = createDefaultSkeleton();
    const clamped = moveJoint(skel, 0, -2, 5);
    expect(clamped[0].x).toBe(0.01);
    expect(clamped[0].y).toBe(0.99);

    expect(moveJoint(skel, 1, 0.5, 0.5)).toBe(skel);
    expect(moveJoint(skel, 99, 0.5, 0.5)).toBe(skel);
    expect(moveJoint(skel, 0, Number.NaN, 0.5)).toBe(skel);
    expect(moveJoint(skel, 0, 0.5, Number.POSITIVE_INFINITY)).toBe(skel);
  });
});
