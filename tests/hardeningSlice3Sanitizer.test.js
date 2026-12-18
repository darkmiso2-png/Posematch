import { afterEach, describe, expect, it, vi } from "vitest";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  CUSTOM_PACK_ACCENT_BG,
  MY_PACKS_STORAGE_KEY,
  createCustomUserPack,
  parseMyPacksJson
} from "../src/core/myPacksLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  sanitizeCssBackground,
  sanitizeCssPhotoPosition,
  sanitizeImageDataUrl,
  sanitizePhotoUrl,
  sanitizePoseLandmarks,
  sanitizeSafeId,
  sanitizeTimestampMs,
  sanitizeUserText
} from "../src/core/poseSanitizer.js";
import { parseImportedPosesJson, serializePosesCollection } from "../src/core/poseTransferLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { loadMyPacks } from "../src/services/myPacksService.js";
import {
  loadLastActiveReferenceId,
  loadPresetFavoriteOverrides,
  loadSavedCalibrations,
  saveLastActiveReferenceId,
  savePresetFavoriteOverrides,
  saveSettings
} from "../src/services/storageService.js";

const [CAL_KEY, FAV_KEY, REF_KEY] = [
  "posematch_calibrations_v1",
  "posematch_preset_favorites_v1",
  "posematch_active_ref_v1"
];

/** @param {boolean} [throwQuota] */
function mockStorage(throwQuota = false) {
  /** @type {Map<string, string>} */
  const m = new Map();
  let setCalls = 0;
  return {
    get setCalls() {
      return setCalls;
    },
    /** @param {string} k */
    getItem: (k) => (m.has(k) ? /** @type {string} */ (m.get(k)) : null),
    /** @param {string} k @param {string} v */
    setItem: (k, v) => {
      setCalls += 1;
      if (throwQuota) throw Object.assign(new Error("Quota"), { name: "QuotaExceededError" });
      m.set(k, String(v));
    },
    /** @param {string} k */
    removeItem: (k) => m.delete(k)
  };
}

/** @param {number} idx @param {Record<string, unknown>} patch */
const skelPatch = (idx, patch) =>
  createDefaultSkeleton().map((pt, i) => (i === idx ? { ...pt, ...patch } : pt));

const BAD_FIELDS = {
  imageDataUrl: "data:image/svg+xml;base64,PHN2Zz4=",
  photoUrl: "javascript:alert(1)",
  bg: "url(https://evil.test/x)",
  photoPosition: "50% 50%; evil: 1"
};
/** @param {any} o */
const expectStripped = (o) =>
  expect([o.photoUrl, o.bg, o.photoPosition]).toEqual([undefined, undefined, undefined]);

/** @param {Record<string, unknown>} [extra] */
const mkPose = (extra = {}) => {
  const lm = createDefaultSkeleton();
  return /** @type {any} */ ({
    id: "preset-1",
    name: "Каталог",
    source: "preset",
    category: "fullbody",
    imageDataUrl: "data:image/png;base64,CAT",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    aspect: 0.75,
    landmarks: lm,
    autoLandmarks: lm,
    autoDetected: true,
    createdAt: 1000,
    ...extra
  });
};

