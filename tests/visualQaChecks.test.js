import { describe, expect, it } from "vitest";
import {
  VALID_SCREENS,
  analyzeDuplicateActions,
  analyzeHorizontalOverflow,
  analyzeSacredEmeraldLeak,
  analyzeTextTruncation,
  hasSacredEmeraldColor,
  parseVisualQaArgs,
  summarizeImageRemounts
} from "../scripts/visual-qa-checks.mjs";

describe("visual-qa-checks: CLI argument parsing", () => {
  it("uses sensible defaults (poses, burst=true, strict=false)", () => {
    const opts = parseVisualQaArgs([]);
    expect(opts).toEqual({
      screen: "poses",
      screens: ["poses"],
      burst: true,
      strict: false
    });
  });

  it("parses --screen=<name>, --screen <name>, --screen=all, --no-burst and --strict", () => {
    expect(parseVisualQaArgs(["--screen=ideas", "--no-burst"])).toEqual({
      screen: "ideas",
      screens: ["ideas"],
      burst: false,
      strict: false
    });
    expect(parseVisualQaArgs(["--screen", "calibration", "--strict"])).toEqual({
      screen: "calibration",
      screens: ["calibration"],
      burst: true,
      strict: true
    });
    expect(parseVisualQaArgs(["--screen=all", "--no-burst", "--strict"])).toEqual({
      screen: "all",
      screens: [...VALID_SCREENS],
      burst: false,
      strict: true
    });
  });

  it("rejects unknown screens and unknown CLI flags", () => {
    expect(() => parseVisualQaArgs(["--screen=unknown"])).toThrow(/Unknown --screen/);
    expect(() => parseVisualQaArgs(["--invalid-flag"])).toThrow(/Unknown CLI flag/);
  });
});

describe("visual-qa-checks: text truncation and .btn-pearl wrap", () => {
  it("flags scrollWidth > clientWidth + 1 and respects +1px @2x subpixel tolerance", () => {
    const res = analyzeTextTruncation([
      {
        selector: "span.pose-sub",
        text: "Полный рост · Своя",
        scrollWidth: 142.4,
        clientWidth: 120
      },
      { selector: "span.pose-title", text: "У стены", scrollWidth: 100.8, clientWidth: 100 },
      {
        selector: "button.btn-pearl",
        text: "Снимать эту позу",
        scrollWidth: 340,
        clientWidth: 340,
        isBtnPearl: true,
        lineCount: 1
      },
      {
        selector: "button.btn-pearl",
        text: "Очень длинная кнопка CTA",
        scrollWidth: 180,
        clientWidth: 180,
        isBtnPearl: true,
        lineCount: 2
      }
    ]);

    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({
      kind: "horizontal-truncation",
      selector: "span.pose-sub",
      text: "Полный рост · Своя",
      scrollWidth: 142.4,
      clientWidth: 120
    });
    expect(res[1]).toMatchObject({
      kind: "btn-pearl-wrap",
      selector: "button.btn-pearl",
      lineCount: 2
    });
  });
});

describe("visual-qa-checks: duplicate visible actions", () => {
  it("flags duplicate actions in the same container while excluding repeating card controls", () => {
    const res = analyzeDuplicateActions([
      { selector: "button#poses-btn-series", label: "Отмена", containerKey: "screen:poses" },
      { selector: "button.series-cancel-btn", label: "  отмена ", containerKey: "screen:poses" },
      {
        selector: "button.fav-dot",
        label: "♡",
        containerKey: "screen:poses",
        insideRepeatingItem: true
      },
      {
        selector: "button.fav-dot",
        label: "♡",
        containerKey: "screen:poses",
        insideRepeatingItem: true
      },
      {
        selector: "button.pose-more-btn",
        label: "⋮",
        containerKey: "screen:poses",
        insideRepeatingItem: true
      },
      {
        selector: "button.pose-more-btn",
        label: "⋮",
        containerKey: "screen:poses",
        insideRepeatingItem: true
      },
      { selector: "button.sheet-close", label: "Отмена", containerKey: "sheet" }
    ]);

    expect(res).toEqual([
      {
        containerKey: "screen:poses",
        label: "Отмена",
        count: 2,
        selectors: ["button#poses-btn-series", "button.series-cancel-btn"]
      }
    ]);
  });
});

