import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveInitialReference } from "../src/core/cameraHudLogic.js";
import {
  applyFavoriteOverrides,
  buildNextCustomPoseTitle,
  filterPoses,
  getFramingLabel,
  getSeriesOrderNumber,
  normalizeCustomPoseTitle,
  pluralPoses,
  resolvePoseDeletionState,
  sanitizePoseQueue,
  toggleSeriesSelection
} from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { parseImportedPosesJson, serializePosesCollection } from "../src/core/poseTransferLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PRECACHE_URLS } from "../src/core/pwaLogic.js";
import {
  loadPresetFavoriteOverrides,
  loadSavedCalibrations,
  saveCalibrationsList
} from "../src/services/storageService.js";
import {
  clearPoseQueue,
  clearSeriesSelection,
  commitCalibrationDraft,
  deleteCustomPose,
  getState,
  renameCustomPose,
  setHubFavOnly,
  setHubFilter,
  setPoseQueueIndex,
  setSeriesMode,
  startPoseQueue,
  togglePoseFavorite,
  toggleSeriesPose
} from "../src/state/store.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";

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
 * @param {Partial<import("../src/core/types.js").PoseReference>} [overrides]
 * @returns {import("../src/core/types.js").PoseReference}
 */
function makeCustomPose(id, name, overrides = {}) {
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
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1700000000000,
    ...overrides
  };
}

