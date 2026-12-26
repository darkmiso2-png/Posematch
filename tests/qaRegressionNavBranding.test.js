/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {any} node @returns {string} */
function collectText(node) {
  if (!node) return "";
  let out = typeof node.textContent === "string" ? node.textContent : "";
  for (const child of node.children || []) {
    out += ` ${collectText(child)}`;
  }
  return out.trim();
}

describe("P03 QA Regressions: TabBar, Branding, Debug Topbar & Landscape", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("BUG-25: keeps 'Камера'/'Снять' label always visible, uses absolute positioning, gear icon and sliding pill", () => {
    const container = document.createElement("div");
    const scrim = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (container),
      scrimEl: /** @type {any} */ (scrim),
      onNavigate: vi.fn()
    });

    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = state.presets[0];
    state.seriesMode = false;
    tabBar.render(state);

    const nav = container.children[0];
    const camLabel = nav.querySelector(".tab-cam-label");
    const camBtn = nav.querySelector(".tab-cam-btn");
    expect(camLabel).not.toBeNull();
    expect(camLabel?.textContent).toBe("Снять");
    expect(camLabel?.classList.contains("is-visible")).toBe(true);
    expect(camLabel?.classList.contains("is-armed")).toBe(true);
    expect(camBtn?.classList.contains("is-armed")).toBe(true);

    state.activeReference = null;
    tabBar.render(state);
    expect(camLabel?.textContent).toBe("Камера");
    expect(camLabel?.classList.contains("is-visible")).toBe(true);
    expect(camLabel?.classList.contains("is-armed")).toBe(false);
    expect(camBtn?.classList.contains("is-armed")).toBe(false);

    state.activeReference = state.presets[0];
    state.seriesMode = true;
    tabBar.render(state);
    expect(camLabel?.textContent).toBe("Камера");
    expect(camLabel?.classList.contains("is-visible")).toBe(true);
    expect(camLabel?.classList.contains("is-armed")).toBe(false);
    expect(camBtn?.classList.contains("is-armed")).toBe(false);

    state.seriesMode = false;
    tabBar.render(state);
    expect(camLabel?.textContent).toBe("Снять");
    expect(camLabel?.classList.contains("is-visible")).toBe(true);
    expect(camLabel?.classList.contains("is-armed")).toBe(true);

    const settingsBtn = /** @type {any} */ (
      Array.from(nav.children).find((/** @type {any} */ c) => c.dataset?.tab === "settings")
    );
    expect(settingsBtn).toBeDefined();
    const settingsSvg = settingsBtn.children[0];
    const settingsD = Array.from(settingsSvg.children)
      .filter((/** @type {any} */ el) => el.tagName === "PATH")
      .map((/** @type {any} */ p) => p.getAttribute("d") || "")
      .join(" ");
    expect(settingsD).toContain("M19.4 15");
    expect(settingsD).not.toContain("M12 3.5V5.5");

    const pill = nav.querySelector(".tab-sliding-pill");
    expect(pill).not.toBeNull();
    for (const [idx, tabScreen] of /** @type {const} */ ([
      [1, "hub"],
      [2, "ideas"],
      [4, "gallery"],
      [5, "settings"]
    ])) {
      /** @type {any} */ (nav.children[idx]).offsetLeft = idx * 68;
      /** @type {any} */ (nav.children[idx]).offsetWidth = 64;
      state.currentScreen = tabScreen;
      tabBar.render(state);
      expect(camLabel?.classList.contains("is-visible")).toBe(true);
      expect(camLabel?.classList.contains("is-armed")).toBe(tabScreen === "hub");
      expect(camLabel?.textContent).toBe(tabScreen === "hub" ? "Снять" : "Камера");
      expect(camBtn?.classList.contains("is-armed")).toBe(tabScreen === "hub");
      expect(pill?.classList.contains("is-visible")).toBe(true);
      expect(/** @type {any} */ (pill).style.width).toBe("60px");
      expect(/** @type {any} */ (pill).style.transform).toBe(
        `translate3d(${idx * 68 + 2}px, 0, 0)`
      );
    }

    const tabCss = readRepoFile("styles/tabBar.css");
    const armedCss = readRepoFile("styles/tabBarArmed.css");
    expect(tabCss).toMatch(/\.tab-sliding-pill\.is-visible\s*\{[^}]*opacity:\s*1/s);
    expect(armedCss).toMatch(/\.tab-cam-label\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*5px;/s);
    expect(armedCss).toMatch(/\.tab-cam-btn\.is-armed\s*\{[^}]*translateY\(-7px\)/s);

    tabBar.destroy();
  });

  it("BUG-07: hides debug topbar globally, starts screens below safe-area, removes PoseMatch UI and renames closeup filter to Портрет", () => {
    const layoutCss = readRepoFile("styles/layout.css");
    expect(layoutCss).toMatch(/\.topbar\s*\{[^}]*display:\s*none/s);
    expect(layoutCss).toMatch(/\.screen\s*\{[^}]*padding:\s*calc\(14px \+ var\(--safe-top\)\)/s);

    const html = readRepoFile("index.html");
    expect(html).not.toContain("PoseMatch");
    expect(html).toMatch(/<header\s+class="topbar"\s+hidden\s*>/);

    const root = document.createElement("section");
    const posesScreen = createPosesScreen(/** @type {any} */ (root), {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn()
    });
    const state = createInitialState();
    state.currentScreen = "hub";
    posesScreen.render(state);

    const filterBtns = Array.from(root.querySelectorAll(".pill-chip"));
    const filterTexts = filterBtns.map((btn) => collectText(btn));
    expect(filterTexts.some((t) => t.startsWith("Портрет"))).toBe(true);
    expect(filterTexts.some((t) => t.includes("Крупный план"))).toBe(false);
    posesScreen.cleanup();
  });

  it("BUG-65: updates PWA manifest, index.html metadata and Pozy mascot SVG icon", () => {
    const manifest = JSON.parse(readRepoFile("manifest.webmanifest"));
    expect(manifest.name).toBe("Pozy");
    expect(manifest.short_name).toBe("Pozy");
    expect(manifest.orientation).toBe("portrait");
    expect(
      manifest.icons.some((/** @type {{ src: string }} */ i) => i.src === "./icons/icon.svg")
    ).toBe(true);

    const html = readRepoFile("index.html");
    expect(html).toMatch(/<title>Pozy<\/title>/);
    expect(html).toMatch(/<meta\s+property="og:title"\s+content="Pozy"\s*\/>/);
    expect(html).toMatch(/<meta\s+name="apple-mobile-web-app-title"\s+content="Pozy"\s*\/>/);
    expect(html).toMatch(/rel="apple-touch-icon"[^>]*href="\.\/icons\/apple-touch-icon\.png"/);
    expect(html).toMatch(/rel="icon"[^>]*href="\.\/icons\/icon\.svg"/);

    const iconSvg = readRepoFile("icons/icon.svg");
    expect(iconSvg.toLowerCase()).toContain("#fbcfe8");
    expect(iconSvg.toLowerCase()).not.toContain("#00e676");
    expect(iconSvg.toLowerCase()).not.toContain("#34d399");
  });

  it("BUG-13: enforces portrait orientation in manifest and compact landscape media queries in CSS", () => {
    const manifest = JSON.parse(readRepoFile("manifest.webmanifest"));
    expect(manifest.orientation).toBe("portrait");

    const layoutCss = readRepoFile("styles/layout.css");
    const tabCss = readRepoFile("styles/tabBar.css");
    const landscapeRx = /@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*520px\)/;

    expect(layoutCss).toMatch(landscapeRx);
    expect(tabCss).toMatch(landscapeRx);
  });
});