describe("visual-qa-checks: sacred emerald #34D399 leak detection", () => {
  it("matches hex, rgb, rgba and CSS Color 4 syntax while ignoring zero-alpha transparent values", () => {
    expect(hasSacredEmeraldColor("#34D399")).toBe(true);
    expect(hasSacredEmeraldColor("linear-gradient(90deg, #34d399, transparent)")).toBe(true);
    expect(hasSacredEmeraldColor("rgb(52, 211, 153)")).toBe(true);
    expect(hasSacredEmeraldColor("0 0 12px rgba(52, 211, 153, 0.45)")).toBe(true);
    expect(hasSacredEmeraldColor("rgb(52 211 153 / 60%)")).toBe(true);
    expect(hasSacredEmeraldColor("rgba(52, 211, 153, 0)")).toBe(false);
    expect(hasSacredEmeraldColor("rgb(52 211 153 / 0%)")).toBe(false);
    expect(hasSacredEmeraldColor("rgb(199, 210, 254)")).toBe(false);
  });

  it("checks forbidden zones (poses/ideas/calibration/settings/tabBar/sheet) and allows gallery/camera", () => {
    const leaks = analyzeSacredEmeraldLeak(
      [
        {
          selector: "button.pose-opt-row",
          zone: "sheet",
          styles: { borderTopColor: "rgb(52, 211, 153)", color: "rgb(248, 250, 252)" }
        },
        {
          selector: "svg.sparkle-ic path",
          zone: "tabBar",
          styles: { stroke: "#34d399", fill: "none" }
        },
        {
          selector: "div.gal-xray-pill",
          zone: "gallery",
          styles: { color: "rgb(52, 211, 153)", boxShadow: "0 0 8px rgba(52, 211, 153, 0.4)" }
        },
        {
          selector: "div.cam-horizon",
          zone: "camera",
          styles: { backgroundColor: "rgb(52, 211, 153)" }
        },
        {
          selector: "div.calib-dot",
          zone: "calibration",
          styles: { outlineColor: "rgba(52, 211, 153, 0.9)" }
        }
      ],
      "gallery"
    );

    expect(leaks).toEqual([
      {
        selector: "button.pose-opt-row",
        zone: "sheet",
        property: "borderTopColor",
        value: "rgb(52, 211, 153)"
      },
      {
        selector: "svg.sparkle-ic path",
        zone: "tabBar",
        property: "stroke",
        value: "#34d399"
      },
      {
        selector: "div.calib-dot",
        zone: "calibration",
        property: "outlineColor",
        value: "rgba(52, 211, 153, 0.9)"
      }
    ]);
  });
});

describe("visual-qa-checks: image remounts and horizontal overflow", () => {
  it("distinguishes same-src remount flicker and broken images from benign shelf unmount", () => {
    const benign = summarizeImageRemounts(
      [
        {
          kind: "removed",
          src: "http://127.0.0.1/assets/images/pose-a.webp",
          selector: "img",
          ts: 10
        }
      ],
      []
    );
    expect(benign.removedCount).toBe(1);
    expect(benign.sameSrcRemounts).toEqual([]);
    expect(benign.hasIssues).toBe(false);

    const flicker = summarizeImageRemounts(
      [
        {
          kind: "removed",
          src: "http://127.0.0.1/assets/images/pose-a.webp",
          selector: "img.pose-img",
          ts: 10
        },
        {
          kind: "added",
          src: "http://127.0.0.1/assets/images/pose-a.webp",
          selector: "img.pose-img",
          ts: 12,
          complete: false,
          naturalWidth: 0
        },
        {
          kind: "attr",
          src: "http://127.0.0.1/assets/images/pose-b.webp",
          selector: "img.pack-img",
          ts: 15,
          complete: true,
          naturalWidth: 640
        }
      ],
      [
        {
          selector: "img.pose-img",
          src: "http://127.0.0.1/assets/images/pose-a.webp",
          complete: false,
          naturalWidth: 0
        }
      ]
    );

    expect(flicker.hasIssues).toBe(true);
    expect(flicker.sameSrcRemounts).toEqual([
      { src: "http://127.0.0.1/assets/images/pose-a.webp", removed: 1, added: 1 }
    ]);
    expect(flicker.resetToEmptyCount).toBe(1);
    expect(flicker.srcChangeCount).toBe(1);
    expect(flicker.brokenImages).toHaveLength(1);
  });

  it("flags horizontal overflow while excluding intentional horizontal scrollers and +1px rounding", () => {
    const res = analyzeHorizontalOverflow(393.4, 390, [
      { selector: "button.filter-chip", left: 320, right: 440, insideHorizontalScroller: true },
      { selector: "div.pose-card", left: 196, right: 390.8, insideHorizontalScroller: false },
      { selector: "div.bad-banner", left: 0, right: 412.2, insideHorizontalScroller: false }
    ]);

    expect(res.documentOverflow).toBe(true);
    expect(res.docScrollWidth).toBe(393.4);
    expect(res.overflowingElements).toEqual([
      { selector: "div.bad-banner", left: 0, right: 412.2 }
    ]);
  });
});
