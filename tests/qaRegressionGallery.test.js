/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildShotDownloadFilename,
  formatGalleryMetaDetails,
  formatShotMetadata,
  resolveShotAspectLabel,
  resolveShotCameraLabel,
  sanitizeFilenameSegment
} from "../src/core/galleryLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { getState } from "../src/state/store.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

/**
 * @param {string} id
 * @param {Partial<import("../src/core/types.js").CapturedShot>} [patch]
 * @returns {import("../src/core/types.js").CapturedShot}
 */
function makeShot(id, patch = {}) {
  return {
    id,
    referenceId: "pose-stand",
    referenceName: "Стоя прямо",
    imageUrl: `blob:https://pozy.local/${id}`,
    score: 73,
    userLandmarks: createDefaultSkeleton(),
    refLandmarks: createDefaultSkeleton(),
    createdAt: new Date(2026, 11, 6, 19, 42, 0).getTime(),
    ...patch
  };
}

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
    photoUrl: "./assets/images/pose-stand-straight.jpg",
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
  /** @type {any} */ (window).addEventListener = vi.fn();
  const baseCreateEl = document.createElement.bind(document);
  /** @type {any} */ (document).body = baseCreateEl("body");
  return document.createElement("section");
}

describe("BUG-51 Regression: Gallery toast offset, pozy- filename & metadata", () => {
  it("uses pozy- prefix in download filename without truncating long pose names at 32 chars", () => {
    const longPoseName = "Прогулка вдвоём на закате у воды";
    const slug = sanitizeFilenameSegment(longPoseName);
    expect(slug).toBe("progulka-vdvoem-na-zakate-u-vody");

    const veryLong = "Динамичный разворот корпуса с рукой вверх";
    const veryLongSlug = sanitizeFilenameSegment(veryLong);
    expect(veryLongSlug).toBe("dinamichnyy-razvorot-korpusa-s-rukoy-vverkh");

    const shot = makeShot("s1", { score: 92, createdAt: 1712345678901 });
    const filename = buildShotDownloadFilename(shot, veryLong);
    expect(filename).toBe(
      "pozy-dinamichnyy-razvorot-korpusa-s-rukoy-vverkh-92pct-1712345678901.jpg"
    );
    expect(filename.startsWith("pozy-")).toBe(true);
    expect(filename).not.toContain("posematch-");
  });

  it("formats metadata line with aspect ratio and strict Передняя/Задняя camera label", () => {
    const baseSettings = getState().settings;
    const frontShot = makeShot("f1", { cameraMirrored: true });
    const rearShot = makeShot("r1", { cameraMirrored: false });

    expect(resolveShotAspectLabel(frontShot, { ...baseSettings, aspectRatio: "4:3" })).toBe("4:3");
    expect(resolveShotAspectLabel(frontShot, { ...baseSettings, aspectRatio: "full" })).toBe(
      "Полный"
    );
    expect(resolveShotCameraLabel(frontShot, { ...baseSettings, defaultCamera: "front" })).toBe(
      "Передняя"
    );
    expect(resolveShotCameraLabel(rearShot, { ...baseSettings, defaultCamera: "rear" })).toBe(
      "Задняя"
    );
    // Honest front camera (mirrorFrontCamera === false, defaultCamera === "front") stays Передняя
    expect(
      resolveShotCameraLabel(rearShot, {
        ...baseSettings,
        defaultCamera: "front",
        mirrorFrontCamera: false
      })
    ).toBe("Передняя");

    const details = formatGalleryMetaDetails("Сегодня, 19:42", rearShot, {
      ...baseSettings,
      aspectRatio: "4:3",
      defaultCamera: "rear"
    });
    expect(details).toBe("Сегодня, 19:42 — 4:3, Задняя");
    expect(details).not.toMatch(/фронт|тыл/i);

    const meta = formatShotMetadata(frontShot, [frontShot], "Стоя прямо", {
      ...baseSettings,
      aspectRatio: "16:9",
      defaultCamera: "front"
    });
    expect(meta.detailsLabel).toBe("19:42:00 — 16:9, Передняя");
  });

  it("renders aspect ratio and camera label in Gallery UI metadata row", () => {
    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const shot = makeShot("s-ui", { cameraMirrored: false });
    const st = getState();

    screen.render({
      ...st,
      presets: [pose],
      shots: [shot],
      selectedShotId: shot.id,
      settings: { ...st.settings, aspectRatio: "4:3", defaultCamera: "rear" }
    });

    const metaDetails = root.querySelector("#gal-meta-details")?.textContent || "";
    expect(metaDetails).toContain(" — 4:3, Задняя");
    expect(metaDetails).not.toContain("·");
    expect(metaDetails).not.toMatch(/фронт|тыл/i);
    screen.cleanup();
  });

  it("raises Gallery .app-toast bottom strictly above the stage chips row (>= 316px)", () => {
    const css = readRel("styles/gallery.css");
    const match = css.match(
      /\.app-shell\.is-gallery-screen\.has-gallery-shots\s+\.app-toast\s*\{[^}]*bottom:\s*calc\((\d+)px\s*\+\s*var\(--safe-bottom\)\)/s
    );
    expect(match).not.toBeNull();
    const px = Number(match?.[1] || 0);
    expect(px).toBeGreaterThanOrEqual(316);
  });
});

