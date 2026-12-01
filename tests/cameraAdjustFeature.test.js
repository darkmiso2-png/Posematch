/* global document, Event */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPhotoOverlayTransformCss,
  clampOverlayOffsetToStage,
  clampScalePct,
  computeDragOffsetBounds,
  resolveEffectiveMirrorRef,
  transformReferenceLandmarks,
  transformTargetPointsPx
} from "../src/core/overlayTransformLogic.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  getState,
  resetOverlayTransform,
  setActiveReference,
  setOverlayTransform,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraOverlayGestures } from "../src/ui/cameraOverlayGestures.js";
import { createCameraPhotoOverlay } from "../src/ui/cameraPhotoOverlay.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/types.js").PoseReference>} [overrides] */
function makeRef(overrides = {}) {
  const skel = createDefaultSkeleton();
  return {
    id: "pose-adj-1",
    name: "Подгонка тест",
    source: /** @type {const} */ ("preset"),
    category: /** @type {const} */ ("fullbody"),
    imageDataUrl: "",
    photoUrl: "./assets/images/pose-stand-straight.jpg",
    photoPosition: "center 18%",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000,
    ...overrides
  };
}

describe("overlayTransformLogic (0.6a)", () => {
  it("computes drag offset bounds per pozy-moc spec (top 11%, bottom 100%, >=40% visible)", () => {
    const stageW = 390;
    const stageH = 844;
    const baseBox = { left: 90, right: 300, top: 140, bottom: 720 };
    const b = computeDragOffsetBounds(stageW, stageH, baseBox);

    expect(baseBox.top + b.minY).toBe(Math.round(stageH * 0.11));
    expect(baseBox.bottom + b.maxY).toBe(stageH);
    expect(b.maxX).toBeGreaterThanOrEqual(Math.round(stageW * 0.35));
    expect(b.minX).toBeLessThanOrEqual(-Math.round(stageW * 0.35));

    // Safe fallback when stage is 0x0 (jsdom)
    expect(clampOverlayOffsetToStage(42, -18, 0, 0, 1.2)).toEqual({ offsetX: 42, offsetY: -18 });
    expect(clampScalePct(40)).toBe(0.6);
    expect(clampScalePct(100)).toBe(1.0);
    expect(clampScalePct(200)).toBe(1.5);
  });

  it("inverts left/right pose evaluation hints anatomically on flipX", () => {
    const ref = createDefaultSkeleton();
    // Raise right arm in reference (idx 12->14->16)
    ref[14] = { x: 0.32, y: 0.2, z: 0, visibility: 1 };
    ref[16] = { x: 0.3, y: 0.08, z: 0, visibility: 1 };

    const user = createDefaultSkeleton();
    const evalNormal = evaluatePose(
      user,
      transformReferenceLandmarks(ref, false),
      0.75,
      0.75,
      "full",
      95
    );
    const evalFlipped = evaluatePose(
      user,
      transformReferenceLandmarks(ref, true),
      0.75,
      0.75,
      "full",
      95
    );

    expect(evalNormal.hintId).toBe("right_arm_up");
    expect(evalFlipped.hintId).toBe("left_arm_up");
  });

  it("moves target points strictly right on +offsetX even when front camera canvas is mirrored", () => {
    const pts = [{ x: 100, y: 200, active: true }];
    const transform = { offsetX: 30, offsetY: -20, scale: 1, flipX: false };

    const direct = transformTargetPointsPx(pts, 400, 800, transform, false, 400, 800);
    expect(direct[0].x).toBe(130);
    expect(direct[0].y).toBe(180);

    // Canvas CSS scaleX(-1) maps x -> width - x, so canvas x shifts by -30 to move screen +30 right
    const mirrored = transformTargetPointsPx(pts, 400, 800, transform, true, 400, 800);
    expect(mirrored[0].x).toBe(70);
    expect(mirrored[0].y).toBe(180);

    expect(resolveEffectiveMirrorRef(false, true)).toBe(true);
    expect(resolveEffectiveMirrorRef(true, true)).toBe(false);

    describe("cameraOverlayGestures & Вид -> Подгонка UI (0.6a)", () => {
      beforeEach(() => {
        installPosesMinimalDom();
        setActiveReference(makeRef());
        resetOverlayTransform();
        updateRuntime({ cameraReady: true, cameraError: null });
        updateSettings({ overlayStyle: "photo", mirrorRef: false });
      });

      it("handles drag, pinch-to-zoom, re-clamp and stays inactive when adjust tab is closed", () => {
        try {
          const box = document.createElement("div");
          box.getBoundingClientRect = () =>
            /** @type {any} */ ({ left: 0, top: 0, width: 390, height: 844 });
          let adjustOpen = false;
          const g = createCameraOverlayGestures({
            viewportBox: box,
            isAdjustActive: () => adjustOpen
          });

          // Inactive when adjust tab is closed (no conflict with series swipe / Focus Mode)
          box.dispatchEvent(
            Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 100, clientY: 200 })
          );
          box.dispatchEvent(
            Object.assign(new Event("pointermove"), { pointerId: 1, clientX: 160, clientY: 240 })
          );
          expect(getState().overlayTransform).toEqual({
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            flipX: false
          });

          // Open adjust tab -> hint shown -> drag hides hint & clamps offset
          adjustOpen = true;
          g.syncHint();
          expect(g.el.classList.contains("is-show")).toBe(true);

          box.dispatchEvent(
            Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 100, clientY: 200 })
          );
          box.dispatchEvent(
            Object.assign(new Event("pointermove"), { pointerId: 1, clientX: 600, clientY: -500 })
          );
          box.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));

          const afterDrag = getState().overlayTransform;
          expect(afterDrag.offsetX).toBeGreaterThan(0);
          expect(afterDrag.offsetX).toBeLessThanOrEqual(390);
          expect(afterDrag.offsetY).toBeLessThan(0);
          expect(g.el.classList.contains("is-show")).toBe(false);

          // Pinch-to-zoom with 2 pointers updates scale in [0.6..1.5]
          box.dispatchEvent(
            Object.assign(new Event("pointerdown"), { pointerId: 1, clientX: 150, clientY: 400 })
          );
          box.dispatchEvent(
            Object.assign(new Event("pointerdown"), { pointerId: 2, clientX: 250, clientY: 400 })
          );
          box.dispatchEvent(
            Object.assign(new Event("pointermove"), { pointerId: 2, clientX: 300, clientY: 400 })
          );
          expect(getState().overlayTransform.scale).toBeCloseTo(1.5, 2);

          g.cleanup();
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it("wires Вид -> Подгонка controls (Scale -/+, Flip, Reset) and syncs photo overlay transform", () => {
        try {
          const root = document.createElement("section");
          const screen = createCameraScreen(root, {
            onSwitchCamera: vi.fn(),
            onRetryCamera: vi.fn(),
            onManualShutter: vi.fn(),
            onCancelRecordPose: vi.fn()
          });
          screen.render(getState());

          const viewBtn = root.querySelector("#btn-morph-view");
          const adjustTab = root.querySelector("#btn-view-tab-adjust");
          const plusBtn = root.querySelector("#btn-scale-plus");
          const flipBtn = root.querySelector("#btn-adjust-flip");
          const resetBtn = /** @type {HTMLButtonElement | null} */ (
            root.querySelector("#btn-adjust-reset")
          );
          const scaleVal = root.querySelector("#dock-scale-value");

          viewBtn?.dispatchEvent(new Event("click"));
          adjustTab?.dispatchEvent(new Event("click"));
          expect(resetBtn?.disabled).toBe(true);

          plusBtn?.dispatchEvent(new Event("click"));
          screen.render(getState());
          expect(getState().overlayTransform.scale).toBe(1.1);
          expect(scaleVal?.textContent).toBe("1.1×");
          expect(resetBtn?.disabled).toBe(false);

          flipBtn?.dispatchEvent(new Event("click"));
          screen.render(getState());
          expect(getState().overlayTransform.flipX).toBe(true);

          // Verify photo overlay applies single unified CSS transform without double flip
          const box = document.createElement("div");
          const canvas = document.createElement("canvas");
          box.appendChild(canvas);
          const photoOv = createCameraPhotoOverlay(box, canvas);
          setOverlayTransform({ offsetX: 20, offsetY: -15, scale: 1.2, flipX: true });
          photoOv.sync({
            ref: getState().activeReference,
            overlayStyle: "photo",
            overlayOpacity: 70,
            mirrorRef: false,
            effectiveCameraMirror: false,
            hasCameraError: false,
            overlayTransform: getState().overlayTransform
          });
          expect(photoOv.img.style.transform).toBe("translate(20px, -15px) scale(1.2) scaleX(-1)");

          // Reset clears transform back to default
          resetBtn?.dispatchEvent(new Event("click"));
          screen.render(getState());
          expect(getState().overlayTransform).toEqual({
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            flipX: false
          });
          expect(resetBtn?.disabled).toBe(true);

          screen.cleanup();
        } finally {
          vi.unstubAllGlobals();
        }
      });
    });

    expect(
      buildPhotoOverlayTransformCss({ offsetX: 25, offsetY: -10, scale: 1.2, flipX: true }, true)
    ).toBe("translate(25px, -10px) scale(1.2) scaleX(-1)");
  });
});
