/* global document */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BURST_INTERVAL_MS, BURST_SHOT_COUNT } from "../src/core/constants.js";
import {
  BURST_BLINK_PENALTY,
  BURST_BLUR_PENALTY,
  scoreBurstFrame,
  selectBestBurstShot
} from "../src/core/burstPostScoreLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import {
  BURST_SHARPNESS_SAMPLE_SIZE,
  sampleVideoBurstSharpness
} from "../src/services/burstSharpnessService.js";
import {
  addCapturedShot,
  clearPoseQueue,
  clearShots,
  getState,
  navigateTo,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import {
  BURST_RESULT_PILL_MS,
  createCameraBurstPlaylistFlow
} from "../src/ui/cameraBurstPlaylistFlow.js";
import { createCameraBurstRunner } from "../src/ui/cameraBurstRunner.js";
import { createCameraBurstRing } from "../src/ui/screens/cameraBurstRing.js";
import { createCameraShotFlight } from "../src/ui/screens/cameraShotFlight.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {number} size @param {boolean} sharp */
function makeRgbaBuffer(size, sharp) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const v = sharp ? ((x + y) % 2 === 0 ? 230 : 30) : 120;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe("Wave B [2.2]: burstPostScoreLogic & burstSharpnessService", () => {
  it("renormalizes weights over available signals and applies blink/blur penalties without false allFailed", () => {
    const missingSharp = scoreBurstFrame({
      shotId: "s-mock",
      burstIndex: 1,
      poseScore: 90,
      sharpness: null,
      blendshapes: null
    });
    expect(missingSharp.hasPoseScore).toBe(true);
    expect(missingSharp.hasSharpnessData).toBe(false);
    expect(missingSharp.isBlurry).toBe(false);
    expect(missingSharp.isBlinking).toBe(false);
    expect(missingSharp.failed).toBe(false);
    expect(missingSharp.qualityScore).toBe(90);

    const freeShotNoSignals = scoreBurstFrame({
      shotId: "s-free",
      burstIndex: 1,
      poseScore: 0,
      hasPoseScore: false,
      sharpness: null,
      blendshapes: null
    });
    expect(freeShotNoSignals.qualityScore).toBe(50);
    expect(freeShotNoSignals.failed).toBe(false);

    const openSharp = scoreBurstFrame({
      shotId: "s-good",
      burstIndex: 2,
      poseScore: 86,
      sharpness: { valid: true, variance: 280, sampleCount: 900, usedRoi: false },
      blendshapes: [
        { categoryName: "eyeBlinkLeft", score: 0.05 },
        { categoryName: "eyeBlinkRight", score: 0.08 }
      ]
    });
    const blinkingFrame = scoreBurstFrame({
      shotId: "s-blink",
      burstIndex: 1,
      poseScore: 94,
      sharpness: { valid: true, variance: 280, sampleCount: 900, usedRoi: false },
      blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.72 }]
    });
    const blurryFrame = scoreBurstFrame({
      shotId: "s-blur",
      burstIndex: 3,
      poseScore: 92,
      sharpness: { valid: true, variance: 25, sampleCount: 900, usedRoi: false },
      blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.05 }]
    });

    expect(blinkingFrame.isBlinking).toBe(true);
    expect(blurryFrame.isBlurry).toBe(true);
    expect(openSharp.qualityScore).toBeGreaterThan(blinkingFrame.qualityScore);
    expect(openSharp.qualityScore).toBeGreaterThan(blurryFrame.qualityScore);
    expect(BURST_BLINK_PENALTY).toBe(35);
    expect(BURST_BLUR_PENALTY).toBe(30);

    const sel = selectBestBurstShot("grp-1", [
      {
        shotId: "s-blink",
        burstIndex: 1,
        poseScore: 94,
        sharpness: { valid: true, variance: 280, sampleCount: 900, usedRoi: false },
        blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.72 }]
      },
      {
        shotId: "s-good",
        burstIndex: 2,
        poseScore: 86,
        sharpness: { valid: true, variance: 280, sampleCount: 900, usedRoi: false },
        blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.05 }]
      },
      {
        shotId: "s-blur",
        burstIndex: 3,
        poseScore: 92,
        sharpness: { valid: true, variance: 25, sampleCount: 900, usedRoi: false },
        blendshapes: [{ categoryName: "eyeBlinkLeft", score: 0.05 }]
      }
    ]);
    expect(sel.allFailed).toBe(false);
    expect(sel.bestShotId).toBe("s-good");
    expect(sel.bestBurstIndex).toBe(2);
    expect(sel.frames).toHaveLength(3);
    expect(Object.keys(sel.scoreByShotId)).toEqual(["s-blink", "s-good", "s-blur"]);
  });

  it("sets allFailed ONLY when every frame is blurry/blinking and still elects bestShotId without deleting frames", () => {
    const mockOnly = selectBestBurstShot("grp-mock", [
      { shotId: "m1", burstIndex: 1, poseScore: 80, sharpness: null, blendshapes: null },
      { shotId: "m2", burstIndex: 2, poseScore: 91, sharpness: null, blendshapes: null },
      { shotId: "m3", burstIndex: 3, poseScore: 85, sharpness: null, blendshapes: null }
    ]);
    expect(mockOnly.allFailed).toBe(false);
    expect(mockOnly.bestShotId).toBe("m2");
    expect(mockOnly.bestBurstIndex).toBe(2);

    const allBad = selectBestBurstShot("grp-bad", [
      {
        shotId: "b1",
        burstIndex: 1,
        poseScore: 78,
        sharpness: { valid: true, variance: 15, sampleCount: 400, usedRoi: false }
      },
      {
        shotId: "b2",
        burstIndex: 2,
        poseScore: 88,
        sharpness: { valid: true, variance: 50, sampleCount: 400, usedRoi: false }
      },
      {
        shotId: "b3",
        burstIndex: 3,
        poseScore: 82,
        blendshapes: [{ categoryName: "eyeBlinkRight", score: 0.85 }]
      }
    ]);
    expect(allBad.allFailed).toBe(true);
    expect(allBad.bestShotId).toBe("b2");
    expect(allBad.bestBurstIndex).toBe(2);
    expect(allBad.frames).toHaveLength(3);
  });

  it("samples 96x96 Laplacian synchronously and ALWAYS resets canvas width=height=0 in finally even on throw", () => {
    const video = /** @type {HTMLVideoElement} */ (
      /** @type {unknown} */ ({ videoWidth: 1280, videoHeight: 720, readyState: 4 })
    );
    const sharpCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({ data: makeRgbaBuffer(BURST_SHARPNESS_SAMPLE_SIZE, true) })
      })
    };
    const sharpRes = sampleVideoBurstSharpness(video, null, {
      createCanvas: () => /** @type {any} */ (sharpCanvas)
    });
    expect(sharpRes.valid).toBe(true);
    expect(sharpRes.variance).toBeGreaterThan(1000);
    expect(sharpCanvas.width).toBe(0);
    expect(sharpCanvas.height).toBe(0);

    const blurCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({ data: makeRgbaBuffer(BURST_SHARPNESS_SAMPLE_SIZE, false) })
      })
    };
    const blurRes = sampleVideoBurstSharpness(video, null, {
      createCanvas: () => /** @type {any} */ (blurCanvas)
    });
    expect(blurRes.valid).toBe(true);
    expect(blurRes.variance).toBe(0);
    expect(blurCanvas.width).toBe(0);
    expect(blurCanvas.height).toBe(0);

    const crashCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        drawImage: () => {
          throw new Error("GPU context lost");
        },
        getImageData: vi.fn()
      })
    };
    const crashRes = sampleVideoBurstSharpness(video, null, {
      createCanvas: () => /** @type {any} */ (crashCanvas)
    });
    expect(crashRes.valid).toBe(false);
    expect(crashCanvas.width).toBe(0);
    expect(crashCanvas.height).toBe(0);
  });
});

