import { describe, expect, it } from "vitest";
import {
  computePortraitZoomOrigin,
  filterHiddenJointsForFraming,
  formatCalibrationHeaderSubtitle,
  getRestorableJointIndicesForFraming,
  haveLandmarksChanged,
  isJointDimmedForFraming,
  resolveCalibrationJointVisualState
} from "../src/core/calibrationFramingLogic.js";
import { getHiddenJoints } from "../src/core/calibrationLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";

describe("calibrationFramingLogic (FT-26, FT-29, FT-30, FT-32)", () => {
  it("FT-26: formats clean header subtitles without Calibration prefix", () => {
    expect(formatCalibrationHeaderSubtitle("full", "full")).toBe("Полный рост");
    expect(formatCalibrationHeaderSubtitle("waist", "waist")).toBe("По пояс");
    expect(formatCalibrationHeaderSubtitle("closeup", "closeup")).toBe("Портрет");
    expect(formatCalibrationHeaderSubtitle("auto", "waist")).toBe("Авто");
  });

  it("FT-29: computes portrait zoom origin from head & shoulders with safe clamping", () => {
    expect(computePortraitZoomOrigin(null)).toEqual({ xPct: 50, yPct: 24 });

    const shifted = createDefaultSkeleton();
    shifted[0] = { x: 0.8, y: 0.3, visibility: 1 };
    shifted[11] = { x: 0.74, y: 0.42, visibility: 1 };
    shifted[12] = { x: 0.84, y: 0.42, visibility: 1 };
    const rightOrigin = computePortraitZoomOrigin(shifted);
    expect(rightOrigin.xPct).toBeGreaterThan(75);
    expect(rightOrigin.xPct).toBeLessThanOrEqual(82);
    expect(rightOrigin.yPct).toBeGreaterThan(30);

    const edge = createDefaultSkeleton();
    edge[0] = { x: 0.98, y: 0.95, visibility: 1 };
    edge[11] = { x: 0.96, y: 0.95, visibility: 1 };
    edge[12] = { x: 0.99, y: 0.95, visibility: 1 };
    expect(computePortraitZoomOrigin(edge)).toEqual({ xPct: 82, yPct: 72 });

    const highLeft = createDefaultSkeleton();
    highLeft[0] = { x: 0.04, y: 0.05, visibility: 1 };
    highLeft[11] = { x: 0.06, y: 0.08, visibility: 1 };
    highLeft[12] = { x: 0.08, y: 0.08, visibility: 1 };
    expect(computePortraitZoomOrigin(highLeft)).toEqual({ xPct: 18, yPct: 14 });
  });

  it("FT-30: filters hidden chips and restorable indices by framing without mutating landmarks", () => {
    const skel = createDefaultSkeleton();
    skel[0].visibility = 0;
    skel[15].visibility = 0;
    skel[25].visibility = 0;
    skel[27].visibility = 0;

    const allHidden = getHiddenJoints(skel);
    expect(filterHiddenJointsForFraming(allHidden, "full").map((j) => j.index)).toEqual([
      0, 15, 25, 27
    ]);
    expect(filterHiddenJointsForFraming(allHidden, "waist").map((j) => j.index)).toEqual([0, 15]);
    expect(filterHiddenJointsForFraming(allHidden, "closeup").map((j) => j.index)).toEqual([0]);

    expect(getRestorableJointIndicesForFraming(skel, "full")).toEqual([0, 15, 25, 27]);
    expect(getRestorableJointIndicesForFraming(skel, "waist")).toEqual([0, 15]);
    expect(getRestorableJointIndicesForFraming(skel, "closeup")).toEqual([0]);
  });

  it("FT-32: keeps knees and ankles dimmed in waist mode even when active/restored", () => {
    for (const legIdx of [25, 26, 27, 28]) {
      expect(isJointDimmedForFraming(legIdx, "waist")).toBe(true);
      expect(isJointDimmedForFraming(legIdx, "full")).toBe(false);
      expect(resolveCalibrationJointVisualState(legIdx, false, "waist", false)).toMatchObject({
        dimmed: true,
        alpha: 0.16,
        dashed: true
      });
      expect(resolveCalibrationJointVisualState(legIdx, true, "waist", false)).toMatchObject({
        dimmed: true,
        alpha: 0.16,
        dashed: true
      });
    }
    expect(resolveCalibrationJointVisualState(15, true, "waist", false)).toMatchObject({
      dimmed: false,
      alpha: 1,
      dashed: false
    });
  });

  it("FT-24: detects real landmark changes vs identical snapshots", () => {
    const a = createDefaultSkeleton();
    const b = createDefaultSkeleton();
    expect(haveLandmarksChanged(a, b)).toBe(false);
    b[15].x += 0.02;
    expect(haveLandmarksChanged(a, b)).toBe(true);
  });
});
