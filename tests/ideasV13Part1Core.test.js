import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IDEA_CONDITION_COUNT,
  IDEA_CONDITIONS,
  pickCardConditionBadge,
  sortAndSelectConditionChips
} from "../src/core/ideasConditions.js";
import {
  IDEA_FILTERS,
  IDEA_PACKS,
  resolveIdeaAssetCacheBucket
} from "../src/core/ideaPacksData.js";
import {
  buildIdeasShelves,
  getFilteredIdeaPacks,
  getHeroPack,
  getShelfMeta
} from "../src/core/ideasScreenLogic.js";
import {
  buildSurprisePool,
  classifySurpriseSwipeRelease,
  computeSwipeVisuals,
  pickNextDeckIndex,
  pushSurpriseHistory
} from "../src/core/ideaSurpriseLogic.js";
import {
  ACTIVE_CACHE_NAMES,
  PACKS_CACHE_NAME,
  PRECACHE_URLS,
  SHELL_CACHE_NAME,
  classifyFetchRequest,
  isPackInnerPhotoPath
} from "../src/core/pwaLogic.js";

const ROOT = resolve(process.cwd());

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IDEAS-V13 Part 1 — Frozen Core Acceptance Cases", () => {
  it("P1-AC-1: IDEA_FILTERS (6) and getFilteredIdeaPacks (25 signature packs, portrait/duo, legacy couple)", () => {
    expect(IDEA_FILTERS.map(([k]) => k)).toEqual([
      "all",
      "signature",
      "home",
      "street",
      "portrait",
      "duo"
    ]);
    const sigPacks = getFilteredIdeaPacks("signature", IDEA_PACKS);
    expect(sigPacks).toHaveLength(25);
    expect(sigPacks.every((p) => p.tier === "signature")).toBe(true);

    const portraitIds = getFilteredIdeaPacks("portrait", IDEA_PACKS).map((p) => p.id);
    expect(portraitIds).toContain("pack-sig-hands");
    expect(portraitIds).toContain("pack-sig-avant-hands");
    expect(getFilteredIdeaPacks("duo", IDEA_PACKS).map((p) => p.id)).toContain("pack-sig-boldduos");

    const custom = /** @type {import("../src/core/ideasTypes.js").IdeaPack[]} */ ([
      { ...IDEA_PACKS[0], id: "sig-x", tier: "signature", tags: ["all", "street"] },
      { ...IDEA_PACKS[1], id: "legacy-couple", tier: "base", tags: ["all", "couple"] }
    ]);
    expect(getFilteredIdeaPacks("signature", custom).map((p) => p.id)).toEqual(["sig-x"]);
    expect(getFilteredIdeaPacks("duo", custom).map((p) => p.id)).toEqual(["legacy-couple"]);
  });

  it("P1-AC-2: Hero pack-edit-silhouette and buildIdeasShelves (3 live shelves + auto-hide empty)", () => {
    expect(getHeroPack(IDEA_PACKS).id).toBe("pack-edit-silhouette");
    const shelves = buildIdeasShelves(IDEA_PACKS);
    expect(shelves.map((s) => s.id)).toEqual(["signature", "home", "duo"]);
    expect(shelves.every((s) => s.packs.length > 0)).toBe(true);
    expect(buildIdeasShelves([])).toEqual([]);

    const withSig = /** @type {import("../src/core/ideasTypes.js").IdeaPack[]} */ ([
      {
        ...IDEA_PACKS[0],
        id: "sig-1",
        tier: "signature",
        shelves: [],
        tags: ["all", "street"]
      }
    ]);
    expect(buildIdeasShelves(withSig).map((s) => s.id)).toEqual(["signature"]);
  });

  it("P1-AC-3: zero middot, zero authorHandle, zero non-null priceRub, zero #34D399 in core data", () => {
    const checkNoBanned = (/** @type {string} */ text, /** @type {string} */ label) => {
      expect(text, label).not.toContain("\u00b7");
      expect(text.toUpperCase(), label).not.toContain("#34D399");
      expect(text, label).not.toMatch(/52,\s*211,\s*153/);
    };

    for (const [, label] of IDEA_FILTERS) checkNoBanned(label, `filter:${label}`);
    for (const shelf of /** @type {const} */ (["signature", "home", "duo"])) {
      const meta = getShelfMeta(shelf, 3);
      checkNoBanned(meta.title, `shelf:${shelf}:title`);
      checkNoBanned(meta.subtitle, `shelf:${shelf}:subtitle`);
    }
    for (const pack of IDEA_PACKS) {
      expect(pack.authorHandle, pack.id).toBeFalsy();
      expect(pack.priceRub, pack.id).toBeNull();
      checkNoBanned(pack.title, `pack:${pack.id}:title`);
      checkNoBanned(pack.description, `pack:${pack.id}:desc`);
      checkNoBanned(pack.heroBadge || "", `pack:${pack.id}:heroBadge`);
      checkNoBanned(pack.accentBg, `pack:${pack.id}:accentBg`);
    }
    for (const [id, meta] of Object.entries(IDEA_CONDITIONS)) {
      for (const field of [
        meta.ru,
        meta.en,
        meta.shortRu,
        meta.shortEn,
        meta.coachRu,
        meta.coachEn
      ]) {
        checkNoBanned(field, `cond:${id}`);
      }
    }
    const surpriseSrc = readFileSync(resolve(ROOT, "src/core/ideaSurpriseLogic.js"), "utf8");
    checkNoBanned(surpriseSrc, "ideaSurpriseLogic.js");
  });

  it("P1-AC-4: 17 condition tags, groupOrder 1..4, 13 showOnCard IDs, acrobatics kept", () => {
    expect(IDEA_CONDITION_COUNT).toBe(17);
    const entries = Object.values(IDEA_CONDITIONS);
    expect(entries).toHaveLength(17);
    for (const e of entries) {
      expect(e.ru.trim().length).toBeGreaterThan(0);
      expect(e.en.trim().length).toBeGreaterThan(0);
      expect(e.coachRu.trim().length).toBeGreaterThan(0);
      expect(e.coachEn.trim().length).toBeGreaterThan(0);
      expect([1, 2, 3, 4]).toContain(e.groupOrder);
    }

    expect(IDEA_CONDITIONS.no_props.groupOrder).toBe(1);
    expect(IDEA_CONDITIONS.duo.groupOrder).toBe(1);
    expect(IDEA_CONDITIONS.home.groupOrder).toBe(2);
    expect(IDEA_CONDITIONS.hard_light.groupOrder).toBe(2);
    expect(IDEA_CONDITIONS.wide_05x.groupOrder).toBe(3);
    expect(IDEA_CONDITIONS.back_view.groupOrder).toBe(3);
    expect(IDEA_CONDITIONS.jump_burst.groupOrder).toBe(4);
    expect(IDEA_CONDITIONS.acrobatics.groupOrder).toBe(4);

    const cardIds = entries
      .filter((e) => e.showOnCard)
      .map((e) => e.id)
      .sort();
    expect(cardIds).toEqual(
      [
        "acrobatics",
        "back_view",
        "chair",
        "duo",
        "evening_flash",
        "hard_light",
        "high_angle",
        "home",
        "jump_burst",
        "low_angle",
        "mirror",
        "silhouette",
        "wide_05x"
      ].sort()
    );

    const picked = sortAndSelectConditionChips(
      /** @type {any} */ ([
        "wide_05x",
        "no_props",
        "unknown_tag",
        "home",
        "low_angle",
        "home",
        "acrobatics"
      ]),
      4
    );
    expect(picked).toHaveLength(4);
    expect(new Set(picked).size).toBe(4);
    expect(picked).toContain("acrobatics");
    expect(picked).not.toContain("unknown_tag");
    expect(picked[0]).toBe("no_props");

    expect(pickCardConditionBadge(["no_props", "street", "portrait"])).toBeNull();
    expect(pickCardConditionBadge(["home", "chair"], { insideHomeShelf: true })).toBe("chair");
    expect(pickCardConditionBadge(["home"], { insideHomeShelf: true })).toBeNull();
    expect(pickCardConditionBadge(["chair", "duo"])).toBe("duo");
  });

  it("P1-AC-6: buildSurprisePool Signature-first, ignores homeProp outside home, pickNextDeckIndex", () => {
    const homeChairPack = IDEA_PACKS.find((p) => p.id === "pack-sig-chair");
    const baseStreetPack = IDEA_PACKS.find((p) => p.id === "pack-edit-city-angles");
    expect(homeChairPack).toBeTruthy();
    expect(baseStreetPack?.tier).toBe("base");

    const sigPack = /** @type {import("../src/core/ideasTypes.js").IdeaPack} */ ({
      ...IDEA_PACKS[0],
      id: "sig-top",
      tier: "signature"
    });
    const pool = buildSurprisePool(
      [/** @type {any} */ (baseStreetPack), sigPack],
      "anywhere",
      null
    );
    expect(pool.length).toBeGreaterThan(0);
    expect(pool[0].pack.tier).toBe("signature");

    const homeChair = buildSurprisePool(IDEA_PACKS, "home", "chair");
    expect(homeChair.length).toBeGreaterThan(0);
    expect(homeChair.every((it) => it.homeProp === "chair" && it.contexts.includes("home"))).toBe(
      true
    );

    const streetAll = buildSurprisePool(IDEA_PACKS, "street", null);
    const streetIgnoreProp = buildSurprisePool(IDEA_PACKS, "street", "chair");
    expect(streetIgnoreProp.map((i) => i.pose.id)).toEqual(streetAll.map((i) => i.pose.id));

    expect(buildSurprisePool([], "anywhere", null)).toEqual([]);
    expect(buildSurprisePool(IDEA_PACKS, "anywhere", null).length).toBeGreaterThan(0);

    const nextIdx = pickNextDeckIndex(5, 0);
    expect(nextIdx).not.toBe(0);
    expect(nextIdx).toBeGreaterThanOrEqual(0);
    expect(nextIdx).toBeLessThan(5);
    expect(pickNextDeckIndex(1, 0)).toBe(0);
    expect(pickNextDeckIndex(0, 0)).toBe(-1);
  });

  it("P1-AC-7: classifySurpriseSwipeRelease, pushSurpriseHistory cap 20, computeSwipeVisuals", () => {
    expect(classifySurpriseSwipeRelease(74, 0)).toBe("right");
    expect(classifySurpriseSwipeRelease(-74, 0)).toBe("left");
    expect(classifySurpriseSwipeRelease(20, 0.45)).toBe("right");
    expect(classifySurpriseSwipeRelease(-20, -0.45)).toBe("left");
    expect(classifySurpriseSwipeRelease(3, 0, false)).toBe("tap");
    expect(classifySurpriseSwipeRelease(40, 0.1)).toBe("snapback");
    expect(classifySurpriseSwipeRelease(Number.NaN, Number.NaN)).toBe("snapback");

    const start = /** @type {import("../src/core/ideasTypes.js").SurpriseHistoryEntry[]} */ ([]);
    let hist = start;
    for (let i = 0; i < 25; i += 1) {
      hist = pushSurpriseHistory(
        hist,
        { poseId: `p-${i}`, packId: "pack-1", direction: "left", didAddToSet: false },
        20
      );
    }
    expect(start).toHaveLength(0);
    expect(hist).toHaveLength(20);
    expect(hist[0].poseId).toBe("p-5");
    expect(hist[19].poseId).toBe("p-24");

    expect(computeSwipeVisuals(74)).toMatchObject({
      armed: true,
      dir: "right",
      nextScale: 1,
      nextOpacity: 1
    });
  });

  it("P1-AC-11: pwaLogic lazy posematch-packs-v1 cache routing and raw traversal rejection", () => {
    const appOrigin = "https://user.github.io";
    expect(SHELL_CACHE_NAME).toBe("posematch-shell-v3");
    expect(PACKS_CACHE_NAME).toBe("posematch-packs-v1");
    expect(ACTIVE_CACHE_NAMES).toContain(PACKS_CACHE_NAME);
    expect(PRECACHE_URLS.some((u) => u.includes("/assets/packs/"))).toBe(false);

    expect(isPackInnerPhotoPath("/assets/packs/sig-01/02.webp")).toBe(true);
    expect(isPackInnerPhotoPath("/posematch/assets/packs/sig-01/02.jpg?v=1")).toBe(true);
    expect(
      classifyFetchRequest({
        method: "GET",
        url: "https://user.github.io/assets/packs/sig-01/02.webp",
        appOrigin
      })
    ).toEqual({ strategy: "cache-first", cacheName: "posematch-packs-v1" });
    expect(
      classifyFetchRequest({
        method: "GET",
        url: "https://user.github.io/posematch/assets/packs/sig-01/02.jpg?v=1",
        appOrigin
      })
    ).toEqual({ strategy: "cache-first", cacheName: "posematch-packs-v1" });

    for (const bad of [
      "https://user.github.io/assets/packs/sig-01/../other/02.webp",
      "https://user.github.io/assets/packs/sig-01/%2e%2e/x.webp",
      "https://user.github.io/assets/packs/sig-01/%2E%2E/x.webp",
      "https://user.github.io/assets/packs/sig-01/evil.svg",
      "https://user.github.io/assets/packs//sig-01/02.webp"
    ]) {
      expect(classifyFetchRequest({ method: "GET", url: bad, appOrigin }), bad).toEqual({
        strategy: "bypass",
        cacheName: null
      });
    }

    expect(
      classifyFetchRequest({
        method: "GET",
        url: "https://evil.example/assets/packs/sig-01/02.webp",
        appOrigin
      }).cacheName
    ).not.toBe("posematch-packs-v1");

    expect(resolveIdeaAssetCacheBucket("./assets/packs/a/b.webp")).toBe("packs");
    expect(resolveIdeaAssetCacheBucket("./assets/images/pose-a.webp")).toBe("shell");
  });
});
