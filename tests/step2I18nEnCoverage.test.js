/* global document, window */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/core/constants.js";
import { getAllI18nEntries } from "../src/core/i18n.js";
import { getLocalizedPackDescription } from "../src/core/i18nCatalogEn.js";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { getMediaPipeStatusText } from "../src/services/mediapipeService.js";
import {
  addCapturedShot,
  clearActivePose,
  clearShots,
  getState,
  navigateTo,
  openCalibrationDraft,
  setActiveReference,
  updateSettings
} from "../src/state/store.js";
import { createAppSheetsWiring } from "../src/ui/appSheetsWiring.js";
import { syncDocumentLang } from "../src/ui/i18nDom.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createCalibrationScreen } from "../src/ui/screens/calibrationScreen.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { createIdeasScreen } from "../src/ui/screens/ideasScreen.js";
import { createPosesScreen } from "../src/ui/screens/posesScreen.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { createToastController } from "../src/ui/toastController.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const CYRILLIC_RE = /[А-Яа-яЁё]/;

/** @param {any} node @returns {string[]} */
function collectAllTextAndAria(node) {
  if (!node || node.hidden || node.style?.display === "none") return [];
  /** @type {string[]} */
  const out = [];
  if (typeof node._text === "string" && node._text.trim()) out.push(node._text.trim());
  for (const attr of ["aria-label", "title", "placeholder", "alt"]) {
    const val = node.getAttribute?.(attr) || (attr === "alt" ? node.alt : "");
    if (typeof val === "string" && val.trim()) out.push(val.trim());
  }
  for (const child of node.children || []) out.push(...collectAllTextAndAria(child));
  return out;
}

/** @param {any} root @param {string} label @param {ReadonlySet<string>} [allowedAutonyms] */
function expectZeroCyrillic(root, label, allowedAutonyms) {
  const texts = collectAllTextAndAria(root);
  const bad = texts.filter((s) => CYRILLIC_RE.test(s) && !allowedAutonyms?.has(s));
  expect(bad, `${label} leaked Cyrillic`).toEqual([]);
}

function setupEnDom() {
  installPosesMinimalDom();
  vi.stubGlobal(
    "Image",
    class MockImage {
      constructor() {
        this.src = "";
        this.naturalWidth = 600;
        this.naturalHeight = 800;
        this.complete = false;
      }
      addEventListener() {}
      removeEventListener() {}
    }
  );
  Object.assign(document, {
    documentElement: Object.assign(document.createElement("html"), { lang: "ru" })
  });
  Object.assign(window, {
    matchMedia: vi.fn(() => ({ matches: false })),
    cancelAnimationFrame: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    history: { replaceState: vi.fn() },
    location: { href: "https://pozy.app/" }
  });
  updateSettings({ lang: "EN" });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  updateSettings({ ...DEFAULT_SETTINGS });
  clearShots();
  clearActivePose();
  navigateTo("hub");
});