describe("0.3a: 6 базовых поз и локальные фото-референсы", () => {
  it("contains 6 poses with local photoUrl, framing, bg and default favorites", () => {
    expect(PRESET_DEFINITIONS).toHaveLength(6);
    const presets = buildInitialPresets();
    expect(presets.map((p) => p.name)).toEqual([
      "Стоя прямо",
      "Полоборота",
      "Опора на стену",
      "Сидя на стуле",
      "В движении",
      "Крупный портрет"
    ]);
    expect(presets.map((p) => p.framing)).toEqual([
      "full",
      "full",
      "full",
      "waist",
      "full",
      "closeup"
    ]);
    expect(presets.map((p) => p.favorite)).toEqual([true, true, true, false, false, false]);

    for (const preset of presets) {
      expect(preset.isCustom).toBe(false);
      expect(preset.photoUrl?.startsWith("./assets/images/pose-")).toBe(true);
      expect(PRECACHE_URLS).toContain(preset.photoUrl);
      const fileOnDisk = resolve(process.cwd(), String(preset.photoUrl).replace(/^\.\//, ""));
      expect(existsSync(fileOnDisk)).toBe(true);
      expect(preset.bg).toBeTruthy();
      expect(preset.framingLabel).toBe(getFramingLabel(/** @type {any} */ (preset.framing)));
    }

    describe("0.3a: чистая логика каталога, серий, очереди и автоименования", () => {
      it("filters poses by all, mine, framing and favOnly", () => {
        const presets = buildInitialPresets();
        const custom = makeCustomPose("c-1", "Моя поза 1", {
          framing: "waist",
          framingLabel: "По пояс",
          favorite: true
        });
        const catalog = [...presets, custom];

        expect(filterPoses(catalog, "all", false)).toHaveLength(7);
        expect(filterPoses(catalog, "mine", false).map((p) => p.id)).toEqual(["c-1"]);
        expect(filterPoses(catalog, "full", false)).toHaveLength(4);
        expect(filterPoses(catalog, "waist", false)).toHaveLength(2);
        expect(filterPoses(catalog, "closeup", false)).toHaveLength(1);
        expect(filterPoses(catalog, "all", true).map((p) => p.id)).toEqual([
          "stand-straight",
          "half-turn",
          "wall-lean",
          "c-1"
        ]);
        expect(filterPoses(catalog, "mine", true).map((p) => p.id)).toEqual(["c-1"]);
      });

      it("manages series selection order and pluralizes poses count", () => {
        let ids = toggleSeriesSelection([], "stand-straight");
        ids = toggleSeriesSelection(ids, "chair-sit");
        expect(getSeriesOrderNumber(ids, "stand-straight")).toBe(1);
        expect(getSeriesOrderNumber(ids, "chair-sit")).toBe(2);
        expect(getSeriesOrderNumber(ids, "wall-lean")).toBeNull();
        ids = toggleSeriesSelection(ids, "stand-straight");
        expect(ids).toEqual(["chair-sit"]);
        expect(getSeriesOrderNumber(ids, "chair-sit")).toBe(1);

        expect(pluralPoses(1)).toBe("1 поза");
        expect(pluralPoses(2)).toBe("2 позы");
        expect(pluralPoses(5)).toBe("5 поз");
        expect(pluralPoses(11)).toBe("11 поз");
        expect(pluralPoses(21)).toBe("21 поза");
      });

      it("generates collision-free next custom pose title and normalizes titles to 32 chars", () => {
        expect(buildNextCustomPoseTitle([])).toBe("Моя поза 1");
        const withGap = [makeCustomPose("c2", "Моя поза 2"), makeCustomPose("c5", "Другая")];
        expect(buildNextCustomPoseTitle(withGap)).toBe("Моя поза 3");

        expect(normalizeCustomPoseTitle("   ").ok).toBe(false);
        const longTitle = "А".repeat(45);
        const norm = normalizeCustomPoseTitle(`  ${longTitle}  `);
        expect(norm.ok).toBe(true);
        if (norm.ok) expect(norm.title.length).toBe(32);
      });

      it("sanitizes pose queue and resolves deletion state", () => {
        const presets = buildInitialPresets();
        const custom = makeCustomPose("c-del", "Удаляемая");
        const all = [...presets, custom];

        expect(sanitizePoseQueue(["c-del", "missing", "stand-straight", "c-del"], all, 5)).toEqual({
          poseQueue: ["c-del", "stand-straight"],
          poseQueueIndex: 1
        });
        expect(sanitizePoseQueue(["missing"], all, 2)).toEqual({
          poseQueue: [],
          poseQueueIndex: 0
        });

        const delState = resolvePoseDeletionState({
          poses: all,
          deletedId: "c-del",
          activeReferenceId: "c-del",
          seriesIds: ["c-del", "half-turn"],
          poseQueue: ["c-del", "half-turn"],
          poseQueueIndex: 1
        });
        expect(delState).toEqual({
          nextActiveId: "stand-straight",
          seriesIds: ["half-turn"],
          poseQueue: ["half-turn"],
          poseQueueIndex: 0
        });
      });
    });
  });

  describe("0.3a: store, избранное, серии, очередь и переименование/удаление", () => {
    beforeEach(() => {
      vi.stubGlobal("localStorage", createMockStorage());
      clearPoseQueue();
      clearSeriesSelection();
      setHubFilter("all");
      setHubFavOnly(false);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("persists preset favorite overrides (including un-favoriting defaults) across reload", () => {
      expect(getState().presets.find((p) => p.id === "stand-straight")?.favorite).toBe(true);
      const res = togglePoseFavorite("stand-straight");
      expect(res).toEqual({ ok: true, favorite: false });
      expect(loadPresetFavoriteOverrides()["stand-straight"]).toBe(false);

      const reloaded = createInitialState();
      expect(reloaded.presets.find((p) => p.id === "stand-straight")?.favorite).toBe(false);
      const applied = applyFavoriteOverrides(buildInitialPresets(), { "chair-sit": true });
      expect(applied.find((p) => p.id === "chair-sit")?.favorite).toBe(true);

      togglePoseFavorite("stand-straight");
    });

    it("protects built-in presets from rename/delete and updates custom poses + queue", () => {
      expect(renameCustomPose("stand-straight", "Новое имя").ok).toBe(false);
      expect(deleteCustomPose("stand-straight").ok).toBe(false);

      const custom = makeCustomPose("custom-cat-1", "Моя поза 1");
      commitCalibrationDraft(custom, true);

      const renameEmpty = renameCustomPose("custom-cat-1", "   ");
      expect(renameEmpty.ok).toBe(false);

      const renameLong = renameCustomPose(
        "custom-cat-1",
        "  Очень длинное название позы больше тридцати двух символов "
      );
      expect(renameLong.ok).toBe(true);
      if (renameLong.ok) {
        expect(renameLong.name.length).toBeLessThanOrEqual(32);
        expect(getState().activeReference?.name).toBe(renameLong.name);
      }

      setSeriesMode(true);
      toggleSeriesPose("custom-cat-1");
      toggleSeriesPose("half-turn");
      expect(getState().seriesIds).toEqual(["custom-cat-1", "half-turn"]);

      startPoseQueue(getState().seriesIds);
      expect(getState().poseQueue).toEqual(["custom-cat-1", "half-turn"]);
      expect(getState().poseQueueIndex).toBe(0);
      expect(getState().activeReference?.id).toBe("custom-cat-1");

      setPoseQueueIndex(1);
      expect(getState().poseQueueIndex).toBe(1);
      expect(getState().activeReference?.id).toBe("half-turn");

      expect(deleteCustomPose("custom-cat-1")).toEqual({ ok: true });
      expect(getState().poseQueue).toEqual(["half-turn"]);
      expect(getState().poseQueueIndex).toBe(0);
      expect(loadSavedCalibrations().some((c) => c.id === "custom-cat-1")).toBe(false);

      const savedOk = saveCalibrationsList([]);
      expect(savedOk.ok).toBe(true);
    });

    it("preserves framing, favorite, bg and photoUrl on export/import round-trip", () => {
      const presets = buildInitialPresets();
      const raw = serializePosesCollection(presets);
      const imported = parseImportedPosesJson(raw, presets);
      expect(imported?.importedCount).toBe(6);
      expect(imported?.poses[3].framing).toBe("waist");
      expect(imported?.poses[3].framingLabel).toBe("По пояс");
      expect(imported?.poses[0].favorite).toBe(true);
      expect(imported?.poses[0].photoUrl).toBe("./assets/images/pose-stand-straight.webp");
    });
  });

  it("falls back safely when legacy preset ID is stored in localStorage", () => {
    const presets = buildInitialPresets();
    const resolved = resolveInitialReference(presets, [], "preset-victory");
    expect(resolved?.id).toBe("stand-straight");
  });
});
