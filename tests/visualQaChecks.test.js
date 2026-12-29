import { describe, expect, it, vi } from "vitest";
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
import { collectDomSnapshot } from "../scripts/visual-qa-probe.mjs";
import { buildScreenStorageSeed, buildSeedLandmarks } from "../scripts/visual-qa-scenarios.mjs";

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
    expect(VALID_SCREENS).toContain("welcome");
    expect(parseVisualQaArgs(["--screen=welcome", "--strict"])).toEqual({
      screen: "welcome",
      screens: ["welcome"],
      burst: true,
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
        },
        {
          selector: "div.wb-dock",
          zone: "welcome",
          styles: { color: "#34D399" }
        },
        {
          selector: "div.wb-vf-corner",
          zone: "welcome-lock",
          styles: { borderColor: "rgb(52, 211, 153)" }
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
      },
      {
        selector: "div.wb-dock",
        zone: "welcome",
        property: "color",
        value: "#34D399"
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

describe("visual-qa probes & seed landmarks", () => {
  /** @param {string} tag @param {string} cls @param {string} text @param {(s: string) => any} [match] @param {Record<string, any[]>} [kids] @param {(a: string) => string} [getAttr] */
  const mkNode = (tag, cls, text, match = () => null, kids = {}, getAttr = () => "") => ({
    tagName: tag,
    className: cls,
    textContent: text,
    parentElement: /** @type {any} */ (null),
    classList: { contains: (/** @type {string} */ c) => cls.split(/\s+/).includes(c) },
    closest: match,
    getAttribute: getAttr,
    getBoundingClientRect: () => ({ left: 0, right: 100, width: 100, height: 24 }),
    querySelectorAll: (/** @type {string} */ s) => kids[s] || [],
    querySelector: (/** @type {string} */ s) => (kids[s] || [])[0] || null
  });

  /** @param {any} doc @param {(el: unknown) => Record<string, string>} getStyle @param {string} scr */
  const runProbe = async (doc, getStyle, scr) => {
    for (const [k, v] of /** @type {const} */ ([
      ["Element", Object],
      ["HTMLElement", Object],
      ["HTMLImageElement", class {}],
      ["NodeFilter", { SHOW_TEXT: 4 }],
      ["document", doc],
      ["window", { innerWidth: 390 }],
      ["getComputedStyle", getStyle]
    ])) {
      vi.stubGlobal(k, v);
    }
    try {
      return await collectDomSnapshot(/** @type {any} */ ({ evaluate: (f, a) => f(a) }), scr);
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("buildSeedLandmarks emits anatomical 33-point stand-straight skeleton", () => {
    const lms = buildSeedLandmarks();
    expect(lms).toHaveLength(33);
    expect(lms.filter((p) => (p.visibility ?? 0) >= 0.5)).toHaveLength(13);
    expect(lms.filter((p) => p.visibility === 0)).toHaveLength(20);
    expect(lms[0].y < lms[11].y && lms[11].y < lms[23].y).toBe(true);
    expect(lms[23].y < lms[25].y && lms[25].y < lms[27].y).toBe(true);
    // Канонический вид спереди (BlazePose): анатомически левое (11/23) справа от зрителя (x > x12/x24)
    expect(lms[11].x > lms[12].x && lms[23].x > lms[24].x).toBe(true);
  });

  it("collectDomSnapshot scopes to open sheet and marks .ideas-shelf buttons repeating", async () => {
    const btnSel = "button,[role='button'],a[href]";
    const inShelf = (/** @type {string} */ s) => (s.includes(".ideas-shelf") ? {} : null);
    const run = (/** @type {boolean} */ open) => {
      const sBtn = mkNode("BUTTON", "sheet-ok", "Готово", (s) =>
        s.includes(".sheet-bg") ? {} : null
      );
      const sheet = open ? mkNode("DIV", "sheet", "", () => ({}), { [btnSel]: [sBtn] }) : null;
      const shelfBtns = [
        mkNode("BUTTON", "a", "Все 6", inShelf),
        mkNode("BUTTON", "a", "Все 6", inShelf)
      ];
      const body = mkNode("BODY", "", "", () => null, {
        [btnSel]: open ? [mkNode("BUTTON", "outside", "Снаружи")] : shelfBtns
      });
      const st = { display: "block", visibility: "visible", overflowX: "visible" };
      const doc = {
        body,
        documentElement: { scrollWidth: 390 },
        querySelectorAll: () => [],
        querySelector: (/** @type {string} */ s) => (s.includes(".sheet") ? sheet : null)
      };
      return runProbe(doc, () => st, "ideas");
    };
    const shelfSnap = await run(false);
    expect(shelfSnap.actionNodes.every((n) => n.insideRepeatingItem)).toBe(true);
    expect(analyzeDuplicateActions(shelfSnap.actionNodes)).toEqual([]);
    const sheetSnap = await run(true);
    expect([sheetSnap.sheetOpen, sheetSnap.docScrollWidth]).toEqual([true, 390]);
    expect(sheetSnap.actionNodes.map((n) => n.label)).toEqual(["Готово"]);
  });

  it("buildScreenStorageSeed seeds welcome+hints on all 6 screens and stays empty on welcome", () => {
    expect(buildScreenStorageSeed("welcome")).toEqual({});
    const flags = {
      pozy_welcome_seen_v1: "1",
      pozy_hint_pose_pills_v1: "1",
      pozy_hint_surprise_swipe_v1: "1",
      pozy_hint_gallery_xray_v1: "1"
    };
    for (const scr of VALID_SCREENS.filter((s) => s !== "welcome")) {
      expect(buildScreenStorageSeed(scr)).toMatchObject(flags);
    }
    expect(buildScreenStorageSeed("poses").pozy_my_packs_v1).toBeTruthy();
    expect(buildScreenStorageSeed("calibration").posematch_calibrations_v1).toBeTruthy();
  });

  it("collectDomSnapshot tags .welcome-cinema-overlay as welcome-lock ONLY on step2/tour-audio .is-locked", async () => {
    const runZone = (/** @type {string} */ step, /** @type {boolean} */ locked) => {
      /** @type {any} */
      let ov = null;
      const isOv = (/** @type {string} */ s) => s.includes(".welcome-cinema-overlay");
      const node = mkNode("DIV", "wb-vf-corner", "", (s) =>
        isOv(s) ? ov : s.includes(".is-locked") && locked ? {} : null
      );
      ov = mkNode(
        "SECTION",
        "welcome-cinema-overlay",
        "",
        (s) => (isOv(s) ? ov : null),
        { "*": [node] },
        (a) => (a === "data-active-step" ? step : "")
      );
      node.parentElement = ov;
      const doc = {
        body: ov,
        documentElement: { scrollWidth: 390 },
        querySelectorAll: () => [],
        querySelector: (/** @type {string} */ s) => (isOv(s) ? ov : null)
      };
      const st = (/** @type {unknown} */ el) => ({
        display: "block",
        visibility: "visible",
        overflowX: "hidden",
        color: el === node ? "rgb(52, 211, 153)" : "rgb(248, 250, 252)"
      });
      return runProbe(doc, st, "welcome");
    };

    for (const step of ["v13-welcome-step2", "v13-tour-audio"]) {
      const snap = await runZone(step, true);
      expect(snap.styleNodes[0]?.zone).toBe("welcome-lock");
      expect(analyzeSacredEmeraldLeak(snap.styleNodes, "welcome")).toEqual([]);
    }
    for (const [step, locked] of /** @type {const} */ ([
      ["v13-welcome-step1", false],
      ["v13-welcome-step2", false],
      ["v13-welcome-step3", true],
      ["v13-welcome-step4", true],
      ["v13-tour-tips", true],
      ["v13-tour-audio", false],
      ["v13-tour-xray", true]
    ])) {
      const snap = await runZone(step, locked);
      expect(snap.styleNodes[0]?.zone).toBe("welcome");
      expect(analyzeSacredEmeraldLeak(snap.styleNodes, "welcome")).toHaveLength(1);
    }
  });
});