describe("Wave B [2.2]: cameraBurstRunner, cameraBurstPlaylistFlow, burstRing & thumb badge", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    clearShots();
    clearPoseQueue();
    navigateTo("camera");
    updateSettings({ captureMode: "burst", timer: 0, voice: false, voiceHints: false });
    updateRuntime({ cameraReady: true, cameraError: null, isRecordingPose: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearShots();
    clearPoseQueue();
  });

  it("runs sequential burst with 1-based burstIndex, supports legacy boolean capture and mid-burst cancelation", async () => {
    const progressLog = /** @type {Array<[number, number]>} */ ([]);
    const scoringLog = /** @type {number[]} */ ([]);
    const finishSpy = vi.fn();
    let seq = 0;

    const runner = createCameraBurstRunner({
      createBurstGroupId: () => "grp-seq",
      capture: vi.fn(async (score, _m, _g, _skip, meta) => {
        seq += 1;
        return {
          saved: true,
          shotId: `sh-${seq}`,
          burstGroupId: meta?.burstGroupId,
          burstIndex: meta?.burstIndex || seq,
          poseScore: score + seq,
          hasPoseScore: true,
          sharpness: { valid: true, variance: 150 + seq * 20, sampleCount: 400, usedRoi: false },
          blendshapes: null
        };
      }),
      isStreamReady: () => true,
      isCameraViewActive: () => true,
      getLastScore: () => 85,
      getMirror: () => false,
      onProgress: (i, t) => progressLog.push([i, t]),
      onScoringStart: (c) => scoringLog.push(c),
      onFinish: finishSpy
    });

    expect(await runner.start(84, false, true)).toBe(true);
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 3);

    expect(progressLog).toEqual([
      [1, BURST_SHOT_COUNT],
      [2, BURST_SHOT_COUNT],
      [3, BURST_SHOT_COUNT]
    ]);
    expect(scoringLog).toEqual([3]);
    expect(finishSpy).toHaveBeenCalledTimes(1);
    const [savedCount, lastScore, frames] = finishSpy.mock.calls[0];
    expect(savedCount).toBe(3);
    expect(lastScore).toBe(85);
    expect(frames.map((f) => f.burstIndex)).toEqual([1, 2, 3]);

    // Cancel mid-burst suppresses remaining captures
    const cancelSpy = vi.fn();
    const cancelCapture = vi.fn(async () => true);
    const runner2 = createCameraBurstRunner({
      capture: cancelCapture,
      isStreamReady: () => true,
      isCameraViewActive: () => false,
      getLastScore: () => 80,
      getMirror: () => false,
      onCancel: cancelSpy,
      onFinish: vi.fn()
    });
    expect(await runner2.start(80, false, true)).toBe(true);
    expect(runner2.cancel()).toBe(true);
    await vi.advanceTimersByTimeAsync(BURST_INTERVAL_MS * 4);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(cancelCapture).toHaveBeenCalledTimes(1);
  });

  it("annotates best shot without deleting frames, plays burstBestChime, and skips playlist advance on allFailed", () => {
    const chimeSpy = vi.spyOn(audioFxV13, "playBurstBestChime").mockImplementation(() => {});
    const stepSpy = vi.spyOn(audioFxV13, "playPlaylistAdvanceStep").mockImplementation(() => {});
    vi.spyOn(AudioFX, "shutter").mockImplementation(() => {});

    for (let i = 1; i <= 3; i += 1) {
      addCapturedShot({
        id: `burst-shot-${i}`,
        referenceId: "pose-1",
        imageBlob: null,
        imageUrl: `blob:b-${i}`,
        score: 82 + i,
        userLandmarks: null,
        refLandmarks: null,
        burstGroupId: "grp-annot",
        burstIndex: i,
        burstCount: 3,
        createdAt: 1000 + i
      });
    }

    const setBurstStatus = vi.fn();
    const setBurstRingState = vi.fn();
    const setBurstThumbCount = vi.fn();
    const setPlaylistBanner = vi.fn();

    const flow = createCameraBurstPlaylistFlow({
      isCameraViewActive: () => true,
      setBurstStatus,
      setBurstRingState,
      setBurstThumbCount,
      setPlaylistBanner
    });

    const okRes = flow.handleBurstFinished(3, [
      {
        saved: true,
        shotId: "burst-shot-1",
        burstGroupId: "grp-annot",
        burstIndex: 1,
        poseScore: 83,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 140, sampleCount: 300, usedRoi: false },
        blendshapes: null
      },
      {
        saved: true,
        shotId: "burst-shot-2",
        burstGroupId: "grp-annot",
        burstIndex: 2,
        poseScore: 91,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 320, sampleCount: 300, usedRoi: false },
        blendshapes: null
      },
      {
        saved: true,
        shotId: "burst-shot-3",
        burstGroupId: "grp-annot",
        burstIndex: 3,
        poseScore: 85,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 120, sampleCount: 300, usedRoi: false },
        blendshapes: null
      }
    ]);

    expect(okRes.selection?.bestShotId).toBe("burst-shot-2");
    expect(getState().shots).toHaveLength(3);
    expect(getState().selectedShotId).toBe("burst-shot-2");
    expect(getState().shots.find((s) => s.id === "burst-shot-2")?.isBurstBest).toBe(true);
    expect(getState().shots.find((s) => s.id === "burst-shot-1")?.isBurstBest).toBe(false);
    expect(chimeSpy).toHaveBeenCalledWith(false);
    expect(setBurstThumbCount).toHaveBeenCalledWith(3);
    expect(setBurstRingState).toHaveBeenCalledWith("done", 3);
    expect(setBurstStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "result", total: 3 })
    );

    vi.advanceTimersByTime(BURST_RESULT_PILL_MS);
    expect(setBurstStatus).toHaveBeenLastCalledWith(null);

    // All-failed keeps all 3 shots and skips chime + playlist auto-advance
    chimeSpy.mockClear();
    const badRes = flow.handleBurstFinished(3, [
      {
        saved: true,
        shotId: "burst-shot-1",
        burstGroupId: "grp-annot",
        burstIndex: 1,
        poseScore: 83,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 20, sampleCount: 300, usedRoi: false },
        blendshapes: null
      },
      {
        saved: true,
        shotId: "burst-shot-2",
        burstGroupId: "grp-annot",
        burstIndex: 2,
        poseScore: 91,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 30, sampleCount: 300, usedRoi: false },
        blendshapes: null
      },
      {
        saved: true,
        shotId: "burst-shot-3",
        burstGroupId: "grp-annot",
        burstIndex: 3,
        poseScore: 85,
        hasPoseScore: true,
        sharpness: { valid: true, variance: 15, sampleCount: 300, usedRoi: false },
        blendshapes: null
      }
    ]);
    expect(badRes.selection?.allFailed).toBe(true);
    expect(badRes.playlistScheduled).toBe(false);
    expect(getState().shots).toHaveLength(3);
    expect(chimeSpy).not.toHaveBeenCalled();
    expect(stepSpy).not.toHaveBeenCalled();
    expect(setBurstStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "all_failed" })
    );
    flow.cleanup();
  });

  it("renders 3-segment burst ring without emerald and shows .thumb-count-badge strictly when count > 1", () => {
    const viewport = document.createElement("div");
    const btnShutter = /** @type {HTMLButtonElement} */ (document.createElement("button"));
    const btnGallery = /** @type {HTMLButtonElement} */ (document.createElement("button"));

    const ring = createCameraBurstRing(btnShutter);
    expect(btnShutter.classList.contains("is-burst-mode")).toBe(false);
    ring.setState("capturing", 2);
    expect(btnShutter.classList.contains("is-burst-mode")).toBe(true);
    expect(ring.segments[0].classList.contains("is-done")).toBe(true);
    expect(ring.segments[1].classList.contains("is-done-2")).toBe(true);
    expect(ring.segments[2].classList.contains("is-done")).toBe(false);
    ring.cleanup();
    expect(btnShutter.classList.contains("is-burst-mode")).toBe(false);

    const flight = createCameraShotFlight({ viewportBox: viewport, btnGallery });
    const shots = [
      {
        id: "s1",
        referenceId: "",
        imageBlob: null,
        imageUrl: "blob:s1",
        score: 90,
        userLandmarks: null,
        refLandmarks: null,
        createdAt: 1000
      }
    ];
    flight.syncGalleryThumb(shots);
    expect(btnGallery.querySelector(".thumb-count-badge")).toBeNull();
    flight.setBurstThumbCount(1, shots);
    expect(btnGallery.querySelector(".thumb-count-badge")).toBeNull();
    flight.setBurstThumbCount(3, shots);
    expect(btnGallery.querySelector(".thumb-count-badge")?.textContent).toBe("3");
    flight.cleanup();

    const ringCode = fs.readFileSync(
      path.join(process.cwd(), "src/ui/screens/cameraBurstRing.js"),
      "utf8"
    );
    const waveBCss = fs.readFileSync(
      path.join(process.cwd(), "styles/cameraWaveBBurstPlaylist.css"),
      "utf8"
    );
    expect(ringCode).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    expect(waveBCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);
  });
});
