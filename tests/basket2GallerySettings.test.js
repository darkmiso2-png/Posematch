/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCompareButtonLabel,
  getGallerySubhint,
  nextCompareMode
} from "../src/core/galleryV2Logic.js";
import { cloneLandmarks, createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  BREAKDOWN_JOINT_ANCHORS,
  computeShotBreakdown,
  findBreakdownReasonIndexByJoint,
  getBreakdownJointAnchor,
  getBreakdownReasonText,
  MAX_BREAKDOWN_REASONS,
  nextBreakdownReasonIndex
} from "../src/core/shotBreakdownLogic.js";
import * as audioFxBasket2 from "../src/services/audioFxBasket2.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import { Haptics } from "../src/services/hapticsService.js";
import { clearShots, getState } from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();
/** @param {string} rel */
const readRepo = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/**
 * @param {string} id
 * @param {Partial<import("../src/core/types.js").CapturedShot>} [patch]
 * @returns {import("../src/core/types.js").CapturedShot}
 */
const makeShot = (id, patch = {}) => ({
  id,
  referenceId: "pose-stand",
  referenceName: "Полоборота к камере",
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
 * @returns {import("../src/core/types.js").PoseReference}
 */
function makePose(id, name) {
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
    createdAt: 1700000000000
  };
}

function setupGalleryDom() {
  installPosesMinimalDom();
  const origCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = /** @type {any} */ (origCreate(tag));
    el.remove ||= () => {
      const kids = el.parentElement?.children;
      const i = Array.isArray(kids) ? kids.indexOf(el) : -1;
      if (i >= 0) kids.splice(i, 1);
      el.parentElement = null;
    };
    return el;
  });
  /** @type {any} */ (window).addEventListener = vi.fn();
  /** @type {any} */ (document).body = document.createElement("body");
  return document.createElement("section");
}

afterEach(() => {
  clearShots();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Basket 2 Core: 3 warm breakdown tips, joint anchors & explicit Эталон cycle", () => {
  it("computes up to 3 actionable warm tips on «ты» with stable joint anchor mapping and 0 middots", () => {
    expect(MAX_BREAKDOWN_REASONS).toBe(3);
    const ref = cloneLandmarks(createDefaultSkeleton());
    const user = cloneLandmarks(createDefaultSkeleton());
    user[11].y -= 0.12;
    user[14] = { x: 0.24, y: 0.36, z: 0, visibility: 1 };
    user[16] = { x: 0.32, y: 0.22, z: 0, visibility: 1 };
    user[26] = { x: 0.3, y: 0.72, z: 0, visibility: 1 };

    const breakdown = computeShotBreakdown({ score: 78, userLandmarks: user, refLandmarks: ref });
    expect(breakdown?.reasons).toHaveLength(3);
    for (const reason of breakdown?.reasons || []) {
      const ru = getBreakdownReasonText(reason.reasonId, "RU");
      expect(ru.length).toBeGreaterThan(8);
      expect(ru).not.toContain("·");
      expect(ru).not.toMatch(/фронт|тыл/i);
      expect(typeof reason.jointIndex).toBe("number");
    }

    expect(Object.isFrozen(BREAKDOWN_JOINT_ANCHORS)).toBe(true);
    expect(getBreakdownJointAnchor("left_shoulder_high")).toBe(11);
    expect(getBreakdownJointAnchor("right_elbow_straight")).toBe(14);
    expect(getBreakdownJointAnchor("right_knee_angle")).toBe(26);
    expect(getBreakdownJointAnchor("head_tilted_left")).toBe(0);
    expect(getBreakdownJointAnchor("camera_pitch_high")).toBeNull();
    expect(getBreakdownJointAnchor("face_yaw_left")).toBeNull();

    const sampleReasons =
      /** @type {import("../src/core/runtimeTypes.js").ShotBreakdownReason[]} */ ([
        { reasonId: "left_shoulder_high", category: "shoulders", jointIndex: 11, lossWeight: 42 },
        { reasonId: "torso_turned", category: "torso", jointIndex: 11, lossWeight: 30 },
        { reasonId: "right_knee_angle", category: "legs", jointIndex: 26, lossWeight: 18 }
      ]);
    expect(findBreakdownReasonIndexByJoint(sampleReasons, 11, -1)).toBe(0);
    expect(findBreakdownReasonIndexByJoint(sampleReasons, 11, 0)).toBe(1);
    expect(findBreakdownReasonIndexByJoint(sampleReasons, 26, 1)).toBe(2);
    expect(findBreakdownReasonIndexByJoint(sampleReasons, 99, 0)).toBe(-1);
    expect(nextBreakdownReasonIndex(0, 3)).toBe(1);
    expect(nextBreakdownReasonIndex(2, 3)).toBe(0);
    expect(nextBreakdownReasonIndex(0, 0)).toBe(-1);
  });

  it("cycles Эталон explicitly off -> pip -> split -> off with dynamic labels and Разбор subhint", () => {
    expect(nextCompareMode("off", "button")).toBe("pip");
    expect(nextCompareMode("pip", "button")).toBe("split");
    expect(nextCompareMode("split", "button")).toBe("off");
    expect(nextCompareMode("pip", "pip")).toBe("split");

    expect(getCompareButtonLabel("off")).toBe("Эталон");
    expect(getCompareButtonLabel("pip")).toBe("Эталон: PiP");
    expect(getCompareButtonLabel("split")).toBe("50/50");
    expect(
      getGallerySubhint(
        {
          status: "detected",
          title: "x",
          pose: null,
          score: 84,
          tier: "hint",
          canCompareRef: true,
          canXray: true,
          showScore: true,
          isUnrecognized: false,
          xrayLandmarks: null
        },
        "off"
      )
    ).toContain("Разбор");
  });
});

