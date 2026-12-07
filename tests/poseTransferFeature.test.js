import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  formatExportToastText,
  parseImportedPosesJson,
  serializePosesCollection
} from "../src/core/poseTransferLogic.js";
import {
  clampAutoThreshold,
  mergeSettingsPatch,
  normalizeSettings
} from "../src/core/settingsLogic.js";
import { copyTextSafe } from "../src/services/clipboardService.js";

const origNavigator = globalThis.navigator;
const origDocument = globalThis.document;

afterEach(() => {
  Object.defineProperty(globalThis, "navigator", { value: origNavigator, configurable: true });
  Object.defineProperty(globalThis, "document", { value: origDocument, configurable: true });
});

/** @returns {import("../src/core/types.js").PoseReference} */
function makePose(overrides = {}) {
  const lm = createDefaultSkeleton();
  return {
    id: "pose-stand",
    name: "Ровная стойка",
    source: "preset",
    category: "fullbody",
    imageDataUrl: "data:image/png;base64,AAA",
    photoUrl: "/assets/stand.jpg",
    photoPosition: "50% 20%",
    aspect: 0.75,
    landmarks: lm,
    autoLandmarks: lm,
    autoDetected: true,
    createdAt: 1700000000000,
    ...overrides
  };
}

describe("settingsLogic (AppSettings contract)", () => {
  it("normalizes legacy keys and validates all v1.2 fields", () => {
    const res = normalizeSettings({
      mirrorFront: false,
      shutterSound: false,
      voiceHints: true,
      autoThreshold: 87,
      hintLang: "EN",
      lang: "EN",
      aspectRatio: "full",
      timer: 10,
      defaultCamera: "rear",
      grid: true,
      horizonLevel: false,
      hdQuality: false,
      coating: "mint",
      soundProfile: "studio",
      shutterSoundId: "leica"
    });
    expect(res.mirrorFrontCamera).toBe(false);
    expect(res.audioFxEnabled).toBe(false);
    expect(res.voice).toBe(true);
    expect(res.voiceHints).toBe(true);
    expect(res.autoThreshold).toBe(85);
    expect(res.threshold).toBe(85);
    expect(res.aspectRatio).toBe("full");
    expect(res.timer).toBe(10);
    expect(res.defaultCamera).toBe("rear");
    expect(res.coating).toBe("mint");
    expect(res.soundProfile).toBe("studio");
    expect(res.shutterSoundId).toBe("leica");
    expect(res.lang).toBe("RU");
    expect(res.hintLang).toBe("EN");
  });

  it("falls back to safe defaults for invalid enum/range values", () => {
    const res = normalizeSettings({
      coating: "neon",
      soundProfile: "rock",
      shutterSoundId: "canon",
      aspectRatio: "21:9",
      timer: 7,
      defaultCamera: "side",
      lang: "DE",
      hintLang: "FR",
      autoThreshold: 120
    });
    expect(res.coating).toBe("opal");
    expect(res.soundProfile).toBe("kalimba");
    expect(res.shutterSoundId).toBe("crystal");
    expect(res.aspectRatio).toBe("4:3");
    expect(res.timer).toBe(0);
    expect(res.defaultCamera).toBe("front");
    expect(res.lang).toBe("RU");
    expect(res.hintLang).toBe("auto");
    expect(res.autoThreshold).toBe(95);
    expect(clampAutoThreshold(62)).toBe(70);
  });

  it("syncs voice <-> voiceHints and threshold <-> autoThreshold", () => {
    const s1 = mergeSettingsPatch(normalizeSettings({}), { voiceHints: true, autoThreshold: 92 });
    expect(s1.voice).toBe(true);
    expect(s1.autoThreshold).toBe(90);
    expect(s1.threshold).toBe(90);

    const s2 = mergeSettingsPatch(s1, { voice: false, threshold: 73 });
    expect(s2.voiceHints).toBe(false);
    expect(s2.threshold).toBe(73);
    expect(s2.autoThreshold).toBe(75);
  });
});

describe("poseTransferLogic (Export / Import 4.6)", () => {
  it("formats export toast with proper pluralization", () => {
    expect(formatExportToastText(1)).toBe("Коллекция из 1 позы скопирована");
    expect(formatExportToastText(5)).toBe("Коллекция из 5 поз скопирована");
    expect(formatExportToastText(11)).toBe("Коллекция из 11 поз скопирована");
    expect(formatExportToastText(21)).toBe("Коллекция из 21 позы скопирована");
  });

  it("accepts Pozy and PoseMatch formats and preserves photoUrl & photoPosition", () => {
    const catalog = [makePose()];
    const pozyRaw = JSON.stringify({
      app: "Pozy",
      poses: [{ id: "pose-stand", title: "Обновлённая стойка", framing: "full" }]
    });
    const resPozy = parseImportedPosesJson(pozyRaw, catalog);
    expect(resPozy?.importedCount).toBe(1);
    expect(resPozy?.poses[0].name).toBe("Обновлённая стойка");
    expect(resPozy?.poses[0].photoUrl).toBe("/assets/stand.jpg");
    expect(resPozy?.poses[0].photoPosition).toBe("50% 20%");

    const legacyRaw = JSON.stringify({
      app: "PoseMatch",
      poses: [
        {
          id: "pose-stand",
          name: "Старый экспорт",
          photoUrl: "/assets/custom.jpg",
          photoPosition: "50% 10%"
        }
      ]
    });
    const resLegacy = parseImportedPosesJson(legacyRaw, catalog);
    expect(resLegacy?.poses[0].photoUrl).toBe("/assets/custom.jpg");
    expect(resLegacy?.poses[0].photoPosition).toBe("50% 10%");
  });

  it("serializes as Pozy and rejects invalid/empty JSON or unknown app", () => {
    const catalog = [makePose()];
    const dumped = JSON.parse(serializePosesCollection(catalog));
    expect(dumped.app).toBe("Pozy");
    expect(dumped.poses).toHaveLength(1);

    expect(parseImportedPosesJson("", catalog)).toBeNull();
    expect(parseImportedPosesJson("{broken", catalog)).toBeNull();
    expect(parseImportedPosesJson('{"app":"Other","poses":[{"title":"A"}]}', catalog)).toBeNull();
    expect(parseImportedPosesJson('{"app":"Pozy","poses":[]}', catalog)).toBeNull();
  });

  it("copyTextSafe uses clipboard and falls back gracefully", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText } },
      configurable: true
    });
    expect(await copyTextSafe("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");

    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } },
      configurable: true
    });
    const fakeTa = { value: "", style: { cssText: "" }, setAttribute: vi.fn(), select: vi.fn() };
    Object.defineProperty(globalThis, "document", {
      value: {
        body: { appendChild: vi.fn(), removeChild: vi.fn() },
        createElement: vi.fn(() => fakeTa),
        execCommand: vi.fn(() => true)
      },
      configurable: true
    });
    expect(await copyTextSafe("fallback")).toBe(true);
    expect(fakeTa.value).toBe("fallback");
  });
});
