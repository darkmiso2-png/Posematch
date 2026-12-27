/* global document, Blob */
import { afterEach, describe, expect, it, vi } from "vitest";
import * as cameraHudLogic from "../src/core/cameraHudLogic.js";
import { DEFAULT_SETTINGS, FRAMING_LABELS } from "../src/core/constants.js";
import * as galleryBurstLogic from "../src/core/galleryBurstLogic.js";
import { removeShotAndResolveSelection } from "../src/core/galleryLogic.js";
import { nextCompareMode } from "../src/core/galleryV2Logic.js";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import * as overlayGeo from "../src/core/overlayGeometryLogic.js";
import { evaluatePose } from "../src/core/poseEvaluator.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { normalizeSettings } from "../src/core/settingsLogic.js";
import * as store from "../src/state/store.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createIdeasSheetHandlers } from "../src/ui/ideasSheetHandlers.js";
import { renderIdeaSurpriseSheet } from "../src/ui/ideasSurpriseSheetView.js";
import * as poseQrView from "../src/ui/poseQrSheetView.js";
import { mountCameraHeader } from "../src/ui/screens/cameraHeaderHud.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import {
  clickEl,
  importOptional,
  makeWave2Pose,
  qAll,
  qEl,
  readRel,
  setupWave2Dom
} from "./wave2AuditTestHelpers.js";
import {
  makeSheetCtx,
  makeShot,
  makeTargetPts,
  resetWave3Store,
  rotateSkeleton
} from "./wave3AuditTestHelpers.js";