describe("Basket 2 Gallery X-Ray Variant C: Glass whisper, clickable joints, 50/50 & 1-tap mentor pills", () => {
  it("keeps .gal-strip visible, removes #gal-xray-card, cycles whisper & clickable joints in-place without scanner restart", () => {
    vi.useFakeTimers();
    const root = setupGalleryDom();
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const focusSpy = vi.spyOn(audioFxV13, "playXrayFocusTick").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const clearSpy = vi.spyOn(window, "clearTimeout");

    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Полоборота к камере");
    const shot = makeShot("s-c", {
      score: 84,
      breakdown: {
        version: 1,
        reasons: [
          { reasonId: "left_shoulder_high", category: "shoulders", jointIndex: 11, lossWeight: 40 },
          { reasonId: "right_elbow_straight", category: "arms", jointIndex: 14, lossWeight: 28 },
          { reasonId: "right_knee_angle", category: "legs", jointIndex: 26, lossWeight: 19 }
        ]
      }
    });
    screen.render({ ...getState(), presets: [pose], shots: [shot], selectedShotId: shot.id });

    // No heavy card; bottom filmstrip stays visible; Разбор chip has --coat-c2 micro-dot
    expect(root.querySelector("#gal-xray-card")).toBeNull();
    const strip = /** @type {HTMLElement} */ (root.querySelector("#gal-strip"));
    expect(strip.hidden).toBe(false);
    expect(strip.querySelectorAll(".gal-thumb")).toHaveLength(1);

    const btnSkel = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton"));
    expect(btnSkel.querySelector("span")?.textContent).toBe("Разбор");
    expect(btnSkel.innerHTML).not.toContain("Скелет");
    const dot = /** @type {HTMLElement} */ (root.querySelector("#gal-btn-skeleton-dot"));
    expect(dot.hidden).toBe(false);

    // Pin Разбор -> whisper bar + 3 clickable glowing joints + dot hidden
    btnSkel.click();
    expect(dot.hidden).toBe(true);
    expect(strip.hidden).toBe(false);

    const whisper = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-xray-whisper"));
    const whisperText = /** @type {HTMLElement} */ (root.querySelector("#gal-xray-whisper-text"));
    const whisperCount = /** @type {HTMLElement} */ (
      root.querySelector(".gal-xray-whisper-step-count")
    );
    expect(whisper.hidden).toBe(false);
    expect(whisperText.textContent).toBe("Опусти левое плечо чуть ниже");
    expect(whisperCount.textContent).toBe("1/3");

    const imgBefore = root.querySelector(".gal-photo-img");
    const scannerBefore = root.querySelector(".gal-xray-scanner");
    const jointHits = Array.from(root.querySelectorAll(".gal-xray-joint-hit"));
    expect(jointHits.map((g) => g.getAttribute("data-joint-idx"))).toEqual(["11", "14", "26"]);
    expect(jointHits[0].classList.contains("is-focused")).toBe(true);

    // Click 3rd lagging joint directly on SVG -> in-place update, 0 scanner/img remount, wink
    const jointStop = vi.fn();
    jointHits[2].dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: jointStop }));
    expect(jointStop).toHaveBeenCalled();
    expect(focusSpy).toHaveBeenCalledWith(true);
    expect(hapticSpy).toHaveBeenCalled();
    expect(root.querySelector(".gal-photo-img")).toBe(imgBefore);
    expect(root.querySelector(".gal-xray-scanner")).toBe(scannerBefore);
    expect(whisperText.textContent).toBe("Смягчи угол правого колена");
    expect(whisperCount.textContent).toBe("3/3");
    expect(jointHits[2].classList.contains("is-focused")).toBe(true);
    expect(jointHits[0].classList.contains("is-focused")).toBe(false);
    const whisperMascotEl = /** @type {HTMLElement} */ (
      root.querySelector("#gal-xray-whisper-pozy .pozy-squircle")
    );
    expect(whisperMascotEl.dataset.emotion).toBe("wink");
    vi.advanceTimersByTime(700);
    expect(whisperMascotEl.dataset.emotion).toBe("happy");

    // Click whisper bar -> cycles 3/3 -> 1/3 -> 2/3 in-place with playMentorTip(true) + wink
    const whisperStop = vi.fn();
    whisper.dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: whisperStop }));
    expect(whisperStop).toHaveBeenCalled();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector(".gal-photo-img")).toBe(imgBefore);
    expect(root.querySelector(".gal-xray-scanner")).toBe(scannerBefore);
    expect(whisperCount.textContent).toBe("1/3");
    expect(whisperText.textContent).toBe("Опусти левое плечо чуть ниже");
    expect(whisperMascotEl.dataset.emotion).toBe("wink");

    whisper.click();
    expect(whisperCount.textContent).toBe("2/3");
    expect(whisperText.textContent).toBe("Согни правый локоть мягче");
    expect(root.querySelector(".gal-xray-scanner")).toBe(scannerBefore);

    // Aspect load refresh preserves focused joint & clickable .gal-xray-joint-hit handlers
    const photoImg = /** @type {any} */ (root.querySelector(".gal-photo-img"));
    Object.assign(photoImg, { complete: true, naturalWidth: 1600, naturalHeight: 900 });
    photoImg.dispatchEvent({ type: "load" });
    expect(root.querySelector(".gal-xray-skeleton svg")?.getAttribute("viewBox")).toBe(
      "0 0 711.1 400"
    );
    const refreshedHits = Array.from(root.querySelectorAll(".gal-xray-joint-hit"));
    expect(refreshedHits[1].classList.contains("is-focused")).toBe(true);
    /** @type {HTMLElement} */ (refreshedHits[0]).click();
    expect(whisperCount.textContent).toBe("1/3");

    // Cleanup destroys whisper mascot timers cleanly
    clearSpy.mockClear();
    screen.cleanup();
    expect(clearSpy).toHaveBeenCalled();
    expect(root.querySelector("#gal-xray-whisper-pozy")?.children).toHaveLength(0);
  });

  it("handles explicit Эталон button cycle, PiP ⤢ 50/50 badge, split tags & hides #gal-xray-pill in split", () => {
    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Полоборота к камере");
    const shot = makeShot("s-split", { score: 84 });
    screen.render({ ...getState(), presets: [pose], shots: [shot], selectedShotId: shot.id });

    const btnCompare = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare"));
    const btnSkel = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton"));
    const xrayPill = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-xray-pill"));

    expect(btnCompare.querySelector("span")?.textContent).toBe("Эталон");
    btnCompare.click();
    expect(btnCompare.querySelector("span")?.textContent).toBe("Эталон: PiP");
    expect(root.querySelector("#gal-ref-pip .gal-ref-pip-expand")?.textContent).toBe("⤢ 50/50");

    // Clicking Эталон again upgrades straight to 50/50 split!
    btnCompare.click();
    expect(btnCompare.querySelector("span")?.textContent).toBe("50/50");
    expect(root.querySelector(".gal-split-view")).not.toBeNull();
    expect(root.querySelector(".gal-split-tag--ref")?.textContent).toBe("Эталон");
    expect(root.querySelector(".gal-split-tag--shot")?.textContent).toBe("Твой кадр");

    // Pin Разбор inside 50/50 -> #gal-xray-pill hidden (no seam collision), shot tag shows "84% Твой кадр"
    btnSkel.click();
    expect(xrayPill.hidden).toBe(true);
    expect(root.querySelector(".gal-split-tag--shot")?.textContent).toBe("84% Твой кадр");

    // Clicking 50/50 closes compare -> off ("Эталон"), #gal-xray-pill returns
    btnCompare.click();
    expect(btnCompare.querySelector("span")?.textContent).toBe("Эталон");
    expect(root.querySelector(".gal-split-view")).toBeNull();
    expect(xrayPill.hidden).toBe(false);
    screen.cleanup();
  });

  it("makes %, #gal-xray-pill, ★ Лучший кадр серии & Поза не распознана clickable 1-tap Pozy mentor pills", () => {
    const root = setupGalleryDom();
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Шаг вперёд");
    const bestShot = makeShot("b-best", {
      score: 91,
      burstGroupId: "grp",
      burstIndex: 2,
      burstCount: 3,
      isBurstBest: true,
      burstQualityScore: 91
    });
    const otherShot = makeShot("b-other", {
      score: 76,
      burstGroupId: "grp",
      burstIndex: 1,
      burstCount: 3,
      isBurstBest: false,
      burstQualityScore: 76
    });
    const unrecShot = makeShot("u-1", { score: 0 });
    const base = { ...getState(), presets: [pose], shots: [otherShot, bestShot, unrecShot] };

    screen.render({ ...base, selectedShotId: bestShot.id });
    const mentorTip = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-mentor-tip"));
    const mentorText = /** @type {HTMLElement} */ (root.querySelector("#gal-mentor-tip-text"));
    const bestBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-best-inline"));
    const metaScore = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-meta-score"));
    const xrayPill = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-xray-pill"));

    expect(mentorTip.hidden).toBe(true);
    // While X-Ray is inactive, #gal-xray-pill is unfocusable (tabIndex=-1) and ignores clicks
    expect(xrayPill.tabIndex).toBe(-1);
    xrayPill.click();
    expect(mentorSpy).not.toHaveBeenCalled();
    expect(mentorTip.hidden).toBe(true);

    bestBtn.click();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(mentorTip.hidden).toBe(false);
    expect(mentorText.textContent).toContain("91%");
    expect(mentorText.textContent).not.toContain("·");
    expect(root.querySelector("#gal-mentor-tip-pozy .pozy-squircle")).not.toBeNull();

    // Tap meta % opens X-Ray + switches mentor tip to accuracy copy & unlocks #gal-xray-pill focus
    mentorSpy.mockClear();
    metaScore.click();
    expect(mentorSpy).toHaveBeenCalledWith(true);
    expect(root.querySelector("#gal-stage")?.classList.contains("is-xray")).toBe(true);
    expect(xrayPill.tabIndex).toBe(0);
    expect(mentorTip.dataset.mentorKind).toBe("score");

    // Tap #gal-xray-pill stops propagation and toggles score tip without closing PiP/X-Ray
    const pillStop = vi.fn();
    xrayPill.dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: pillStop }));
    expect(pillStop).toHaveBeenCalled();
    expect(mentorTip.hidden).toBe(true);
    expect(root.querySelector("#gal-stage")?.classList.contains("is-xray")).toBe(true);

    // Switch to unrecognized shot -> tip resets, tapping #gal-unrecognized-pill opens puzzled Pozy tip
    screen.render({ ...base, selectedShotId: unrecShot.id });
    expect(mentorTip.hidden).toBe(true);
    const unrecPill = /** @type {HTMLButtonElement} */ (
      root.querySelector("#gal-unrecognized-pill")
    );
    const unrecStop = vi.fn();
    unrecPill.dispatchEvent(/** @type {any} */ ({ type: "click", stopPropagation: unrecStop }));
    expect(unrecStop).toHaveBeenCalled();
    expect(mentorTip.hidden).toBe(false);
    expect(mentorTip.dataset.mentorKind).toBe("unrecognized");
    expect(mentorText.textContent).toContain("Сравни с эталоном");
    expect(
      /** @type {HTMLElement} */ (root.querySelector("#gal-mentor-tip-pozy .pozy-squircle")).dataset
        .emotion
    ).toBe("puzzled");

    // Tap mentor tip itself dismisses it cleanly
    mentorTip.click();
    expect(mentorTip.hidden).toBe(true);
    screen.cleanup();
  });
});