describe("Slice 3: poseSanitizer URL, SVG, CSS & full catalog backgrounds", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

  it("preserves every real bg/accentBg from PRESETS, IDEA_PACKS, CUSTOM_PACK_ACCENT_BG & rgb(/)", () => {
    for (const okBg of [
      CUSTOM_PACK_ACCENT_BG,
      "rgb(255 255 255 / 0.12)",
      "hsl(220 30% 18% / 0.5)"
    ]) {
      expect(sanitizeCssBackground(okBg)).toBe(okBg);
    }
    for (const p of PRESET_DEFINITIONS) expect(sanitizeCssBackground(p.bg)).toBe(p.bg);
    for (const pack of IDEA_PACKS) {
      expect(sanitizeCssBackground(pack.accentBg)).toBe(pack.accentBg);
      for (const p of pack.poses) if (p.bg) expect(sanitizeCssBackground(p.bg)).toBe(p.bg);
    }
  });

  it("blocks CSS injections, comments, url(), quotes and invalid photoPosition", () => {
    const badBgs = [
      "url(https://attacker.example/exfil)",
      "linear-gradient(#111,#222); background: url(https://x.test/p)",
      "rgb(255 255 255 /* comment */ / 0.1)",
      "rgb(255 255 255 // comment)",
      "image-set(url(x.png) 1x)",
      "expression(alert(1))",
      "@import url(evil.css)",
      "var(--evil, url(https://evil.test))",
      "linear-gradient(#111, #222",
      '#111" onmouseover="alert(1)'
    ];
    for (const bad of badBgs) expect(sanitizeCssBackground(bad)).toBeUndefined();
    expect([sanitizeCssPhotoPosition("50% 20%"), sanitizeCssPhotoPosition("center 18%")]).toEqual([
      "50% 20%",
      "center 18%"
    ]);
    expect(sanitizeCssPhotoPosition("50% 50%; background: url(x)")).toBeUndefined();
    expect(sanitizeCssPhotoPosition("url(https://evil.test)")).toBeUndefined();
  });

  it("filters photoUrl/imageDataUrl across SVG, javascript:, html, http(s) and traversal", () => {
    expect([
      sanitizeImageDataUrl(""),
      sanitizeImageDataUrl(undefined),
      sanitizeImageDataUrl(null)
    ]).toEqual(["", "", ""]);
    expect(sanitizeImageDataUrl("data:image/png;base64,AA==")).toBe("data:image/png;base64,AA==");
    const webp = "data:image/webp;base64,UklGR";
    expect(sanitizeImageDataUrl(webp)).toBe(webp);
    for (const bad of [
      "data:image/svg+xml,<svg onload='alert(1)'/>",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "data:text/html,<script>alert(1)</script>",
      "javascript:alert(1)",
      "vbscript:msgbox(1)",
      "https://evil.example/a.png",
      "http://evil.example/a.jpg",
      "//evil.example/a.webp",
      "./assets/images/../../secret.jpg",
      "./assets/images/evil.svg"
    ]) {
      expect(sanitizeImageDataUrl(bad)).toBeNull();
      expect(sanitizePhotoUrl(bad)).toBeUndefined();
    }
    expect(sanitizePhotoUrl("./assets/images/pose-1.jpg")).toBe("./assets/images/pose-1.webp");
    expect(sanitizePhotoUrl("/assets/stand.jpg")).toBe("/assets/stand.jpg");
    expect(sanitizePhotoUrl("data:image/jpeg;base64,AAA")).toBe("data:image/jpeg;base64,AAA");
  });

  it("strips control/bidi chars, blocks prototype keys and bounds 2D/3D landmarks & timestamps", () => {
    expect(sanitizeUserText("\u0000\u0001\u202eПоза\u0007  тест\u2066", 32)).toBe("Поза тест");
    expect(sanitizeUserText("\u0000\u0001\u202e", 32)).toBe("");
    for (const k of ["__proto__", "constructor", "prototype"]) expect(sanitizeSafeId(k)).toBe("");
    expect(sanitizeSafeId("pose-ok-1")).toBe("pose-ok-1");
    expect([sanitizeTimestampMs(1e308, 100), sanitizeTimestampMs(-5, 100)]).toEqual([100, 100]);
    expect(sanitizeTimestampMs(1700000000000, 100)).toBe(1700000000000);

    const off = skelPatch(15, { x: -0.18, y: 1.25, z: -0.35 });
    expect(sanitizePoseLandmarks(off)?.[15]).toEqual(off[15]);
    expect(sanitizePoseLandmarks(skelPatch(0, { x: 1e308 }))).toBeNull();
    expect(sanitizePoseLandmarks(skelPatch(0, { z: Number.NaN }))).toBeNull();
    expect(sanitizePoseLandmarks(skelPatch(0, { x: 1e308 }), { isWorld: true })).toBeNull();
    const okW = createDefaultSkeleton().map(() => ({ x: -1.2, y: 2.4, z: -0.8, visibility: 1 }));
    expect(sanitizePoseLandmarks(okW, { isWorld: true })?.[0]).toEqual(okW[0]);
  });
});

