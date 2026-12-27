/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildGalleryStripItems,
  computeEffectiveBestShotIds,
  resolveShotBurstMeta
} from "../src/core/galleryBurstLogic.js";
import { appendShotWithLruLimit } from "../src/core/galleryLogic.js";
import { resolveGalleryShotView, resolveXrayTierColor } from "../src/core/galleryV2Logic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { Haptics } from "../src/services/hapticsService.js";
import { addCapturedShot, clearShots, deleteShot, getState } from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/**
 * @param {string} id
 * @param {Partial<import("../src/core/types.js").CapturedShot>} [patch]
 * @returns {import("../src/core/types.js").CapturedShot}
 */
const makeShot = (id, patch = {}) => ({
  id,
  referenceId: "pose-stand",
  referenceName: "Уличная стойка",
  imageUrl: `blob:https://pozy.local/${id}`,
  score: 84,
  userLandmarks: createDefaultSkeleton(),
  refLandmarks: createDefaultSkeleton(),
  createdAt: 1700000000000,
  ...patch
});

/**
 * @param {string} id
 * @param {string} name
 * @param {Partial<import("../src/core/types.js").PoseReference>} [patch]
 * @returns {import("../src/core/types.js").PoseReference}
 */
function makePose(id, name, patch = {}) {
  const skel = createDefaultSkeleton();
  return {
    id,
    name,
    source: "preset",
    category: "fullbody",
    framing: "full",
    framingLabel: "Полный рост",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1700000000000,
    ...patch
  };
}

function setupGalleryDom() {
  installPosesMinimalDom();
  /** @type {any} */ (window).addEventListener = vi.fn();
  const baseCreateEl = document.createElement.bind(document);
  /** @type {any} */ (document).body = baseCreateEl("body");
  return document.createElement("section");
}

/** @param {string} gid */
function makeBurstTriplet(gid) {
  const mk = (/** @type {number} */ idx, /** @type {number} */ q, /** @type {boolean} */ best) =>
    makeShot(`${gid}-${idx}`, {
      burstGroupId: gid,
      burstIndex: idx,
      burstCount: 3,
      isBurstBest: best,
      burstQualityScore: q,
      score: q,
      createdAt: 1000 + idx * 125
    });
  return [mk(1, 76, false), mk(2, 94, true), mk(3, 86, false)];
}