describe("Basket 2 Settings residual fix & strict Gallery/Settings CSS & DOM-free invariants", () => {
  it("strips --coat-rim-1 from .lang-opt-badge (neutral 6.5px stamp) and updates settingsCards.css to v1.3", () => {
    const sheetCss = readRepo("styles/sheetViews.css");
    const badgeRule = sheetCss.match(/\.lang-opt-badge\s*\{[\s\S]*?\}/)?.[0] || "";
    expect(badgeRule).toContain("border-radius: 6.5px");
    expect(badgeRule).toContain("rgba(255, 255, 255, 0.14)");
    expect(badgeRule).toContain("var(--calib-tool-disabled)");
    expect(badgeRule).not.toContain("--coat-rim");
    expect(badgeRule.toLowerCase()).not.toMatch(/#34d399|52,\s*211,\s*153/);

    const cardsCss = readRepo("styles/settingsCards.css");
    expect(cardsCss.split("\n")[0]).toContain("v1.3");
    expect(cardsCss.split("\n")[0]).not.toContain("v1.2");
  });

  it("enforces IGNORED_STAGE_TARGETS, pointer-events isolation, 7px split tags, hover media, 0 emerald leaks & DOM-free core", () => {
    const gestures = readRepo("src/ui/screens/galleryStageGestures.js");
    for (const sel of [
      ".gal-xray-joint-hit",
      ".gal-xray-whisper",
      "#gal-unrecognized-pill",
      "#gal-xray-pill"
    ]) {
      expect(gestures).toContain(sel);
    }
    expect(gestures).not.toContain("#gal-xray-card");

    const xrayCss = readRepo("styles/galleryXray.css");
    expect(xrayCss).toMatch(/\.gal-xray-skeleton\s+svg\s*\{[^}]*pointer-events:\s*none/s);
    expect(xrayCss).toMatch(/\.gal-xray-joint-hit\s*\{[^}]*pointer-events:\s*auto/s);
    expect(xrayCss).toMatch(
      /\.gal-stage\.is-split-compare\s+\.gal-xray-pill\s*\{[^}]*display:\s*none/s
    );

    const compareCss = readRepo("styles/galleryCompare.css");
    expect(compareCss).toMatch(/\.gal-split-tag\s*\{[^}]*border-radius:\s*7px/s);
    expect(compareCss).toContain(".gal-ref-pip-expand");
    expect(compareCss.toLowerCase()).not.toMatch(/#34d399|52,\s*211,\s*153/);

    const waveCss = readRepo("styles/galleryWaveB.css");
    expect(waveCss).not.toContain(".gal-xray-card");
    expect(waveCss.toLowerCase()).not.toMatch(/#34d399|52,\s*211,\s*153/);
    expect(waveCss).not.toMatch(/\.gal-mentor-tip\s*\{[^}]*backdrop-filter/s);

    for (const rel of [
      "styles/gallery.css",
      "styles/galleryXray.css",
      "styles/galleryCompare.css",
      "styles/galleryWaveB.css",
      "styles/sheetViews.css"
    ]) {
      const css = readRepo(rel);
      const hoverMatches = [...css.matchAll(/:hover\b/g)];
      for (const m of hoverMatches) {
        const before = css.slice(Math.max(0, (m.index ?? 0) - 120), m.index ?? 0);
        expect(before, `${rel} :hover must sit inside @media (hover: hover)`).toMatch(
          /@media\s*\(hover:\s*hover\)/
        );
      }
    }

    for (const coreRel of ["src/core/shotBreakdownLogic.js", "src/core/galleryV2Logic.js"]) {
      const src = readRepo(coreRel);
      expect(src).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
      expect(src).not.toContain("·");
    }
  });
});
