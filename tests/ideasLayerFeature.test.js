/* global localStorage */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveInitialReference } from "../src/core/cameraHudLogic.js";
import { resolveGalleryShotView } from "../src/core/galleryV2Logic.js";
import { DEMO_REFERENCE_POSES, IDEA_FILTERS, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  CUSTOM_PACK_ACCENT_BG,
  MY_PACKS_STORAGE_KEY,
  addIdeaPackToList,
  createCustomUserPack,
  createUserPackFromIdea,
  parseMyPacksJson,
  removeUserPackFromList,
  summarizePackFraming
} from "../src/core/myPacksLogic.js";
import { findPoseById } from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import { loadMyPacks, saveMyPacks } from "../src/services/myPacksService.js";
import {
  addCustomUserPack,
  addIdeaPack,
  clearPoseQueue,
  findPoseByIdInState,
  getState,
  removeUserPack,
  startPoseQueue
} from "../src/state/store.js";

const ROOT = resolve(process.cwd());

function createMockStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    /** @param {string} k */
    getItem: (k) => (map.has(k) ? /** @type {string} */ (map.get(k)) : null),
    /** @param {string} k @param {string} v */
    setItem: (k, v) => map.set(k, v),
    /** @param {string} k */
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() {
      return map.size;
    }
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
    source: "custom",
    category: "saved",
    framing: "full",
    framingLabel: "Полный рост",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/png;base64,AAA",
    photoUrl: "./assets/images/pose-stand-straight.jpg",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000
  };
}