describe("BUG-57 Regression: 50/50 split comparison mode tags & unrecognized badge", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("hides center unrecognized badge in 50/50 split and places tags inside each half", () => {
    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const detected = makeShot("s-det", { score: 88 });
    const unrecognized = makeShot("s-zero", { score: 0 });
    const st = getState();

    screen.render({
      ...st,
      presets: [pose],
      shots: [detected, unrecognized],
      selectedShotId: unrecognized.id
    });

    const unrecPill = /** @type {HTMLElement} */ (root.querySelector("#gal-unrecognized-pill"));
    const btnCompare = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare"));
    expect(unrecPill.hidden).toBe(false);

    // off -> pip -> split
    btnCompare.click();
    expect(unrecPill.hidden).toBe(false);
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-ref-pip")).click();

    expect(unrecPill.hidden).toBe(true);
    const refPane = root.querySelector(".gal-split-pane--ref");
    const shotPane = root.querySelector(".gal-split-pane--shot");
    const refTag = refPane?.querySelector(".gal-split-tag");
    const shotTag = shotPane?.querySelector(".gal-split-tag");
    expect(refTag?.textContent).toBe("Эталон");
    expect(refTag?.classList.contains("gal-split-tag--ref")).toBe(true);
    expect(shotTag?.textContent).toBe("Нет позы");
    expect(shotTag?.classList.contains("gal-split-tag--shot")).toBe(true);
    expect(shotTag?.classList.contains("gal-split-tag--unrecognized")).toBe(true);

    // Exit split mode, switch to recognized shot and re-enter split mode
    btnCompare.click();
    screen.render({
      ...st,
      presets: [pose],
      shots: [detected, unrecognized],
      selectedShotId: detected.id
    });
    btnCompare.click();
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-ref-pip")).click();
    const detShotTag = root.querySelector(".gal-split-pane--shot")?.querySelector(".gal-split-tag");
    expect(detShotTag?.textContent).toBe("Твой кадр");
    expect(detShotTag?.classList.contains("gal-split-tag--unrecognized")).toBe(false);
    screen.cleanup();
  });

  it("keeps split tags strictly inside left and right halves with edge/divider clearance in CSS", () => {
    const css = `${readRel("styles/galleryXray.css")}\n${readRel("styles/galleryCompare.css")}`;
    expect(css).toMatch(
      /\.gal-stage\.is-split-compare\s+\.gal-unrecognized-pill\s*\{[^}]*display:\s*none/s
    );
    expect(css).toMatch(/\.gal-split-pane\s*\{[^}]*min-width:\s*0/s);
    expect(css).toMatch(/\.gal-split-tag\s*\{[^}]*max-width:\s*calc\(100%\s*-\s*24px\)/s);
    expect(css).toMatch(/\.gal-split-pane--shot\s+\.gal-split-tag[^{]*\{[^}]*right:\s*12px/s);
  });
});

describe("BUG-43 & BUG-52 Regression: strip breathing room, X-Ray pill, active button & scanner", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("adds 6-8px bottom breathing room below .gal-strip", () => {
    const css = readRel("styles/gallery.css");
    const match = css.match(/\.gal-strip\s*\{[^}]*margin-bottom:\s*(\d+)px;/s);
    expect(match).not.toBeNull();
    const mb = Number(match?.[1] || 0);
    expect(mb).toBeGreaterThanOrEqual(6);
    expect(mb).toBeLessThanOrEqual(8);
  });

  it("renders X-Ray pill without middot (73% Точность, 97% Отлично) and keeps scanner visible when active", () => {
    const root = setupGalleryDom();
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const shot = makeShot("s-xray", { score: 73 });
    const perfectShot = makeShot("s-perfect", { score: 97 });
    const st = getState();

    screen.render({
      ...st,
      presets: [pose],
      shots: [shot, perfectShot],
      selectedShotId: shot.id
    });

    const btnSkeleton = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton"));
    btnSkeleton.click();

    const pct = root.querySelector(".gal-xray-pct")?.textContent;
    const lbl = root.querySelector(".gal-xray-lbl")?.textContent;
    expect(root.querySelector(".gal-xray-sep")).toBeNull();
    expect(`${pct} ${lbl}`).toBe("73% Точность");
    expect(root.querySelector("#gal-xray-pill")?.textContent).not.toContain("·");
    expect(root.querySelector(".gal-xray-scanner")).not.toBeNull();

    screen.render({
      ...st,
      presets: [pose],
      shots: [shot, perfectShot],
      selectedShotId: perfectShot.id
    });
    expect(
      `${root.querySelector(".gal-xray-pct")?.textContent} ${root.querySelector(".gal-xray-lbl")?.textContent}`
    ).toBe("97% Отлично");
    screen.cleanup();
  });

  it("strengthens active chip contrast with --coat-* tokens (zero #34D399) and configures scanner CSS", () => {
    const galCss = readRel("styles/gallery.css");
    const chipActiveMatch = galCss.match(/\.gal-stage-chip\.is-active\s*\{[\s\S]*?\}/);
    expect(chipActiveMatch).not.toBeNull();
    expect(chipActiveMatch?.[0]).toContain("--coat-");
    expect(chipActiveMatch?.[0]).toContain("--pearl-ink");
    expect(chipActiveMatch?.[0].toLowerCase()).not.toContain("#34d399");

    const stageCss = readRel("styles/galleryStage.css");
    expect(stageCss).toMatch(
      /\.gal-stage-media\s*\{[^}]*position:\s*relative;[^}]*height:\s*100%/s
    );

    const xrayCss = readRel("styles/galleryXray.css");
    expect(xrayCss).not.toContain(".gal-xray-sep");
    expect(xrayCss).toMatch(/\.gal-xray-scanner\s*\{[^}]*will-change:\s*transform,\s*opacity;/s);
    expect(xrayCss).toMatch(/@keyframes\s+galXrayScanSweep/s);
    expect(xrayCss).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*\.gal-xray-scanner\s*\{[^}]*display:\s*none;/s
    );
  });
});
