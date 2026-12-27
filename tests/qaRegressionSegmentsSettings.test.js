/* global document, window */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, updateSettings } from "../src/state/store.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import {
  createSegmentedControl,
  createThresholdRow
} from "../src/ui/screens/settingsViewHelpers.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();

/** @param {string} relPath */
function readRepoFile(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

/** @param {any} node @param {(n: any) => boolean} pred @returns {any[]} */
function findAll(node, pred) {
  const out = [];
  if (pred(node)) out.push(node);
  for (const child of node.children || []) out.push(...findAll(child, pred));
  return out;
}

/** @param {any} node @returns {string} */
function collectText(node) {
  return [node.textContent || "", ...(node.children || []).map((c) => collectText(c))].join(" ");
}

function makeActions() {
  return {
    onOpenPrivacySheet: vi.fn(),
    onOpenLangSheet: vi.fn(),
    onExportPoses: vi.fn(),
    onImportPoses: vi.fn(),
    onApplyCoating: vi.fn(),
    onToast: vi.fn(),
    onReload: vi.fn()
  };
}

describe("QA Batch P02: BUG-02 (Segments) & BUG-34 (Settings layout & range fill)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    Object.assign(window, { matchMedia: vi.fn(() => ({ matches: false })) });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    updateSettings({
      parktronic: true,
      autoThreshold: 80,
      voiceHints: false,
      hintLang: "auto",
      lang: "RU",
      aspectRatio: "4:3",
      timer: 0,
      defaultCamera: "front",
      grid: false,
      horizonLevel: true,
      mirrorFrontCamera: true,
      hdQuality: true,
      audioFxEnabled: true,
      soundProfile: "kalimba",
      shutterSoundId: "crystal",
      coating: "sakura"
    });
  });

  it("BUG-02 CSS: enforces instant #0E1014 active ink, safe :hover, GPU translate3d thumb & tap/select hygiene", () => {
    const tokensCss = readRepoFile("styles/tokens.css");
    const controlsCss = readRepoFile("styles/controls.css");
    const settingsCss = readRepoFile("styles/settings.css");

    expect(tokensCss).toMatch(/--pearl-ink:\s*#0e1014/i);
    expect(controlsCss).not.toMatch(/transition\s*:[^;]*\ball\b/i);
    expect(settingsCss).not.toMatch(/transition\s*:[^;]*\ball\b/i);
    expect(controlsCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    expect(settingsCss).not.toMatch(/#34d399|52,\s*211,\s*153/i);

    expect(controlsCss).toMatch(/\.seg-item:hover:not\(:disabled\):not\(\.is-active\)/);
    expect(controlsCss).toMatch(
      /\.seg-item\.is-active,\s*\.seg-item\.is-active:hover,\s*\.seg-item\.is-active:active,\s*\.seg-item\.is-active:focus-visible\s*\{[^}]*color:\s*#ffffff/is
    );
    expect(controlsCss).toMatch(
      /\.seg-track--pearl-thumb\s+\.seg-item\.is-active[\s\S]*?color:\s*var\(--pearl-ink\)/s
    );
    expect(controlsCss).not.toMatch(/\.seg-item\s*\{[^}]*transition:[^;]*\bcolor\b/s);

    expect(controlsCss).toMatch(
      /\.seg-track\.is-initializing\s+\.seg-sliding-thumb\s*\{[^}]*transition:\s*none/s
    );
    expect(controlsCss).toMatch(
      /\.seg-sliding-thumb\s*\{[^}]*transform:\s*translate3d\([^;]+\)[^}]*will-change:\s*transform/s
    );
    expect(controlsCss).not.toMatch(
      /\.seg-sliding-thumb\s*\{[^}]*transition:[^;]*\b(left|width|box-shadow)\b/s
    );

    expect(controlsCss).toMatch(/\.seg-track\s*\{[^}]*-webkit-tap-highlight-color:\s*transparent/s);
    expect(controlsCss).toMatch(/\.seg-track\s*\{[^}]*user-select:\s*none/s);
    expect(controlsCss).toMatch(/\.seg-item\s*\{[^}]*-webkit-tap-highlight-color:\s*transparent/s);
    expect(controlsCss).toMatch(/\.seg-item\s*\{[^}]*user-select:\s*none/s);
  });

  it("BUG-02 Behavior: syncs active text/index immediately on click & suppresses first-render thumb jump", () => {
    /** @type {Array<(t: number) => void>} */
    const rafQueue = [];
    window.requestAnimationFrame = (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    };

    const onSelect = vi.fn();
    const seg = createSegmentedControl({
      ariaLabel: "Тест",
      options: [
        ["auto", "Авто"],
        ["RU", "RU"],
        ["EN", "EN"]
      ],
      onSelect
    });

    expect(seg.el.classList.contains("is-initializing")).toBe(true);
    seg.update("EN");
    expect(seg.el.style.setProperty).toHaveBeenLastCalledWith("--seg-index", "2");
    expect(seg.el.classList.contains("is-initializing")).toBe(true);

    expect(rafQueue).toHaveLength(1);
    rafQueue[0](16);
    expect(seg.el.classList.contains("is-initializing")).toBe(false);

    const btns = findAll(seg.el, (n) => n.tagName === "BUTTON");
    let sawSyncActiveOnSelect = false;
    onSelect.mockImplementation(() => {
      sawSyncActiveOnSelect =
        btns[1].classList.contains("is-active") &&
        btns[1].getAttribute("aria-checked") === "true" &&
        !btns[2].classList.contains("is-active");
    });

    btns[1].click();
    expect(sawSyncActiveOnSelect).toBe(true);
    expect(seg.el.style.setProperty).toHaveBeenLastCalledWith("--seg-index", "1");

    seg.update("RU", true);
    btns[0].click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(btns[1].classList.contains("is-active")).toBe(true);
  });

  it("BUG-34 Layout: stacks 'Профиль звука' and 'Язык подсказок' vertically with full-width tracks", () => {
    const settingsCss = readRepoFile("styles/settings.css");
    expect(settingsCss).toMatch(/\.set-row--stack:not\(\.set-voice-subrow\):hover/);
    expect(settingsCss).not.toMatch(/\.seg-track--hint\s*\{[^}]*width:\s*138px/s);
    expect(settingsCss).not.toMatch(/\.seg-track--timbre\s*\{[^}]*width:\s*136px/s);
    expect(settingsCss).toMatch(/\.seg-track--hint,\s*\.seg-track--timbre\s*\{[^}]*width:\s*100%/s);

    const root = document.createElement("section");
    const screen = createSettingsScreen(/** @type {any} */ (root), makeActions());
    screen.render(getState());

    const subrows = findAll(root, (n) => n.classList?.contains("set-voice-subrow"));
    const hintSubrow = subrows.find((r) => collectText(r).includes("Язык подсказок"));
    const profileSubrow = subrows.find((r) => collectText(r).includes("Профиль звука"));

    expect(hintSubrow).toBeDefined();
    expect(hintSubrow.classList.contains("set-row--stack")).toBe(true);
    expect(hintSubrow.classList.contains("set-voice-subrow--stack")).toBe(true);

    expect(profileSubrow).toBeDefined();
    expect(profileSubrow.classList.contains("set-row--stack")).toBe(true);
    expect(profileSubrow.classList.contains("set-voice-subrow--stack")).toBe(true);
    screen.destroy();
  });

  it("BUG-34 Range Fill: initializes and updates .set-range-fill on input, change, and programmatic reset", () => {
    const controlsCss = readRepoFile("styles/rangeSlider.css");
    expect(controlsCss).toMatch(/\.set-range-fill\s*\{[^}]*background:[^;]*--coat-c1[^;]*--pearl/s);

    const onThresholdChange = vi.fn();
    const row = createThresholdRow(onThresholdChange);
    const rowFill = findAll(row.el, (n) => n.classList?.contains("set-range-fill"))[0];
    const rowInput = findAll(row.el, (n) => n.tagName === "INPUT")[0];
    expect(rowFill.style.width).toBe("40%");

    rowInput.value = "90";
    rowInput.dispatchEvent({ type: "input" });
    expect(rowFill.style.width).toBe("80%");
    expect(onThresholdChange).toHaveBeenCalledWith(90);

    rowInput.value = "95";
    rowInput.dispatchEvent({ type: "change" });
    expect(rowFill.style.width).toBe("100%");
    expect(onThresholdChange).toHaveBeenCalledTimes(2);
    rowInput.dispatchEvent({ type: "change" });
    expect(onThresholdChange).toHaveBeenCalledTimes(2);

    const root = document.createElement("section");
    const screen = createSettingsScreen(/** @type {any} */ (root), makeActions());
    screen.render(getState());

    const ranges = findAll(root, (n) => n.tagName === "INPUT" && n.type === "range");
    expect(ranges.length).toBeGreaterThanOrEqual(1);
    for (const range of ranges) {
      const wrap = range.parentElement;
      const fill = findAll(wrap, (n) => n.classList?.contains("set-range-fill"))[0];
      expect(fill).toBeDefined();
      expect(fill.style.width).toBe("40%");

      range.value = "90";
      range.dispatchEvent({ type: "input" });
      expect(fill.style.width).toBe("80%");
      expect(collectText(wrap.parentElement)).toContain("90%");
      const ticks = findAll(wrap, (n) => n.classList?.contains("is-passed"));
      expect(ticks).toHaveLength(5);

      range.value = "95";
      range.dispatchEvent({ type: "change" });
      expect(fill.style.width).toBe("100%");
    }

    updateSettings({ autoThreshold: 70 });
    screen.render(getState());
    for (const range of ranges) {
      const fill = findAll(range.parentElement, (n) => n.classList?.contains("set-range-fill"))[0];
      expect(fill.style.width).toBe("0%");
    }
    screen.destroy();
  });
});