describe("Slice 3: storageService, myPacks & poseTransfer hardening", () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

  it("blocks prototype keys in loadPresetFavoriteOverrides & reports quota errors on writes", () => {
    const store = mockStorage(false);
    vi.stubGlobal("localStorage", store);
    store.setItem(
      FAV_KEY,
      '{"__proto__":true,"constructor":true,"prototype":true,"stand-straight":false}'
    );
    const favs = loadPresetFavoriteOverrides();
    expect(Object.getPrototypeOf(favs)).toBeNull();
    expect(favs["stand-straight"]).toBe(false);
    expect([favs.toString, favs.constructor]).toEqual([undefined, undefined]);
    store.setItem(REF_KEY, "__proto__");
    expect(loadLastActiveReferenceId()).toBeNull();

    vi.stubGlobal("localStorage", mockStorage(true));
    const qErr = { ok: false, quotaExceeded: true };
    expect(saveSettings(/** @type {any} */ ({}))).toMatchObject(qErr);
    expect(saveLastActiveReferenceId("stand-straight")).toMatchObject(qErr);
    expect(savePresetFavoriteOverrides({ "stand-straight": true })).toMatchObject(qErr);
  });

  it("keeps lossless read-time .jpg->.webp migration without deleting sibling unparsed entries", () => {
    const store = mockStorage(false);
    vi.stubGlobal("localStorage", store);
    const lm = createDefaultSkeleton();
    const rawCals = JSON.stringify([
      {
        id: "ok-leg",
        title: "Легаси title",
        imageDataUrl: null,
        photoUrl: "./assets/images/pose-1.jpg",
        landmarks: lm
      },
      { id: "broken-sibling", name: "Битая", landmarks: [] }
    ]);
    store.setItem(CAL_KEY, rawCals);
    const calCalls = store.setCalls;
    const loaded = loadSavedCalibrations();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({
      name: "Легаси title",
      imageDataUrl: "",
      photoUrl: "./assets/images/pose-1.webp"
    });
    expect(store.setCalls).toBe(calCalls);
    expect(store.getItem(CAL_KEY)).toBe(rawCals);

    const rawPacks = JSON.stringify([
      {
        id: "custom-ok",
        source: "custom",
        title: "Сет",
        coverPhotoUrl: "./assets/images/pose-1.jpg",
        poses: [{ id: "p1", name: "Поза 1", photoUrl: "./assets/images/pose-1.jpg", landmarks: lm }]
      },
      { id: "dropped-pack", source: "custom", title: "Битый", poses: [] }
    ]);
    store.setItem(MY_PACKS_STORAGE_KEY, rawPacks);
    const packCalls = store.setCalls;
    expect(loadMyPacks()).toHaveLength(1);
    expect(store.setCalls).toBe(packCalls);
    expect(store.getItem(MY_PACKS_STORAGE_KEY)).toBe(rawPacks);
  });

  it("preserves worldLandmarks/source/category, hydrates minimal idea packs & sanitizes custom packs", () => {
    const lm = createDefaultSkeleton();
    const world = lm.map((p) => ({ ...p, x: 0.2, y: -0.4, z: -0.1 }));
    const parsed = parseMyPacksJson(
      JSON.stringify([
        { id: IDEA_PACKS[0].id, source: "idea", ideaPackId: IDEA_PACKS[0].id },
        {
          id: "pack-1",
          source: "custom",
          title: "Свой\u0000 сет",
          accentBg: "url(https://evil.test/bg.png)",
          coverPhotoUrl: "javascript:alert(1)",
          poses: [
            {
              ...BAD_FIELDS,
              id: "p1",
              name: "Поза\u202e 3D",
              source: "recorded",
              category: "portrait",
              landmarks: lm,
              worldLandmarks: world
            }
          ]
        }
      ])
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].poses).toHaveLength(IDEA_PACKS[0].poseCount);
    expect(parsed[1]).toMatchObject({ title: "Свой сет", accentBg: CUSTOM_PACK_ACCENT_BG });
    expect(parsed[1].coverPhotoUrl).toBeUndefined();
    expect(parsed[1].poses[0]).toMatchObject({
      source: "recorded",
      category: "portrait",
      imageDataUrl: ""
    });
    expectStripped(parsed[1].poses[0]);
    expect(parsed[1].poses[0].worldLandmarks?.[0]).toEqual(world[0]);
    expect(
      createCustomUserPack("Тест", [mkPose({ imageDataUrl: "javascript:alert(1)", photoUrl: "" })])
        .coverPhotoUrl
    ).toBeUndefined();
  });

  it("rejects explicitly corrupt landmarks instead of catalog[0] fallback & strips malicious fields", () => {
    const cat = [mkPose()];
    const imported = parseImportedPosesJson(
      JSON.stringify({
        app: "Pozy",
        poses: [
          { id: "bad-1", title: "Битый", landmarks: [{ x: Number.NaN, y: "bad" }] },
          { ...BAD_FIELDS, id: "good-1", title: "Ок\u0000 поза", landmarks: cat[0].landmarks }
        ]
      }),
      cat
    );
    expect(imported?.importedCount).toBe(1);
    expect(imported?.poses[0]).toMatchObject({ id: "good-1", name: "Ок поза", imageDataUrl: "" });
    expectStripped(imported?.poses[0]);

    const exported = JSON.parse(
      serializePosesCollection([mkPose(BAD_FIELDS)], { includeDataUrls: true })
    );
    expect(exported.poses[0].imageDataUrl).toBeUndefined();
    expectStripped(exported.poses[0]);
  });
});