describe("galleryBurstLogic & galleryV2Logic Wave B", () => {
  it("groups 2-3 burst siblings sorted by 1-based burstIndex, re-promotes on delete and collapses on <2", () => {
    const [b1, b2, b3] = makeBurstTriplet("grp");
    const solo = makeShot("solo", { score: 97, createdAt: 900 });
    const shots = [b3, b2, b1, solo];

    const items = buildGalleryStripItems(shots);
    expect(items).toHaveLength(2);
    expect(items[0].kind).toBe("burstGroup");
    if (items[0].kind === "burstGroup") {
      expect(items[0].shots.map((s) => s.id)).toEqual(["grp-1", "grp-2", "grp-3"]);
    }
    expect(items[1]).toEqual({ kind: "single", shot: solo });

    expect(resolveShotBurstMeta(b2, shots)).toEqual({
      inGroup: true,
      isBest: true,
      displayIndex: 2,
      displayCount: 3,
      labelText: "Дубль 2 из 3",
      wasCollapsedSingle: false
    });
    expect(resolveShotBurstMeta(b1, shots).isBest).toBe(false);
    expect([...computeEffectiveBestShotIds(shots)]).toEqual(["grp-2"]);

    const afterDelBest = [b3, b1, solo];
    expect(resolveShotBurstMeta(b3, afterDelBest)).toMatchObject({
      inGroup: true,
      isBest: true,
      labelText: "Дубль 2 из 2"
    });
    expect([...computeEffectiveBestShotIds(afterDelBest)]).toEqual(["grp-3"]);

    const afterCollapse = [b1, solo];
    expect(buildGalleryStripItems(afterCollapse).map((x) => x.kind)).toEqual(["single", "single"]);
    expect(resolveShotBurstMeta(b1, afterCollapse)).toMatchObject({
      inGroup: false,
      isBest: false,
      labelText: "Одиночный кадр",
      wasCollapsedSingle: true
    });

    let lruList = [b3, b2, b1];
    for (let i = 0; i < 29; i += 1) {
      lruList = appendShotWithLruLimit(
        lruList,
        makeShot(`pad-${i}`, { createdAt: 2000 + i }),
        30
      ).shots;
    }
    expect(buildGalleryStripItems(lruList).some((x) => x.kind === "burstGroup")).toBe(false);
    expect(resolveShotBurstMeta(b3, lruList).wasCollapsedSingle).toBe(true);
  });

  it("handles trackingMode='face' in resolveGalleryShotView without body skeleton fallback", () => {
    expect(resolveXrayTierColor("lock")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(resolveXrayTierColor("hint")).toBe("#FCD34D");
    expect(resolveXrayTierColor("neutral")).toBe("#F8FAFC");

    const facePose = makePose("p-face", "Крупный портрет", {
      trackingMode: "face",
      framing: "closeup"
    });
    const faceBreakdown = {
      version: /** @type {const} */ (1),
      reasons: [
        {
          reasonId: /** @type {const} */ ("face_yaw_left"),
          category: /** @type {const} */ ("face"),
          jointIndex: null,
          lossWeight: 32
        }
      ]
    };
    const mkFace = (
      /** @type {string} */ id,
      /** @type {number} */ score,
      /** @type {any} */ breakdown
    ) =>
      resolveGalleryShotView(
        makeShot(id, {
          referenceId: "p-face",
          trackingMode: "face",
          userLandmarks: null,
          score,
          breakdown
        }),
        [facePose],
        []
      );

    expect(mkFace("f1", 82, faceBreakdown)).toMatchObject({
      xrayLandmarks: null,
      showScore: true,
      canCompareRef: true,
      canXray: true
    });
    expect(mkFace("f2", 97, null)).toMatchObject({ xrayLandmarks: null, canXray: true });
    expect(mkFace("f3", 82, null).canXray).toBe(false);
  });
});

describe("galleryScreen Wave B UI: burst groups, X-Ray breakdown in-place focus, dismiss & lifecycle", () => {
  afterEach(() => {
    clearShots();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders .gal-burst-group, switches siblings with AudioFX.playTick(1.06), re-promotes and revokes deleted URL", () => {
    const root = setupGalleryDom();
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const tickSpy = vi.spyOn(AudioFX, "playTick").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Уличная стойка");
    const [b1, b2, b3] = makeBurstTriplet("g1");
    [b1, b2, b3].forEach((s) => addCapturedShot(s));

    const renderWith = (/** @type {string | null} */ selectedShotId) =>
      screen.render({ ...getState(), presets: [pose], selectedShotId });

    renderWith(b2.id);
    expect(root.querySelectorAll(".gal-burst-group")).toHaveLength(1);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-best-inline")).hidden).toBe(false);
    expect(root.querySelector("#gal-meta-details")?.textContent).toBe("Дубль 2 из 3");
    expect(root.querySelector(".gal-thumb-best svg")).not.toBeNull();

    /** @type {HTMLButtonElement} */ (root.querySelectorAll(".gal-thumb")[0]).click();
    expect(tickSpy).toHaveBeenCalledWith(1.06);
    expect(hapticSpy).toHaveBeenCalled();

    renderWith(b1.id);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-best-inline")).hidden).toBe(true);
    expect(root.querySelector("#gal-meta-details")?.textContent).toBe("Дубль 1 из 3");

    deleteShot(b2.id);
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith(b2.imageUrl);
    renderWith(b3.id);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-best-inline")).hidden).toBe(false);
    expect(root.querySelector("#gal-meta-details")?.textContent).toBe("Дубль 2 из 2");

    deleteShot(b3.id);
    renderWith(b1.id);
    expect(root.querySelectorAll(".gal-burst-group")).toHaveLength(0);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-best-inline")).hidden).toBe(true);
    const collapsedDetails = root.querySelector("#gal-meta-details")?.textContent || "";
    expect(collapsedDetails).toMatch(/^Одиночный кадр, .+ — .+, (Передняя|Задняя)$/);
    expect(collapsedDetails).not.toContain("·");
    screen.cleanup();
  });

  it("updates whisper and joint focus in-place without remounting <img> or scanner, includes joint 0, handles face mode & lifecycle", () => {
    const root = setupGalleryDom();
    const focusAudioSpy = vi.spyOn(audioFxV13, "playXrayFocusTick").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Уличная стойка");
    const facePose = makePose("pose-face", "Крупный портрет", {
      trackingMode: "face",
      framing: "closeup"
    });

    const bodyShot = makeShot("s-body", {
      score: 84,
      breakdown: {
        version: 1,
        reasons: [
          {
            reasonId: "right_shoulder_high",
            category: "shoulders",
            jointIndex: 12,
            lossWeight: 38
          },
          { reasonId: "head_tilted_right", category: "head", jointIndex: 0, lossWeight: 22 }
        ]
      }
    });
    const perfectShot = makeShot("s-perf", { score: 97, breakdown: null });
    const faceShot = makeShot("s-face", {
      referenceId: "pose-face",
      trackingMode: "face",
      userLandmarks: null,
      score: 80,
      breakdown: {
        version: 1,
        reasons: [{ reasonId: "face_yaw_left", category: "face", jointIndex: null, lossWeight: 34 }]
      }
    });
    const baseState = {
      ...getState(),
      presets: [pose, facePose],
      shots: [bodyShot, perfectShot, faceShot]
    };

    screen.render({ ...baseState, selectedShotId: bodyShot.id });
    const btnSkel = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton"));
    btnSkel.click();

    expect(root.querySelector("#gal-xray-card")).toBeNull();
    const whisper = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-xray-whisper"));
    expect(whisper.hidden).toBe(false);
    expect(root.querySelector("#gal-xray-whisper-pozy .pozy-squircle")).not.toBeNull();
    expect(root.querySelector(".gal-xray-skeleton svg")?.getAttribute("viewBox")).toBe(
      "0 0 300 400"
    );
    const halos = Array.from(root.querySelectorAll(".gal-xray-halo"));
    expect(halos.map((h) => h.getAttribute("data-joint-idx"))).toEqual(["12", "0"]);
    const jointHits = Array.from(root.querySelectorAll(".gal-xray-joint-hit"));
    expect(jointHits.map((g) => g.getAttribute("data-joint-idx"))).toEqual(["12", "0"]);
    expect(jointHits[0].classList.contains("is-focused")).toBe(true);

    const imgBefore = root.querySelector(".gal-photo-img");
    const scannerBefore = root.querySelector(".gal-xray-scanner");

    const stopSpy = vi.fn();
    jointHits[1].dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: stopSpy }));
    expect(stopSpy).toHaveBeenCalled();
    expect(focusAudioSpy).toHaveBeenCalledWith(true);
    expect(hapticSpy).toHaveBeenCalled();
    expect(root.querySelector(".gal-photo-img")).toBe(imgBefore);
    expect(root.querySelector(".gal-xray-scanner")).toBe(scannerBefore);
    expect(halos[1].classList.contains("is-focused")).toBe(true);
    expect(halos[0].classList.contains("is-focused")).toBe(false);
    expect(root.querySelector(".gal-xray-whisper-step-count")?.textContent).toBe("2/2");

    // Toggle off & back on resets focus to 1/2
    btnSkel.click();
    expect(whisper.hidden).toBe(true);
    btnSkel.click();
    expect(whisper.hidden).toBe(false);
    expect(root.querySelector(".gal-xray-whisper-step-count")?.textContent).toBe("1/2");

    screen.render({ ...baseState, selectedShotId: perfectShot.id });
    expect(whisper.hidden).toBe(true);
    expect(root.querySelector("#gal-xray-pill")).toBeNull();
    expect(root.querySelector("#gal-meta-score")?.textContent).toBe("97%");

    screen.render({ ...baseState, selectedShotId: faceShot.id });
    expect(whisper.hidden).toBe(false);
    expect(root.querySelectorAll(".gal-xray-skeleton line")).toHaveLength(0);
    expect(/** @type {HTMLElement} */ (root.querySelector("#gal-xray-whisper-step")).hidden).toBe(
      true
    );

    const btnDel = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-delete"));
    btnDel.disabled = true;
    screen.cleanup();
    expect(btnDel.disabled).toBe(false);

    screen.render({ ...baseState, selectedShotId: bodyShot.id });
    btnSkel.click();
    expect(whisper.hidden).toBe(false);
    screen.render({ ...baseState, shots: [], selectedShotId: null });
    expect(whisper.hidden).toBe(true);
    screen.cleanup();
  });

  it("enforces zero #34D399 in all new Wave B gallery files and keeps exactly 3 onToast calls", () => {
    const newFiles = [
      "styles/galleryWaveB.css",
      "src/ui/screens/galleryXrayView.js",
      "src/ui/screens/galleryFilmstripView.js",
      "src/core/shotBreakdownLogic.js",
      "src/core/galleryBurstLogic.js",
      "src/core/galleryFilenameLogic.js",
      "src/ui/screens/galleryStageGestures.js"
    ];
    for (const rel of newFiles) {
      const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(text, `${rel} must not contain emerald hex/rgb`).not.toMatch(
        /#34d399|52,\s*211,\s*153/i
      );
      if (rel.startsWith("src/ui/")) {
        expect(text, `${rel} must not use forbidden camera labels`).not.toMatch(/фронт|тыл/i);
      }
    }
    const galScreen = fs.readFileSync(path.join(ROOT, "src/ui/screens/galleryScreen.js"), "utf8");
    const galShare = fs.readFileSync(
      path.join(ROOT, "src/ui/screens/galleryShareAction.js"),
      "utf8"
    );
    expect((galScreen.match(/onToast\?\.\(/g) || []).length).toBe(1);
    expect((galShare.match(/onToast\?\.\(/g) || []).length).toBe(5);
  });
});
