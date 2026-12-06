/* global document */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/**
 * Извлекает тело первого CSS-правила по точному селектору.
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
function extractRuleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m"));
  return match ? match[1] : "";
}

/**
 * Извлекает числовое значение px из `calc(<N>px + var(--safe-bottom))`.
 * @param {string} block
 * @param {string} prop
 * @returns {number}
 */
function extractSafeBottomPx(block, prop) {
  const re = new RegExp(`${prop}:[^;]*calc\\((\\d+)px\\s*\\+\\s*var\\(--safe-bottom\\)\\)`);
  const match = block.match(re);
  return match ? Number(match[1]) : 0;
}

/**
 * Извлекает числовой `z-index` из CSS-блока.
 * @param {string} block
 * @returns {number}
 */
function extractZIndex(block) {
  const match = block.match(/z-index:\s*(\d+)/);
  return match ? Number(match[1]) : 0;
}

describe("P04 QA Regressions: TabBar Padding, Toast Position & BottomSheet", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installPosesMinimalDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("BUG-11: reserves sufficient safe-area bottom padding on Ideas, Poses (incl. series mode) and Settings", () => {
    const layoutCss = readRepoFile("styles/layout.css");
    const ideasCss = readRepoFile("styles/ideas.css");
    const posesCss = readRepoFile("styles/poses.css");
    const settingsCss = readRepoFile("styles/settings.css");

    const screenRule = extractRuleBody(layoutCss, ".screen");
    expect(extractSafeBottomPx(screenRule, "padding")).toBeGreaterThanOrEqual(132);
    expect(extractSafeBottomPx(screenRule, "scroll-padding-bottom")).toBeGreaterThanOrEqual(132);

    const ideasBodyRule = extractRuleBody(ideasCss, ".ideas-scroll-body");
    expect(extractSafeBottomPx(ideasBodyRule, "padding")).toBeGreaterThanOrEqual(138);
    expect(extractSafeBottomPx(ideasBodyRule, "scroll-padding-bottom")).toBeGreaterThanOrEqual(138);

    const hubRule = extractRuleBody(posesCss, "#screen-hub");
    expect(extractSafeBottomPx(hubRule, "padding-bottom")).toBeGreaterThanOrEqual(138);
    expect(extractSafeBottomPx(hubRule, "scroll-padding-bottom")).toBeGreaterThanOrEqual(138);

    const seriesRule = extractRuleBody(posesCss, ".poses-scroll-body.is-series-mode");
    expect(extractSafeBottomPx(seriesRule, "padding-bottom")).toBeGreaterThanOrEqual(168);

    const settingsRule = extractRuleBody(settingsCss, "#screen-settings");
    expect(extractSafeBottomPx(settingsRule, "padding-bottom")).toBeGreaterThanOrEqual(138);
    expect(extractSafeBottomPx(settingsRule, "scroll-padding-bottom")).toBeGreaterThanOrEqual(138);
  });

  it("BUG-37: positions .app-toast cleanly above floating tab-bar and Pozy button with safe-area", () => {
    const controlsCss = readRepoFile("styles/controls.css");
    const tabBarCss = readRepoFile("styles/tabBar.css");

    const toastRule = extractRuleBody(controlsCss, ".app-toast");
    const tabWrapRule = extractRuleBody(tabBarCss, ".tab-wrap");

    expect(extractSafeBottomPx(toastRule, "bottom")).toBeGreaterThanOrEqual(110);
    expect(extractZIndex(toastRule)).toBeGreaterThan(extractZIndex(tabWrapRule));
    expect(toastRule).toContain("bottom 0.32s var(--spring)");

    const toastEl = document.createElement("div");
    let blocked = false;
    const toast = createToastController(/** @type {any} */ (toastEl), {
      isBlocked: () => blocked
    });
    expect(toastEl.className).toContain("app-toast");
    expect(toast.show("Коллекция скопирована")).toBe(true);
    expect(toast.isVisible()).toBe(true);

    blocked = true;
    expect(toast.show("Отчёт скопирован")).toBe(false);
    toast.destroy();
  });

  it("BUG-17: animates BottomSheet via opaque translateY with synchronized backdrop and z-index above tab-bar", () => {
    const sheetCss = readRepoFile("styles/sheet.css");
    const tabBarCss = readRepoFile("styles/tabBar.css");
    const controlsCss = readRepoFile("styles/controls.css");

    const sheetBgRule = extractRuleBody(sheetCss, ".sheet-bg");
    const sheetBackdropRule = extractRuleBody(sheetCss, ".sheet-bg::before");
    const sheetBackdropOpenRule = extractRuleBody(sheetCss, ".sheet-bg.is-open::before");
    const sheetRule = extractRuleBody(sheetCss, ".sheet");
    const sheetOpenRule = extractRuleBody(sheetCss, ".sheet-bg.is-open .sheet");
    const tabWrapRule = extractRuleBody(tabBarCss, ".tab-wrap");
    const toastRule = extractRuleBody(controlsCss, ".app-toast");

    expect(extractZIndex(sheetBgRule)).toBeGreaterThan(extractZIndex(tabWrapRule));
    expect(extractZIndex(sheetBgRule)).toBeGreaterThan(extractZIndex(toastRule));

    expect(sheetBgRule).not.toMatch(/opacity:\s*0/);
    expect(sheetBgRule).toContain("visibility: hidden");
    expect(sheetBgRule).toContain("0.32s");

    expect(sheetBackdropRule).toContain("opacity: 0");
    expect(sheetBackdropRule).toContain("pointer-events: none");
    expect(sheetBackdropRule).toContain("opacity 0.32s ease");
    expect(sheetBackdropOpenRule).toContain("opacity: 1");

    expect(sheetRule).toContain("transform: translateY(100%)");
    expect(sheetRule).toContain("transition: transform 0.32s var(--spring)");
    expect(sheetRule).toMatch(/background:\s*#[0-9a-fA-F]{6}/);
    expect(sheetRule).toContain("backdrop-filter: none");
    expect(sheetOpenRule).toContain("transform: translateY(0)");
  });

  it("BUG-41: renders visible .sheet-handle at the top of every BottomSheet and resets scrollTop on open", () => {
    const sheetCss = readRepoFile("styles/sheet.css");
    const handleRule = extractRuleBody(sheetCss, ".sheet-handle");
    expect(handleRule).toContain("display: block");
    expect(handleRule).toContain("width: 38px");
    expect(handleRule).toContain("height: 4px");
    expect(handleRule).toContain("border-radius: 999px");

    const container = document.createElement("div");
    const sheet = createBottomSheetController({
      container: /** @type {any} */ (container),
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: vi.fn(() => true)
    });

    const panel = /** @type {any} */ (container.children[0]);
    expect(panel.children[0]?.className).toBe("sheet-handle");

    sheet.registerView("customPack", (targetPanel) => {
      const box = document.createElement("div");
      box.textContent = "Custom content";
      targetPanel.appendChild(box);
    });

    for (const kind of ["privacy", "uiLang", "importPoses", "customPack"]) {
      panel.scrollTop = 180;
      expect(sheet.open(kind)).toBe(true);
      expect(panel.scrollTop).toBe(0);
      expect(panel.children[0]?.className).toBe("sheet-handle");
      expect(panel.children[0]?.getAttribute("aria-hidden")).toBe("true");
      sheet.close(false);
    }

    sheet.destroy();
  });
});
