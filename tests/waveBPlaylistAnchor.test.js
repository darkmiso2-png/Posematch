/* global document */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPlaylistUiSnapshot,
  PLAYLIST_AUTO_ADVANCE_MS,
  resolvePlaylistPostShotAction
} from "../src/core/playlistSessionLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  clampSpotAnchorPos,
  computeAnkleMidpoint,
  createSpotAnchorDriftTracker,
  DEFAULT_SPOT_ANCHOR_POS,
  supportsSpotAnchor
} from "../src/core/spotAnchorLogic.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import {
  clearPoseQueue,
  clearShots,
  getState,
  navigateTo,
  setActiveReference,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { createCameraBurstPlaylistFlow } from "../src/ui/cameraBurstPlaylistFlow.js";
import { createCameraOverlayGestures } from "../src/ui/cameraOverlayGestures.js";
import { createCameraCaptureFx } from "../src/ui/screens/cameraCaptureFx.js";
import { createCameraSeriesBar } from "../src/ui/screens/cameraSeriesBar.js";
import { createCameraSpotAnchor } from "../src/ui/screens/cameraSpotAnchor.js";
import * as squircleMascot from "../src/ui/squircleMascot.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {string} id @param {string} name @param {"full" | "waist" | "closeup"} [framing] @param {"skeleton" | "silhouette" | "face"} [trackingMode] */
function makePose(id, name, framing = "full", trackingMode = "skeleton") {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: /** @type {const} */ ("preset"),
    category: /** @type {import("../src/core/types.js").PresetCategory} */ (
      framing === "full" ? "fullbody" : "portrait"
    ),
    framing,
    trackingMode,
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

/** @param {number} lx @param {number} ly @param {number} rx @param {number} ry @param {number} [lVis] @param {number} [rVis] */
function makeAnkleLandmarks(lx, ly, rx, ry, lVis = 0.9, rVis = 0.9) {
  const lms = createDefaultSkeleton();
  lms[27] = { x: lx, y: ly, visibility: lVis };
  lms[28] = { x: rx, y: ry, visibility: rVis };
  return lms;
}

describe("Wave B [3.1] & [AI-24]: playlistSessionLogic & spotAnchorLogic", () => {
  it("resolves post-shot actions and builds middot-free playlist UI snapshot", () => {
    expect(resolvePlaylistPostShotAction(["p1"], 0)).toEqual({ action: "none" });
    expect(resolvePlaylistPostShotAction(["p1", "p2", "p3"], 0)).toEqual({
      action: "advance",
      nextIndex: 1,
      nextPoseId: "p2"
    });
    expect(resolvePlaylistPostShotAction(["p1", "p2", "p3"], 2)).toEqual({ action: "complete" });

    const poses = [
      makePose("p1", "Стоя", "full"),
      makePose("p2", "Опора на стену", "full"),
      makePose("p3", "На стуле", "waist"),
      makePose("p4", "Портрет", "closeup", "face"),
      makePose("p5", "Шаг вперёд", "full")
    ];
    const snap = buildPlaylistUiSnapshot({
      poseQueue: poses.map((p) => p.id),
      poseQueueIndex: 1,
      poses,
      phase: "advancing",
      activeRef: poses[1]
    });
    expect(snap.labelText).toBe("2 из 5 Опора на стену");
    expect(snap.labelText).not.toContain("·");
    expect(snap.nextPoseName).toBe("На стуле");
    expect(snap.bannerText).toBe("Дальше: На стуле");
    expect(snap.supportsSpotAnchor).toBe(true);

    const waistSnap = buildPlaylistUiSnapshot({
      poseQueue: poses.map((p) => p.id),
      poseQueueIndex: 2,
      poses,
      phase: "active",
      activeRef: poses[2]
    });
    expect(waistSnap.supportsSpotAnchor).toBe(false);

    const doneSnap = buildPlaylistUiSnapshot({
      poseQueue: poses.map((p) => p.id),
      poseQueueIndex: 4,
      poses,
      phase: "completed",
      activeRef: poses[4]
    });
    expect(doneSnap.bannerText).toBe("Вся подборка готова");
    expect(doneSnap.supportsSpotAnchor).toBe(false);
  });

  it("computes ankle midpoint with single-ankle fallback, mirror X flip, clamp and drift hysteresis", () => {
    expect(supportsSpotAnchor(makePose("a", "Full", "full", "skeleton"))).toBe(true);
    expect(supportsSpotAnchor(makePose("b", "FullSil", "full", "silhouette"))).toBe(true);
    expect(supportsSpotAnchor(makePose("c", "FaceFull", "full", "face"))).toBe(false);
    expect(supportsSpotAnchor(makePose("d", "Waist", "waist", "skeleton"))).toBe(false);

    expect(clampSpotAnchorPos({ x: -1, y: 2 })).toEqual({ x: 0.08, y: 0.69 });
    expect(clampSpotAnchorPos({ x: NaN, y: Infinity })).toEqual(DEFAULT_SPOT_ANCHOR_POS);

    const both = computeAnkleMidpoint(makeAnkleLandmarks(0.3, 0.64, 0.5, 0.68), false);
    expect(both).toEqual({ x: 0.4, y: 0.66, detected: true });

    const mirrored = computeAnkleMidpoint(makeAnkleLandmarks(0.3, 0.64, 0.5, 0.68), true);
    expect(mirrored.x).toBeCloseTo(0.6, 5);
    expect(mirrored.detected).toBe(true);

    const singleAnkle = makeAnkleLandmarks(0.25, 0.78, 0.9, 0.9, 0.8, 0.1);
    expect(computeAnkleMidpoint(singleAnkle, false)).toEqual({ x: 0.25, y: 0.69, detected: true });

    const hiddenAnkles = makeAnkleLandmarks(0.2, 0.64, 0.3, 0.64, 0.1, 0.2);
    expect(computeAnkleMidpoint(hiddenAnkles, false)).toEqual({
      ...DEFAULT_SPOT_ANCHOR_POS,
      detected: false
    });

    const tracker = createSpotAnchorDriftTracker();
    const anchorPos = { x: 0.5, y: 0.68 };
    const far = makeAnkleLandmarks(0.7, 0.68, 0.7, 0.68);
    const mid = makeAnkleLandmarks(0.62, 0.68, 0.62, 0.68);
    const near = makeAnkleLandmarks(0.55, 0.68, 0.55, 0.68);

    // Enter requires 3 frames >= 0.14
    expect(tracker.update({ anchorPos, userLandmarks: far, active: true }).drifted).toBe(false);
    expect(tracker.update({ anchorPos, userLandmarks: far, active: true }).drifted).toBe(false);
    const driftedRes = tracker.update({ anchorPos, userLandmarks: far, active: true });
    expect(driftedRes.drifted).toBe(true);
    expect(driftedRes.tagText).toBe("Вернись сюда");
    expect(driftedRes.hintId).toBe("spot_return_anchor");
    expect(driftedRes.hint).toBe("Вернись на отметку");

    // Stays drifted inside hysteresis band (0.10 < dist < 0.14)
    expect(tracker.update({ anchorPos, userLandmarks: mid, active: true }).drifted).toBe(true);

    // Exit requires 2 frames <= 0.10
    expect(tracker.update({ anchorPos, userLandmarks: near, active: true }).drifted).toBe(true);
    expect(tracker.update({ anchorPos, userLandmarks: near, active: true }).drifted).toBe(false);

    // Suppressed while dragging or ankles hidden
    tracker.update({ anchorPos, userLandmarks: far, active: true });
    tracker.update({ anchorPos, userLandmarks: far, active: true });
    const dragState = tracker.update({
      anchorPos,
      userLandmarks: far,
      active: true,
      dragging: true
    });
    expect(dragState.drifted).toBe(false);
    expect(dragState.tagText).toBe("Перетяни, где стоять");
  });
});

describe("Wave B [3.1] & [AI-24]: auto-advance, seriesBar DOM, spotAnchor & gesture guards", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    clearShots();
    clearPoseQueue();
    navigateTo("camera");
    updateSettings({ captureMode: "auto", timer: 0, voice: false, voiceHints: false });
    updateRuntime({ cameraReady: true, cameraError: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearShots();
    clearPoseQueue();
  });

  it("auto-advances playlist after 1400ms, cancels cleanly on manual step/deactivate, and completes on final pose", () => {
    const stepSound = vi.spyOn(audioFxV13, "playPlaylistAdvanceStep").mockImplementation(() => {});
    const doneSound = vi
      .spyOn(audioFxV13, "playPlaylistCompleteChord")
      .mockImplementation(() => {});
    const st = getState();
    const ids = [st.presets[0].id, st.presets[1].id];
    startPoseQueue(ids);

    const setPlaylistBanner = vi.fn();
    const onAutoAdvancePose = vi.fn();
    const flow = createCameraBurstPlaylistFlow({
      isCameraViewActive: () => true,
      setPlaylistBanner,
      onAutoAdvancePose
    });

    expect(flow.handleSingleShotFinished()).toBe(true);
    expect(stepSound).toHaveBeenCalledWith(false);
    expect(setPlaylistBanner).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "advancing", nextIndex: 1 })
    );

    // Cancel before 1400ms prevents stale advance
    flow.onManualPoseStep();
    vi.advanceTimersByTime(PLAYLIST_AUTO_ADVANCE_MS + 100);
    expect(getState().poseQueueIndex).toBe(0);
    expect(onAutoAdvancePose).not.toHaveBeenCalled();

    // Let second trigger complete naturally
    expect(flow.handleSingleShotFinished()).toBe(true);
    vi.advanceTimersByTime(PLAYLIST_AUTO_ADVANCE_MS);
    expect(getState().poseQueueIndex).toBe(1);
    expect(onAutoAdvancePose).toHaveBeenCalledWith(1, 1);

    // Final pose triggers completion banner + chord
    expect(flow.handleSingleShotFinished()).toBe(true);
    expect(doneSound).toHaveBeenCalledWith(false);
    expect(setPlaylistBanner).toHaveBeenLastCalledWith({
      phase: "completed",
      text: "Вся подборка готова"
    });
    flow.cleanup();
  });

  it("binds spotAnchor listeners strictly on anchorEl (0 on viewportBox), releases pointerCapture on up/cancel/cleanup, and excludes Wave B controls", () => {
    const pinSound = vi.spyOn(audioFxV13, "playAnchorPinTick").mockImplementation(() => {});
    const dismissSound = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});

    const screenRoot = document.createElement("section");
    const viewportBox = /** @type {any} */ (document.createElement("div"));
    viewportBox.clientWidth = 390;
    viewportBox.clientHeight = 844;
    const bottomEl = document.createElement("div");
    const dockEl = document.createElement("div");
    bottomEl.appendChild(dockEl);

    const viewportAddSpy = vi.spyOn(viewportBox, "addEventListener");
    const onToggleAnchor = vi.fn();
    const onOpenGallery = vi.fn();

    const origCreateMascot = squircleMascot.createSquircleMascot;
    const updateSpies = /** @type {Array<ReturnType<typeof vi.spyOn>>} */ ([]);
    const destroySpies = /** @type {Array<ReturnType<typeof vi.spyOn>>} */ ([]);
    vi.spyOn(squircleMascot, "createSquircleMascot").mockImplementation((opts) => {
      const m = origCreateMascot(opts);
      updateSpies.push(vi.spyOn(m, "update"));
      destroySpies.push(vi.spyOn(m, "destroy"));
      return m;
    });

    const seriesBar = createCameraSeriesBar({
      screenRoot,
      viewportBox,
      bottomEl,
      dockEl,
      onToggleAnchor,
      onOpenGallery
    });
    const btnShutter = /** @type {HTMLButtonElement} */ (document.createElement("button"));
    const ringProgress = /** @type {any} */ (
      document.createElementNS("http://www.w3.org/2000/svg", "circle")
    );
    const btnGallery = /** @type {HTMLButtonElement} */ (document.createElement("button"));
    const captureFx = createCameraCaptureFx({
      screenRoot,
      viewportBox,
      btnShutter,
      ringProgress,
      btnGallery
    });
    const listenersBeforeAnchor = viewportAddSpy.mock.calls.length;
    expect(listenersBeforeAnchor).toBe(8);

    const anchor = createCameraSpotAnchor({ viewportBox });
    // SpotAnchor MUST add 0 listeners to viewportBox!
    expect(viewportAddSpy.mock.calls.length).toBe(8);

    const fullPose = makePose("f1", "Ростовая", "full");
    const waistPose = makePose("w1", "Сидя", "waist");
    anchor.syncContext({ activePlaylist: true, pose: fullPose });
    expect(anchor.toggle(makeAnkleLandmarks(0.4, 0.7, 0.6, 0.7), false)).toBe(true);
    expect(pinSound).toHaveBeenCalledWith(true);
    expect(anchor.isVisible()).toBe(true);

    // Drag with pointerCapture + stopPropagation + release on pointercancel & cleanup
    const anchorEl = /** @type {any} */ (anchor.el);
    anchorEl.setPointerCapture = vi.fn();
    anchorEl.releasePointerCapture = vi.fn();

    const stopProp = vi.fn();
    anchorEl.dispatchEvent({
      type: "pointerdown",
      pointerId: 7,
      clientX: 195,
      clientY: 590,
      stopPropagation: stopProp,
      preventDefault: vi.fn()
    });
    expect(stopProp).toHaveBeenCalled();
    expect(anchorEl.setPointerCapture).toHaveBeenCalledWith(7);
    expect(anchor.tagEl.textContent).toBe("Перетяни, где стоять");

    anchorEl.dispatchEvent({ type: "pointermove", pointerId: 7, clientX: 234, clientY: 632 });
    const draggedPos = anchor.getState().pos;
    expect(draggedPos.x).toBeGreaterThan(0.55);

    anchorEl.dispatchEvent({ type: "pointercancel", pointerId: 7 });
    expect(anchorEl.releasePointerCapture).toHaveBeenCalledWith(7);

    // Switching to another full-body pose keeps anchor position; waist pose hides it
    anchor.syncContext({ activePlaylist: true, pose: makePose("f2", "Ростовая 2", "full") });
    expect(anchor.isVisible()).toBe(true);
    expect(anchor.getState().pos).toEqual(draggedPos);

    anchor.syncContext({ activePlaylist: true, pose: waistPose });
    expect(anchor.isVisible()).toBe(false);

    // Toggle off on full pose plays softDismiss
    anchor.syncContext({ activePlaylist: true, pose: fullPose });
    expect(anchor.toggle()).toBe(false);
    expect(dismissSound).toHaveBeenCalledTimes(1);

    // Wave B controls excluded from Focus Mode & overlay gestures
    setActiveReference(fullPose);
    const gestures = createCameraOverlayGestures({ viewportBox, isAdjustActive: () => true });
    for (const cls of [
      "cam-spot-anchor",
      "cam-anchor-btn",
      "cam-series-row",
      "cam-burst-pill",
      "cam-pozy-pill"
    ]) {
      const target = document.createElement("div");
      target.className = cls;
      viewportBox.dispatchEvent({ type: "pointerdown", clientX: 150, clientY: 300, target });
      viewportBox.dispatchEvent({ type: "pointerup", clientX: 150, clientY: 300, target });
      expect(captureFx.isFocusMode()).toBe(false);
    }

    // Series bar renders burst pill priority, completion CTA, and destroys mascot on cleanup
    seriesBar.setBurstStatus({ phase: "result", completed: 3, total: 3 });
    expect(seriesBar.el.hidden).toBe(false);
    expect(seriesBar.el.querySelector(".cam-burst-label")?.textContent).toBe(
      "Выбрал лучший кадр из 3"
    );
    seriesBar.setBurstStatus(null);

    const st = getState();
    startPoseQueue([st.presets[0].id, st.presets[1].id]);
    seriesBar.render(getState());
    seriesBar.setPlaylistBanner({ phase: "completed", text: "Вся подборка готова" });
    const galBtn = /** @type {HTMLButtonElement} */ (seriesBar.el.querySelector("#cam-pl-gallery"));
    galBtn.click();
    expect(onOpenGallery).toHaveBeenCalledTimes(1);

    // Cleanup during active drag releases pointerCapture and pauses reusable mascots
    anchor.syncContext({ activePlaylist: true, pose: fullPose });
    anchor.toggle();
    anchorEl.releasePointerCapture.mockClear();
    anchorEl.dispatchEvent({ type: "pointerdown", pointerId: 9, clientX: 195, clientY: 590 });
    updateSpies.forEach((spy) => spy.mockClear());
    anchor.cleanup();
    expect(anchorEl.releasePointerCapture).toHaveBeenCalledWith(9);

    gestures.cleanup();
    captureFx.cleanup();
    seriesBar.cleanup();
    expect(updateSpies.length).toBeGreaterThanOrEqual(1);
    expect(
      updateSpies.every((spy) =>
        spy.mock.calls.some((args) => /** @type {any} */ (args[0])?.active === false)
      )
    ).toBe(true);
    expect(destroySpies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it("enforces static hygiene: 0 #34D399 in new files, 0 middots in Wave B UI strings, and 0 forbidden camera words", () => {
    const root = process.cwd();
    const zeroEmeraldFiles = [
      "src/core/burstPostScoreLogic.js",
      "src/core/playlistSessionLogic.js",
      "src/core/spotAnchorLogic.js",
      "src/services/burstSharpnessService.js",
      "src/ui/cameraBurstRunner.js",
      "src/ui/cameraBurstPlaylistFlow.js",
      "src/ui/screens/cameraSeriesSwipe.js",
      "src/ui/screens/cameraPlaylistDom.js",
      "src/ui/screens/cameraSeriesBar.js",
      "src/ui/screens/cameraShotFlight.js",
      "src/ui/screens/cameraBurstRing.js",
      "src/ui/screens/cameraSpotAnchor.js",
      "src/ui/cameraOverlayGestures.js",
      "src/ui/screens/cameraDockHelpers.js",
      "styles/cameraWaveBBurstPlaylist.css"
    ];
    for (const rel of zeroEmeraldFiles) {
      const code = fs.readFileSync(path.join(root, rel), "utf8");
      expect(code, `${rel} must not contain #34D399`).not.toMatch(/#34d399|52,\s*211,\s*153/i);
      if (rel.startsWith("src/ui/")) {
        expect(code, `${rel} must not contain forbidden camera labels`).not.toMatch(/фронт|тыл/i);
      }
      if (rel.includes("Playlist") || rel.includes("playlist") || rel.includes("SpotAnchor")) {
        expect(code, `${rel} must not contain middot`).not.toContain("·");
      }
    }
  });
});