describe("Step 2 [4.5] — Cross-screen EN coverage (0 Cyrillic across all 6 screens & sheets)", () => {
  it("renders Settings, Poses, Ideas, Camera, Calibration & Gallery with 0 Cyrillic in EN", () => {
    setupEnDom();
    const screens = {
      hub: document.createElement("section"),
      ideas: document.createElement("section"),
      calibration: document.createElement("section"),
      camera: document.createElement("section"),
      gallery: document.createElement("section"),
      settings: document.createElement("section")
    };
    syncDocumentLang("EN", screens);
    for (const [id, sec] of Object.entries(screens)) {
      expect(sec.getAttribute("aria-label") || "", id).not.toMatch(CYRILLIC_RE);
    }

    const settingsView = createSettingsScreen(screens.settings, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onApplyCoating: vi.fn()
    });
    const posesView = createPosesScreen(screens.hub, {
      onOpenUploadPhoto: vi.fn(),
      onOpenPoseOptions: vi.fn(),
      onOpenMyPack: vi.fn(),
      onToast: vi.fn()
    });
    const ideasView = createIdeasScreen(screens.ideas, {
      onOpenPack: vi.fn(),
      onQuickAddPack: vi.fn(),
      onShootPack: vi.fn(),
      onOpenSurprise: vi.fn()
    });
    const cameraView = createCameraScreen(screens.camera, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn()
    });
    const calibView = createCalibrationScreen(screens.calibration, {
      onOpenShareQr: vi.fn(),
      onOpenUploadPhoto: vi.fn()
    });
    const galleryView = createGalleryScreen(screens.gallery, { onToast: vi.fn() });

    navigateTo("settings");
    settingsView.render(getState());
    expectZeroCyrillic(screens.settings, "Settings");

    navigateTo("hub");
    updateSettings({ lang: "RU" });
    posesView.render(getState());
    updateSettings({ lang: "EN" });
    posesView.render(getState());
    expectZeroCyrillic(screens.hub, "Poses");

    navigateTo("ideas");
    ideasView.render(getState());
    expectZeroCyrillic(screens.ideas, "Ideas");

    const ref = getState().presets[0];
    setActiveReference(ref);
    navigateTo("camera");
    cameraView.render(getState());
    expectZeroCyrillic(screens.camera, "Camera");

    openCalibrationDraft({
      ...ref,
      id: "draft-en-1",
      name: "My Pose 1",
      landmarks: createDefaultSkeleton()
    });
    calibView.render(getState());
    expectZeroCyrillic(screens.calibration, "Calibration");

    navigateTo("gallery");
    galleryView.render(getState());
    expectZeroCyrillic(screens.gallery, "Gallery empty");

    addCapturedShot({
      id: "shot-en-1",
      referenceId: ref.id,
      referenceName: ref.name,
      score: 79,
      imageUrl: "blob:shot-en-1",
      imageBlob: null,
      createdAt: Date.now(),
      trackingMode: "skeleton",
      refLandmarks: createDefaultSkeleton(),
      userLandmarks: createDefaultSkeleton(),
      breakdown: {
        version: 1,
        reasons: [{ reasonId: "left_arm_lower", category: "arms", jointIndex: 13, lossWeight: 20 }]
      }
    });
    galleryView.render(getState());
    expectZeroCyrillic(screens.gallery, "Gallery populated");

    settingsView.destroy();
    posesView.cleanup();
    ideasView.cleanup();
    cameraView.cleanup();
    calibView.cleanup();
    galleryView.cleanup();
  });

  it("renders all main BottomSheets, MistLoader, Toast & MediaPipe statuses with 0 Cyrillic in EN", () => {
    setupEnDom();
    const sheetEl = document.createElement("div");
    const preCropEl = document.createElement("div");
    const mistEl = document.createElement("div");
    const toastEl = document.createElement("div");

    const mist = createDeepEveningMistLoader(mistEl);
    const toast = createToastController(toastEl);
    const wiring = createAppSheetsWiring({
      sheetEl,
      preCropEl,
      mistLoader: mist,
      onBeforeOpenSheet: vi.fn(),
      onToast: (txt, opts) => toast.show(txt, opts)
    });

    const firstPack = IDEA_PACKS[0];
    const firstPose = firstPack.poses[0];
    const sheetCases = /** @type {const} */ ([
      ["privacy", {}],
      ["uiLang", {}],
      ["importPoses", {}],
      ["uploadPhoto", {}],
      ["ideaPack", { packId: firstPack.id }],
      ["ideaPoseDetail", { packId: firstPack.id, poseId: firstPose.id }],
      ["ideaSurprise", {}],
      ["poseQr", { poseId: firstPose.id, source: "ideas" }]
    ]);

    const uiLangAutonyms = new Set(["Русский"]);
    for (const [kind, payload] of sheetCases) {
      wiring.bottomSheet?.open(kind, /** @type {any} */ (payload));
      expectZeroCyrillic(sheetEl, `sheet:${kind}`, kind === "uiLang" ? uiLangAutonyms : undefined);
      wiring.bottomSheet?.close(false);
    }

    mist.start({ mode: "camera", onCancel: vi.fn() });
    expectZeroCyrillic(mistEl, "MistLoader");
    mist.destroy();

    toast.showCaptureToast({ mode: "manual", score: 88 });
    expectZeroCyrillic(toastEl, "Toast");

    for (const status of /** @type {const} */ (["loading", "gpu", "cpu", "error"])) {
      const msg = getMediaPipeStatusText(status, "EN");
      expect(msg).toBeTruthy();
      expect(msg).not.toMatch(CYRILLIC_RE);
    }

    const entries = getAllI18nEntries();
    expect(entries.length).toBeGreaterThan(200);
    for (const pack of IDEA_PACKS) {
      const descEn = getLocalizedPackDescription(pack, "EN");
      expect(descEn).toBeTruthy();
      expect(descEn).not.toMatch(CYRILLIC_RE);
    }
  });
});