describe("0.18a: ideaPacksData, myPacks (pozy_my_packs_v1), findPoseById & 5-slot tabBar", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMockStorage());
  });

  afterEach(() => {
    for (const pack of [...getState().myPacks]) {
      removeUserPack(pack.id);
    }
    clearPoseQueue();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("ideaPacksData: 26 подборок (115 поз), синхронный poseCount, локальные фото (split-cache) и DOM-free чистота", () => {
    expect(IDEA_FILTERS).toHaveLength(6);
    expect(IDEA_PACKS).toHaveLength(26);
    expect(IDEA_PACKS.flatMap((p) => p.poses)).toHaveLength(115);
    expect(DEMO_REFERENCE_POSES).toHaveLength(3);

    for (const pack of IDEA_PACKS) {
      expect(pack.poseCount).toBe(pack.poses.length);
      expect(pack.poses.length).toBeGreaterThanOrEqual(2);
      expect(pack.coverPhotoUrl?.startsWith("./assets/images/pack-")).toBe(true);
      expect(existsSync(resolve(ROOT, String(pack.coverPhotoUrl).replace(/^\.\//, "")))).toBe(true);
      expect(PRECACHE_URLS).toContain(pack.coverPhotoUrl);

      for (const pose of pack.poses) {
        const url = String(pose.photoUrl || "");
        const isCover = url.startsWith("./assets/images/pack-");
        const isInner = url.startsWith("./assets/packs/");
        expect(isCover || isInner, pose.id).toBe(true);
        expect(existsSync(resolve(ROOT, url.replace(/^\.\//, "")))).toBe(true);
        if (isCover) expect(PRECACHE_URLS).toContain(url);
        else expect(PRECACHE_URLS).not.toContain(url);
        expect(pose.landmarks).toHaveLength(33);
        expect(pose.autoLandmarks).toHaveLength(33);
        expect(pose.landmarks.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))).toBe(
          true
        );
      }
    }

    const coreModules = [
      "./src/core/ideasTypes.js",
      "./src/core/ideasConditions.js",
      "./src/core/ideaSurpriseLogic.js",
      "./src/core/ideaCatalogHelpers.js",
      "./src/core/ideaPacksMeta.js",
      "./src/core/ideaPacksCatalogA.js",
      "./src/core/ideaPacksCatalogB.js",
      "./src/core/ideaPacksCatalogC.js",
      "./src/core/ideaPacksCatalogD.js",
      "./src/core/packPhotoCalibrations.js",
      "./src/core/ideaPacksData.js",
      "./src/core/myPacksLogic.js"
    ];
    expect(PRECACHE_URLS).not.toContain("./src/core/ideaPosesMetaA.js");
    expect(PRECACHE_URLS).not.toContain("./src/core/ideaPosesMetaB.js");
    for (const rel of coreModules) {
      expect(PRECACHE_URLS).toContain(rel);
      const code = readFileSync(resolve(ROOT, rel.replace(/^\.\//, "")), "utf8");
      expect(code).not.toMatch(/\b(?:document|window|navigator|localStorage)\s*\./);
      expect(code).not.toMatch(/\btypeof\s+(?:document|window|navigator|localStorage)\b/);
    }
    expect(PRECACHE_URLS).toContain("./src/services/myPacksService.js");
    expect(PRECACHE_URLS).toContain("./src/state/myPacksActions.js");
    expect(PRECACHE_URLS).not.toContain("./src/ui/screens/ideasScreenStub.js");
    expect(PRECACHE_URLS).toContain("./src/core/ideasScreenLogic.js");
    expect(PRECACHE_URLS).toContain("./src/ui/screens/ideasScreen.js");
    expect(PRECACHE_URLS).toContain("./src/ui/screens/ideasDomBuilder.js");
    expect(PRECACHE_URLS).toContain("./src/ui/screens/ideasShelfBuilder.js");
    expect(PRECACHE_URLS).toContain("./src/ui/ideasSheetHandlers.js");
    expect(PRECACHE_URLS).toContain("./src/ui/ideasSheetViews.js");
    expect(PRECACHE_URLS).toContain("./src/ui/screens/posesMyPacksShelf.js");
    expect(PRECACHE_URLS).toContain("./styles/ideas.css");
    expect(PRECACHE_URLS).toContain("./styles/ideasHeroShelves.css");
    expect(PRECACHE_URLS).toContain("./styles/ideasCards.css");
    expect(PRECACHE_URLS).toContain("./styles/ideasSheets.css");
    expect(PRECACHE_URLS).toContain("./styles/posesMyPacks.css");
  });

  it("myPacks: гидратация source === 'idea', защита от дублей, удаление и fallback при битом JSON / квоте", () => {
    expect(MY_PACKS_STORAGE_KEY).toBe("pozy_my_packs_v1");

    const sourcePack = IDEA_PACKS[0];
    const staleStored = [
      {
        id: sourcePack.id,
        source: "idea",
        ideaPackId: sourcePack.id,
        title: "Устаревшее название",
        framingSummary: "Старое",
        accentBg: "#000",
        poses: [],
        createdAt: 123456
      },
      {
        id: sourcePack.id,
        source: "idea",
        ideaPackId: sourcePack.id,
        title: "Дубль",
        framingSummary: "Дубль",
        accentBg: "#000",
        poses: [],
        createdAt: 999
      }
    ];
    localStorage.setItem(MY_PACKS_STORAGE_KEY, JSON.stringify(staleStored));

    const hydrated = loadMyPacks();
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0].title).toBe(sourcePack.title);
    expect(hydrated[0].poses).toHaveLength(sourcePack.poseCount);
    expect(hydrated[0].createdAt).toBe(123456);

    expect(parseMyPacksJson("{broken json")).toEqual([]);
    expect(parseMyPacksJson('{"not":"array"}')).toEqual([]);
    localStorage.setItem(MY_PACKS_STORAGE_KEY, "<<<bad>>>");
    expect(loadMyPacks()).toEqual([]);

    const firstAdd = addIdeaPackToList([], sourcePack, 5000);
    expect(firstAdd.added).toBe(true);
    const secondAdd = addIdeaPackToList(firstAdd.packs, sourcePack, 6000);
    expect(secondAdd.added).toBe(false);
    expect(secondAdd.packs).toHaveLength(1);

    const customPack = createCustomUserPack("Моя серия", [makePose("p-custom-1", "Поза 1")], 7000);
    expect(customPack.accentBg).toBe(CUSTOM_PACK_ACCENT_BG);
    expect(CUSTOM_PACK_ACCENT_BG).toContain("--coat-ambient-");
    expect(CUSTOM_PACK_ACCENT_BG.toUpperCase()).not.toContain("#34D399");
    expect(summarizePackFraming([makePose("p1", "Поза 1")])).toBe("Полный рост");
    expect(
      summarizePackFraming([
        makePose("p1", "Поза 1"),
        { ...makePose("p2", "Поза 2"), framing: "waist", framingLabel: "По пояс" }
      ])
    ).toBe("Своя подборка");

    const merged = [customPack, ...secondAdd.packs];
    expect(saveMyPacks(merged)).toEqual({ ok: true });
    expect(loadMyPacks()).toHaveLength(2);

    const removed = removeUserPackFromList(merged, sourcePack.id);
    expect(removed.removed?.id).toBe(sourcePack.id);
    expect(removed.packs).toHaveLength(1);

    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      const err = new Error("Quota");
      err.name = "QuotaExceededError";
      throw err;
    });
    const quotaRes = saveMyPacks(merged);
    expect(quotaRes.ok).toBe(false);
    if (!quotaRes.ok) {
      expect(quotaRes.quotaExceeded).toBe(true);
    }
  });

  it("store + myPacksActions: addIdeaPack (без дублей), addCustomUserPack и removeUserPack", () => {
    const targetPack = IDEA_PACKS[1];
    const r1 = addIdeaPack(targetPack);
    expect(r1.ok).toBe(true);
    expect(r1.added).toBe(true);
    expect(getState().myPacks).toHaveLength(1);

    const r2 = addIdeaPack(targetPack);
    expect(r2.ok).toBe(true);
    expect(r2.added).toBe(false);
    expect(getState().myPacks).toHaveLength(1);

    const customRes = addCustomUserPack("", [makePose("my-1", "Кастом 1")]);
    expect(customRes.ok).toBe(true);
    expect(getState().myPacks).toHaveLength(2);
    if (customRes.ok) {
      expect(customRes.pack.title).toBe("Подборка (1 поза)");
      const rem = removeUserPack(customRes.pack.id);
      expect(rem.ok).toBe(true);
    }
    expect(getState().myPacks).toHaveLength(1);
    removeUserPack(targetPack.id);
    expect(getState().myPacks).toHaveLength(0);
  });

  it("findPoseById: проверяет порядок poses -> myPacks -> IDEA_PACKS -> customPhotoPose -> DEMO_REFERENCE_POSES", () => {
    const sharedId = IDEA_PACKS[0].poses[0].id;
    const catalogPose = makePose(sharedId, "Из каталога");
    const myPackPose = makePose(sharedId, "Из myPacks");
    const customPhoto = makePose("custom-photo", "Своё фото");
    const myPack = {
      ...createUserPackFromIdea(IDEA_PACKS[0], 100),
      poses: [myPackPose]
    };

    expect(findPoseById("", { poses: [catalogPose] })).toBeNull();
    expect(findPoseById("missing-pose-id", { poses: [catalogPose] })).toBeNull();

    expect(
      findPoseById(sharedId, {
        poses: [catalogPose],
        myPacks: [myPack],
        ideaPacks: IDEA_PACKS,
        customPhotoPose: customPhoto
      })?.name
    ).toBe("Из каталога");

    expect(
      findPoseById(sharedId, {
        poses: [],
        myPacks: [myPack],
        ideaPacks: IDEA_PACKS,
        customPhotoPose: customPhoto
      })?.name
    ).toBe("Из myPacks");

    expect(
      findPoseById(sharedId, {
        poses: [],
        myPacks: [],
        ideaPacks: IDEA_PACKS,
        customPhotoPose: customPhoto
      })?.name
    ).toBe(IDEA_PACKS[0].poses[0].name);

    expect(
      findPoseById("custom-photo", {
        poses: [],
        myPacks: [],
        ideaPacks: IDEA_PACKS,
        customPhotoPose: customPhoto
      })?.name
    ).toBe("Своё фото");

    expect(
      findPoseById(DEMO_REFERENCE_POSES[0].id, {
        poses: [],
        myPacks: [],
        ideaPacks: IDEA_PACKS,
        customPhotoPose: customPhoto
      })?.id
    ).toBe(DEMO_REFERENCE_POSES[0].id);

    const ideaPoseId =
      IDEA_PACKS.flatMap((p) => p.poses).find((p) => p.trackingMode === "skeleton")?.id ||
      IDEA_PACKS[1].poses[0].id;
    expect(findPoseByIdInState(ideaPoseId)?.id).toBe(ideaPoseId);

    const shot = /** @type {any} */ ({
      id: "sh-idea",
      referenceId: ideaPoseId,
      score: 90,
      createdAt: 1
    });
    const galView = resolveGalleryShotView(shot, [], [], []);
    expect(galView.status).toBe("detected");
    expect(galView.pose?.id).toBe(ideaPoseId);

    const initRef = resolveInitialReference([], [], ideaPoseId, []);
    expect(initRef?.id).toBe(ideaPoseId);

    startPoseQueue([ideaPoseId]);
    expect(getState().poseQueue).toEqual([ideaPoseId]);
    expect(getState().activeReference?.id).toBe(ideaPoseId);
  });

  it("0.18b / v1.3 cleanup: ideasScreenStub.js удалён, в tabBar и всех файлах Идей нет #34D399 / rgb(52,211,153)", () => {
    expect(existsSync(resolve(ROOT, "src/ui/screens/ideasScreenStub.js"))).toBe(false);

    const files = [
      "styles/tabBar.css",
      "src/ui/floatingTabBar.js",
      "styles/ideas.css",
      "styles/ideasHeroShelves.css",
      "styles/ideasCards.css",
      "styles/ideasParity.css",
      "styles/ideasSheets.css",
      "styles/ideasCoach.css",
      "styles/ideasPoseDetail.css",
      "styles/ideasSurprise.css",
      "styles/ideasSurpriseDeck.css",
      "styles/posesMyPacks.css",
      "src/core/ideasConditions.js",
      "src/core/ideaSurpriseLogic.js",
      "src/core/ideaPacksMeta.js",
      "src/ui/ideasConditionIcons.js",
      "src/ui/screens/ideasHeroBuilder.js",
      "src/ui/screens/ideasShelfBuilder.js",
      "src/ui/screens/ideasDomBuilder.js",
      "src/ui/screens/ideasScreen.js",
      "src/ui/ideasCoachView.js",
      "src/ui/ideasPackSheetView.js",
      "src/ui/ideasPoseDetailView.js",
      "src/ui/ideasSurpriseChrome.js",
      "src/ui/ideasSurpriseDeck.js",
      "src/ui/ideasSurpriseSheetView.js",
      "src/ui/ideasSheetViews.js",
      "src/ui/ideasSheetHandlers.js"
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(ROOT, rel), "utf8");
      expect(content.toUpperCase(), rel).not.toContain("#34D399");
      expect(content, rel).not.toMatch(/52,\s*211,\s*153/);
    }
  });
});
