/* global document, window */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CUSTOM_POSE_TITLE_MAX_LENGTH, TOTAL_LANDMARKS } from "../src/core/constants.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import {
  base64UrlToBytes,
  buildPoseShareUrl,
  bytesToBase64Url,
  decodePoseFromQrPayload,
  encodePoseToQrPayload,
  extractPosePayloadFromUrl,
  stripPoseParamFromUrl
} from "../src/core/poseQrCodec.js";
import * as clipboardService from "../src/services/clipboardService.js";
import {
  deleteCustomPose,
  getState,
  importSharedPose,
  updateSettings
} from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { handleStartupQrPoseImport, registerPoseQrSheetView } from "../src/ui/poseQrSheetView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

/** @param {Partial<import("../src/core/types.js").PoseReference>} [overrides] */
function makePose(overrides = {}) {
  const landmarks = createDefaultSkeleton().map((pt, i) => ({
    x: Number(((0.12 + i * 0.023) % 0.95).toFixed(4)),
    y: Number(((0.08 + i * 0.027) % 0.96).toFixed(4)),
    z: 0,
    visibility: i % 5 === 0 ? 0 : Number((0.4 + (i % 6) * 0.1).toFixed(3))
  }));
  return {
    id: "pose-test-1",
    name: "Портрет у окна",
    source: /** @type {const} */ ("custom"),
    category: /** @type {const} */ ("portrait"),
    framing: /** @type {const} */ ("waist"),
    framingLabel: "По пояс",
    favorite: false,
    isCustom: true,
    imageDataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/FAKE_PHOTO_DATA",
    photoUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/FAKE_PHOTO_DATA",
    aspect: 0.75,
    landmarks,
    autoLandmarks: landmarks,
    autoDetected: true,
    createdAt: 1000,
    ...overrides
  };
}

describe("4.1 poseQrCodec: binary v1 codec & URL helpers", () => {
  it("выполняет round-trip 33 точек с точностью < 0.002 и не передаёт фото", () => {
    const src = makePose();
    const payload = encodePoseToQrPayload(src, { mirrored: true });
    expect(payload.startsWith("v1.")).toBe(true);
    expect(payload.length).toBeLessThanOrEqual(450);
    expect(payload).not.toContain("FAKE_PHOTO");

    const url = buildPoseShareUrl(src, "https://pozy.app/index.html", { mirrored: true });
    expect(url).toContain("#pose=v1.");
    expect(url).not.toContain("data:image");

    const extracted = extractPosePayloadFromUrl(url);
    expect(extracted).toBe(payload);

    const res = decodePoseFromQrPayload(extracted);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.mirrored).toBe(true);
    expect(res.pose.name).toBe("Портрет у окна");
    expect(res.pose.framing).toBe("waist");
    expect(res.pose.imageDataUrl).toBe("");
    expect(res.pose.photoUrl).toBeUndefined();
    expect(res.pose.landmarks).toHaveLength(TOTAL_LANDMARKS);

    for (let i = 0; i < TOTAL_LANDMARKS; i += 1) {
      const a = src.landmarks[i];
      const b = res.pose.landmarks[i];
      expect(Math.abs(a.x - b.x)).toBeLessThan(0.002);
      expect(Math.abs(a.y - b.y)).toBeLessThan(0.002);
      expect(Math.abs((a.visibility ?? 1) - (b.visibility ?? 1))).toBeLessThan(0.002);
    }
  });

  it("обрезает слишком длинное кириллическое имя до CUSTOM_POSE_TITLE_MAX_LENGTH (<= 255 байт)", () => {
    const longName = "Оченьдлинноеназваниепозынакириллице".repeat(3);
    const payload = encodePoseToQrPayload(makePose({ name: longName, framing: "closeup" }));
    const res = decodePoseFromQrPayload(payload);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.pose.name.length).toBe(CUSTOM_POSE_TITLE_MAX_LENGTH);
    expect(res.pose.framing).toBe("closeup");
  });

  it("отклоняет битые, усечённые и невалидные payload без выброса исключений", () => {
    const valid = encodePoseToQrPayload(makePose());
    const validBytes = base64UrlToBytes(valid.slice(3));
    expect(validBytes).not.toBeNull();
    if (!validBytes) return;

    expect(decodePoseFromQrPayload("").ok).toBe(false);
    expect(decodePoseFromQrPayload(null).ok).toBe(false);
    expect(decodePoseFromQrPayload("v2." + valid.slice(3)).ok).toBe(false);
    expect(decodePoseFromQrPayload("v1.@@@not-base64@@@").ok).toBe(false);
    expect(decodePoseFromQrPayload(valid.slice(0, 40)).ok).toBe(false);

    const badVer = new Uint8Array(validBytes);
    badVer[0] = 2;
    expect(decodePoseFromQrPayload(`v1.${bytesToBase64Url(badVer)}`).ok).toBe(false);

    const badFraming = new Uint8Array(validBytes);
    badFraming[1] = 3;
    expect(decodePoseFromQrPayload(`v1.${bytesToBase64Url(badFraming)}`).ok).toBe(false);

    const badFlags = new Uint8Array(validBytes);
    badFlags[1] = 0x80;
    expect(decodePoseFromQrPayload(`v1.${bytesToBase64Url(badFlags)}`).ok).toBe(false);

    const extra = new Uint8Array(validBytes.length + 2);
    extra.set(validBytes);
    expect(decodePoseFromQrPayload(`v1.${bytesToBase64Url(extra)}`).ok).toBe(false);
  });

  it("корректно извлекает и очищает параметр pose из #hash и ?search", () => {
    const urlHash = "https://pozy.app/?foo=1#pose=v1.abc";
    expect(extractPosePayloadFromUrl(urlHash)).toBe("v1.abc");
    expect(stripPoseParamFromUrl(urlHash)).toBe("https://pozy.app/?foo=1");

    const urlQuery = "https://pozy.app/?pose=v1.xyz&keep=2";
    expect(extractPosePayloadFromUrl(urlQuery)).toBe("v1.xyz");
    expect(stripPoseParamFromUrl(urlQuery)).toBe("https://pozy.app/?keep=2");

    expect(extractPosePayloadFromUrl("#pose=v1.short")).toBe("v1.short");
    expect(extractPosePayloadFromUrl("https://pozy.app/")).toBeNull();
  });
});