afterEach(() => {
  resetWave3Store();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 3 Audit Polish — Frozen Acceptance Cases (AC-301..AC-309)", () => {
  it("AC-301: computeAnatomicalHeadOval computes neck-aligned center and rotation for tilted and vertical poses", () => {
    const fn = /** @type {any} */ (overlayGeo).computeAnatomicalHeadOval;
    expect(typeof fn).toBe("function");
    const tilted = fn(
      makeTargetPts({ 0: { x: 180, y: 100 }, 11: { x: 160, y: 150 }, 12: { x: 210, y: 150 } }),
      12
    );
    expect(tilted).toBeTruthy();
    expect(tilted.y).toBeLessThan(100);
    expect(tilted.rx).toBeCloseTo(12 * 1.32, 4);
    expect(tilted.ry).toBeCloseTo(12 * 1.68, 4);
    expect(tilted.rotation).not.toBe(0);
    expect(Math.sign(tilted.rotation)).toBe(Math.sign(Math.atan2(-5, 50)));

    const vert = fn(
      makeTargetPts({ 0: { x: 185, y: 100 }, 11: { x: 160, y: 150 }, 12: { x: 210, y: 150 } }),
      12
    );
    expect(vert).toBeTruthy();
    expect(vert.y).toBeLessThan(100);
    expect(vert.rotation).toBe(0);
  });

  it("AC-302: computeAnatomicalHeadOval falls back vertically without shoulders/short neck and returns null on invalid input", () => {
    const fn = /** @type {any} */ (overlayGeo).computeAnatomicalHeadOval;
    expect(typeof fn).toBe("function");
    const noSh = fn(makeTargetPts({ 0: { x: 185, y: 100 } }), 12);
    expect(noSh).toBeTruthy();
    expect([noSh.rotation, noSh.x]).toEqual([0, 185]);
    expect(noSh.y).toBeLessThan(100);

    const zeroNeck = fn(
      makeTargetPts({ 0: { x: 185, y: 150 }, 11: { x: 160, y: 150 }, 12: { x: 210, y: 150 } }),
      12
    );
    expect(zeroNeck).toBeTruthy();
    expect([zeroNeck.rotation, zeroNeck.x]).toEqual([0, 185]);
    expect(zeroNeck.y).toBeLessThan(150);

    expect(fn(makeTargetPts({ 0: { x: Number.NaN, y: 100 } }), 12)).toBeNull();
    expect(fn(makeTargetPts({ 0: { x: 185, y: 100, active: false } }), 12)).toBeNull();
    expect(fn(makeTargetPts({ 0: { x: 185, y: 100 } }), 0)).toBeNull();
  });

  it("AC-303: unifies 85% threshold defaults and Портрет label while keeping legacy 80% lossless", () => {
    expect(DEFAULT_SETTINGS.threshold).toBe(85);
    expect(DEFAULT_SETTINGS.autoThreshold).toBe(85);
    expect(FRAMING_LABELS.closeup).toBe("Портрет");

    const ref = createDefaultSkeleton();
    const res84 = evaluatePose(rotateSkeleton(ref, 17.12), ref, 1, 1, "full");
    const res85 = evaluatePose(rotateSkeleton(ref, 16.55), ref, 1, 1, "full");
    expect([res84.totalScore, res84.hintId]).toEqual([84, "almost"]);
    expect([res85.totalScore, res85.hintId]).toEqual([85, "hold"]);

    const hud84 = cameraHudLogic.resolveHudMatchVisual(
      /** @type {any} */ ({
        trackingState: "in_frame",
        score: 84,
        hint: "Почти",
        hasCameraError: false
      })
    );
    const hud85 = cameraHudLogic.resolveHudMatchVisual(
      /** @type {any} */ ({
        trackingState: "in_frame",
        score: 85,
        hint: "Держи",
        hasCameraError: false
      })
    );
    expect([hud84.tier, hud85.tier]).toEqual(["hint", "lock"]);

    const legacy = normalizeSettings({ threshold: 80, autoThreshold: 80 });
    expect([legacy.threshold, legacy.autoThreshold]).toEqual([80, 80]);
  });

  it("AC-304: enlarges #hud-tick contrast span and keeps Снять tab label in idle and armed states", () => {
    setupWave2Dom();
    const c = cameraHudLogic.computeThresholdTickCoords(85);
    const r1 = Math.hypot(Number(c.x1) - 12, Number(c.y1) - 12);
    const r2 = Math.hypot(Number(c.x2) - 12, Number(c.y2) - 12);
    expect(r2 - r1).toBeGreaterThanOrEqual(5.2);

    const hud = mountCameraHeader();
    expect(Number(hud.tickBg.getAttribute("stroke-width"))).toBeGreaterThan(
      Number(hud.tickFg.getAttribute("stroke-width"))
    );
    expect(String(hud.tickFg.getAttribute("stroke")).toUpperCase()).toBe("#FFFFFF");

    const host = document.createElement("div");
    const bar = createFloatingTabBar({ container: host, onNavigate: vi.fn() });
    const base = store.getState();
    bar.render({ ...base, currentScreen: "hub", activeReference: null, seriesMode: false });
    expect(qEl(host, ".tab-cam-label")?.textContent).toBe("Снять");
    bar.render({
      ...base,
      currentScreen: "hub",
      activeReference: makeWave2Pose(),
      seriesMode: false
    });
    expect(qEl(host, ".tab-cam-label")?.textContent).toBe("Снять");
    bar.destroy();
  });

  it("AC-305: flattens gallery strip order and selects visual neighbor on delete without reordering storage", () => {
    const flatten = /** @type {any} */ (galleryBurstLogic).flattenGalleryStripShots;
    expect(typeof flatten).toBe("function");
    expect(flatten([])).toEqual([]);
    const b1 = makeShot("b1", { burstGroupId: "g1", burstIndex: 1, createdAt: 1001 });
    const b2 = makeShot("b2", { burstGroupId: "g1", burstIndex: 2, createdAt: 1002 });
    const b3 = makeShot("b3", { burstGroupId: "g1", burstIndex: 3, createdAt: 1003 });
    const solo = makeShot("solo", { createdAt: 900 });
    const shots = [b3, b2, b1, solo];
    expect(flatten(shots).map((/** @type {any} */ s) => s.id)).toEqual(["b1", "b2", "b3", "solo"]);

    const delB2 = removeShotAndResolveSelection(shots, "b2", "b2");
    expect(delB2.selectedShotId).toBe("b3");
    expect(delB2.shots.map((s) => s.id)).toEqual(["b3", "b1", "solo"]);
    expect(removeShotAndResolveSelection(shots, "b3", "b3").selectedShotId).toBe("solo");
    expect(removeShotAndResolveSelection(shots, "solo", "solo").selectedShotId).toBe("b3");
  });

  it("AC-306: switches 50/50 in 1 click with below-stage scrubber and shows exactly 1 score badge for detected only", () => {
    setupWave2Dom();
    expect([nextCompareMode("off", "button"), nextCompareMode("split", "button")]).toEqual([
      "split",
      "off"
    ]);
    const root = document.createElement("section");
    const screen = createGalleryScreen(root, { onToast: vi.fn() });
    const det = makeShot("s-det", { score: 88 });
    const sil = makeShot("s-sil", { score: 0, trackingMode: "silhouette" });
    const base = store.getState();

    screen.render({ ...base, currentScreen: "gallery", shots: [det], selectedShotId: det.id });
    expect(qEl(root, "#gal-meta-score")?.hidden).toBe(false);
    expect(qEl(root, "#gal-meta-score")?.textContent).toContain("88%");
    expect(qAll(root, ".gal-thumb-score")).toHaveLength(0);
    const xrayPill = qEl(root, "#gal-xray-pill");
    expect(!xrayPill || xrayPill.hidden).toBe(true);

    clickEl(root, "#gal-btn-compare");
    const scrubber = qEl(root, ".gal-split-scrubber");
    const stage = qEl(root, "#gal-stage");
    expect(scrubber).toBeTruthy();
    expect(scrubber?.hidden).toBe(false);
    expect(stage?.contains(/** @type {Node} */ (scrubber))).toBe(false);

    screen.render({ ...base, currentScreen: "gallery", shots: [sil], selectedShotId: sil.id });
    expect(qEl(root, "#gal-meta-score")?.hidden).toBe(true);
    screen.cleanup();
  });

  it("AC-307: shows honest session-storage copy in Gallery Empty State and pins #gal-meta-details first", () => {
    setupWave2Dom();
    const root = document.createElement("section");
    const screen = createGalleryScreen(root, { onToast: vi.fn() });
    const base = store.getState();
    screen.render({ ...base, currentScreen: "gallery", shots: [], selectedShotId: null });
    expect(qEl(root, "#gal-empty")?.textContent || "").toMatch(/сесси|перезагруз|скач|памят/i);

    const b1 = makeShot("gb1", { burstGroupId: "gb", burstIndex: 1, isBurstBest: true, score: 92 });
    const b2 = makeShot("gb2", {
      burstGroupId: "gb",
      burstIndex: 2,
      isBurstBest: false,
      score: 80
    });
    for (const activeId of [b1.id, b2.id]) {
      screen.render({
        ...base,
        currentScreen: "gallery",
        shots: [b2, b1],
        selectedShotId: activeId
      });
      const subrow = qEl(root, ".gal-meta-subrow");
      expect(subrow?.children?.[0]?.id).toBe("gal-meta-details");
      expect(subrow?.children?.[1]?.id).toBe("gal-best-inline");
    }
    screen.cleanup();
  });

  it("AC-308: handles Web Share success, silent AbortError, fallback, and 0x0 QR canvas cleanup", async () => {
    const shareMod = await importOptional("../src/ui/screens/galleryShareAction.js");
    expect(shareMod?.shareGalleryShot).toBeTypeOf("function");
    const shareQrPose = /** @type {any} */ (poseQrView).shareQrPose;
    expect(shareQrPose).toBeTypeOf("function");

    const blob = new Blob(["img"], { type: "image/jpeg" });
    const dlFallback = vi.fn(() => true);
    const res1 = await shareMod.shareGalleryShot(makeShot("sh1"), {
      resolveBlob: async () => blob,
      onDownloadFallback: dlFallback,
      onToast: vi.fn(),
      isActive: () => true,
      navigatorObj: { share: vi.fn(async () => {}), canShare: () => true }
    });
    expect(res1).toMatchObject({ ok: true, method: "share" });

    const abortErr = Object.assign(new Error("Cancelled"), { name: "AbortError" });
    const res2 = await shareMod.shareGalleryShot(makeShot("sh2"), {
      resolveBlob: async () => blob,
      onDownloadFallback: dlFallback,
      onToast: vi.fn(),
      isActive: () => true,
      navigatorObj: {
        share: vi.fn(async () => {
          throw abortErr;
        }),
        canShare: () => true
      }
    });
    expect(res2).toMatchObject({ ok: false, method: "aborted" });
    expect(dlFallback).not.toHaveBeenCalled();

    const res3 = await shareMod.shareGalleryShot(makeShot("sh3"), {
      resolveBlob: async () => blob,
      onDownloadFallback: dlFallback,
      onToast: vi.fn(),
      isActive: () => true,
      navigatorObj: {}
    });
    expect(res3).toMatchObject({ ok: true, method: "download" });
    expect(dlFallback).toHaveBeenCalledTimes(1);

    const copyText = vi.fn(async () => true);
    const qrAbort = await shareQrPose({
      shareUrl: "https://pozy.app/#idea=sig-zg-sheet-08",
      title: "Поза",
      text: "Открой в Pozy",
      navigatorObj: {
        share: vi.fn(async () => {
          throw abortErr;
        })
      },
      copyText,
      renderPngBlob: async () => blob,
      isDisposed: () => false
    });
    expect(qrAbort.method).toBe("aborted");
    expect(copyText).not.toHaveBeenCalled();

    const qrCopy = await shareQrPose({
      shareUrl: "https://pozy.app/#idea=sig-zg-sheet-08",
      title: "Поза",
      text: "Открой в Pozy",
      navigatorObj: {},
      copyText,
      renderPngBlob: async () => null,
      isDisposed: () => false
    });
    expect(qrCopy).toMatchObject({ ok: true, method: "copy" });
    expect(readRel("src/ui/poseQrSheetView.js")).toMatch(/finally\s*\{[\s\S]*?\.width\s*=\s*0/s);
  });

  it("AC-309: Surprise deck shows counter, 3 buttons, flushes 145ms throw before saving to My Packs, and keeps set on quota error", () => {
    setupWave2Dom();
    vi.useFakeTimers();
    const cleanups = /** @type {Array<() => void>} */ ([]);
    const panel = document.createElement("div");
    const firstPose = IDEA_PACKS[0].poses[0];
    /** @type {string[]} */
    const ideaSetIds = [firstPose.id];
    const onSaveIdeaSet = vi.fn(() => ({ ok: true }));
    renderIdeaSurpriseSheet(
      panel,
      {},
      makeSheetCtx(cleanups),
      /** @type {any} */ ({
        getState: () => ({ ...store.getState(), ideaSetIds: [...ideaSetIds] }),
        onAddIdeaSetPose: (/** @type {string} */ id) => {
          if (!ideaSetIds.includes(id)) ideaSetIds.push(id);
          return { ok: true, added: true, ids: [...ideaSetIds] };
        },
        onSaveIdeaSet,
        onAddIdeaPack: () => ({ ok: true }),
        onShootIdeaPack: vi.fn(),
        onShootUserPack: vi.fn(),
        onRemoveUserPack: vi.fn()
      }),
      vi.fn(() => true)
    );
    expect(qEl(panel, ".surprise-deck-counter")?.textContent).toMatch(/\d+\s*\/\s*\d+/);
    expect(qEl(panel, ".surprise-reroll-btn")).toBeTruthy();
    expect(qEl(panel, ".surprise-add-btn")).toBeTruthy();
    expect(qEl(panel, ".surprise-shoot-btn")).toBeTruthy();
    expect(qEl(panel, ".surprise-save-my-btn")).toBeTruthy();

    clickEl(panel, ".surprise-add-btn");
    clickEl(panel, ".surprise-save-my-btn");
    expect(onSaveIdeaSet).toHaveBeenCalledTimes(1);
    expect(/** @type {any} */ (onSaveIdeaSet.mock.calls[0])[0].length).toBeGreaterThanOrEqual(2);
    for (const fn of cleanups) fn();

    const clearIdeaSet = vi.fn();
    const addCustomUserPack = vi.fn((title, poses) => ({
      ok: true,
      pack: { id: "u1", title, poses }
    }));
    const handlers = /** @type {any} */ (
      createIdeasSheetHandlers(
        /** @type {any} */ ({
          getState: () => ({
            ...store.getState(),
            savedCalibrations: [makeWave2Pose({ id: firstPose.id, name: "ЛОКАЛЬНЫЙ ДУБЛЬ" })]
          }),
          addIdeaPack: vi.fn(),
          removeUserPack: vi.fn(),
          startPoseQueue: vi.fn(),
          navigateTo: vi.fn(),
          closeSheet: vi.fn(),
          addCustomUserPack,
          clearIdeaSet
        })
      )
    );
    expect(typeof handlers.handleSaveIdeaSet).toBe("function");
    handlers.handleSaveIdeaSet([firstPose.id]);
    expect(/** @type {any} */ (addCustomUserPack.mock.calls[0])[1][0].name).toBe(firstPose.name);
    expect(clearIdeaSet).toHaveBeenCalledTimes(1);

    const clearOnErr = vi.fn();
    const handlersErr = /** @type {any} */ (
      createIdeasSheetHandlers(
        /** @type {any} */ ({
          getState: store.getState,
          addIdeaPack: vi.fn(),
          removeUserPack: vi.fn(),
          startPoseQueue: vi.fn(),
          navigateTo: vi.fn(),
          closeSheet: vi.fn(),
          addCustomUserPack: () => ({ ok: false, error: "quota" }),
          clearIdeaSet: clearOnErr
        })
      )
    );
    expect(handlersErr.handleSaveIdeaSet([firstPose.id]).ok).toBe(false);
    expect(clearOnErr).not.toHaveBeenCalled();
  });
});