describe("4.1 startup import & poseQr sheet (jsdom-compatible)", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    updateSettings({ mirrorRef: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("импортирует валидную позу при старте, очищает URL через replaceState и обрабатывает битую ссылку", () => {
    const shareUrl = buildPoseShareUrl(makePose({ name: "Из QR" }), "https://pozy.app/", {
      mirrored: true
    });
    const replaceUrl = vi.fn();
    const onToast = vi.fn();

    const res = handleStartupQrPoseImport({
      locationHref: shareUrl,
      replaceUrl,
      importSharedPose,
      setMirrorRef: (m) => updateSettings({ mirrorRef: m }),
      onToast
    });

    expect(res.handled).toBe(true);
    expect(res.ok).toBe(true);
    expect(replaceUrl).toHaveBeenCalledWith("https://pozy.app/");
    expect(onToast).toHaveBeenCalledWith("Поза добавлена", { star: true });
    expect(getState().currentScreen).toBe("hub");
    expect(getState().settings.mirrorRef).toBe(true);
    expect(getState().savedCalibrations.some((p) => p.id === res.poseId)).toBe(true);

    if (res.poseId) deleteCustomPose(res.poseId);

    const badReplace = vi.fn();
    const badToast = vi.fn();
    const badRes = handleStartupQrPoseImport({
      locationHref: "https://pozy.app/#pose=v1.broken!!!",
      replaceUrl: badReplace,
      importSharedPose,
      onToast: badToast
    });
    expect(badRes.handled).toBe(true);
    expect(badRes.ok).toBe(false);
    expect(badReplace).toHaveBeenCalledWith("https://pozy.app/");
    expect(badToast).toHaveBeenCalledWith(expect.any(String), { tone: "error" });
  });

  it("рендерит шторку poseQr для встроенного пресета и копирует ссылку с одним тостом", async () => {
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(true);
    const sheetEl = document.createElement("div");
    const onToast = vi.fn();
    const sheet = createBottomSheetController({
      container: sheetEl,
      getUiLang: () => "RU",
      onSelectUiLang: vi.fn(),
      onImportPosesJson: () => true
    });
    registerPoseQrSheetView(sheet, {
      getState,
      getShareBaseUrl: () => "https://pozy.app/",
      onToast
    });

    const preset = getState().presets[0];
    expect(sheet.open("poseQr", { poseId: preset.id })).toBe(true);
    expect(sheetEl.querySelector(".pose-qr-card svg.pose-qr-svg")).not.toBeNull();
    expect(sheetEl.querySelector(".pose-qr-note")?.textContent).toContain(
      "Только скелет — без фото"
    );
    expect(typeof window).toBe("object");

    const copyBtn = /** @type {HTMLButtonElement} */ (sheetEl.querySelector(".pose-qr-copy-btn"));
    copyBtn.click();
    await vi.waitFor(() =>
      expect(onToast).toHaveBeenCalledWith("Ссылка скопирована", { star: true })
    );
    expect(sheet.isOpen()).toBe(false);
    sheet.destroy();
  });
});
