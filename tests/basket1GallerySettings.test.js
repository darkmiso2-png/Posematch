/* global document, window */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "../src/core/diagnosticsLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import * as audioFxMod from "../src/services/audioFx.js";
import * as audioFxV13 from "../src/services/audioFxV13.js";
import * as clipboardService from "../src/services/clipboardService.js";
import * as diagnosticsService from "../src/services/diagnosticsService.js";
import { Haptics } from "../src/services/hapticsService.js";
import { addCapturedShot, clearShots, getState, updateSettings } from "../src/state/store.js";
import { createToastController } from "../src/ui/toastController.js";
import { renderGalleryFilmstrip } from "../src/ui/screens/galleryFilmstripView.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { buildXraySkeletonSvg, resolveXrayViewBoxSize } from "../src/ui/screens/galleryXrayView.js";
import {
  downloadPosesJsonFile,
  revokePendingPosesExportUrl
} from "../src/ui/screens/settingsDataHelpers.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const { AudioFX } = audioFxMod;
/** @param {string} rel */
const readRepo = (rel) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
/** @param {any} node @param {(n: any) => boolean} pred @returns {any[]} */
const findAll = (node, pred) => [
  ...(pred(node) ? [node] : []),
  ...(node.children || []).flatMap((c) => findAll(c, pred))
];
/** @param {string} id @param {Partial<import("../src/core/types.js").CapturedShot>} [patch] */
const makeShot = (id, patch = {}) => ({
  id,
  referenceId: "pose-stand",
  referenceName: "Стоя прямо",
  imageUrl: `blob:https://pozy.local/${id}`,
  score: 84,
  userLandmarks: createDefaultSkeleton(),
  refLandmarks: createDefaultSkeleton(),
  createdAt: 1700000000000,
  ...patch
});
/** @param {string} id @param {string} name */
const makePose = (id, name) => {
  const skel = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id,
    name,
    source: "preset",
    category: "fullbody",
    framing: "full",
    framingLabel: "Полный рост",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    imageDataUrl: "",
    aspect: 0.75,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1700000000000
  });
};

function setupDom() {
  installPosesMinimalDom();
  const origCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = /** @type {any} */ (origCreate(tag));
    el.remove ||= () => {
      const kids = el.parentElement?.children;
      const i = Array.isArray(kids) ? kids.indexOf(el) : -1;
      if (i >= 0) kids.splice(i, 1);
      el.parentElement = null;
    };
    return el;
  });
  /** @type {Record<string, Function[]>} */
  const winListeners = {};
  const addWinListener = vi.fn((ev, fn) => (winListeners[ev] = winListeners[ev] || []).push(fn));
  Object.assign(/** @type {any} */ (window), {
    addEventListener: addWinListener,
    matchMedia: vi.fn(() => ({ matches: false })),
    location: { reload: vi.fn() }
  });
  /** @type {any} */ (document).body = document.createElement("body");
  return { root: document.createElement("section"), winListeners, addWinListener };
}

afterEach(() => {
  revokePendingPosesExportUrl();
  clearShots();
  updateSettings({ audioFxEnabled: true, coating: "opal" });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Basket 1 Gallery: X-Ray contain sync, 180ms hold, strip memoization, CSS & error audio", () => {
  it("computes xMidYMid meet viewBox, updates on img load (full + split), keeps aspect on dismiss & guards stale frames", () => {
    const { root } = setupDom();
    expect(resolveXrayViewBoxSize(0.75)).toEqual({ vw: 300, vh: 400 });
    expect(resolveXrayViewBoxSize(16 / 9)).toEqual({ vw: 711.1, vh: 400 });
    expect(resolveXrayViewBoxSize(9 / 16)).toEqual({ vw: 300, vh: 533.3 });
    const rawSvg = buildXraySkeletonSvg(createDefaultSkeleton(), "lock", null, -1, 1);
    expect(rawSvg.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    expect(rawSvg.getAttribute("viewBox")).toBe("0 0 400 400");

    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const shotWide = makeShot("b1-wide", {
      score: 82,
      breakdown: {
        version: 1,
        reasons: [
          { reasonId: "right_shoulder_high", category: "shoulders", jointIndex: 12, lossWeight: 38 }
        ]
      }
    });
    const shotTall = makeShot("b1-tall", { score: 90 });
    const base = { ...getState(), presets: [pose], shots: [shotWide, shotTall] };
    const stageSvgBox = () => root.querySelector(".gal-xray-skeleton svg")?.getAttribute("viewBox");
    const splitSvgBox = () =>
      root.querySelector(".gal-split-pane--shot")?.querySelector("svg")?.getAttribute("viewBox");

    screen.render({ ...base, selectedShotId: shotWide.id });
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton")).click();
    const wideImg = /** @type {any} */ (root.querySelector(".gal-photo-img"));
    expect(stageSvgBox()).toBe("0 0 300 400");
    Object.assign(wideImg, { complete: true, naturalWidth: 1920, naturalHeight: 1080 });
    wideImg.dispatchEvent({ type: "load" });
    expect(stageSvgBox()).toBe("0 0 711.1 400");

    // Tapping whisper in-place preserves cached 711.1x400 (never snaps back to 300x400)
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-xray-whisper")).click();
    expect(stageSvgBox()).toBe("0 0 711.1 400");

    // Cache keeps aspect across off -> pip -> split
    const btnCompare = /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-compare"));
    btnCompare.click();
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-ref-pip")).click();
    expect(splitSvgBox()).toBe("0 0 711.1 400");

    // 50/50 Split img load updates right pane & stale detached img load is ignored
    screen.render({ ...base, selectedShotId: shotTall.id });
    const splitImg = /** @type {any} */ (
      root.querySelector(".gal-split-pane--shot")?.querySelector("img")
    );
    Object.assign(splitImg, { complete: true, naturalWidth: 1080, naturalHeight: 1920 });
    splitImg.dispatchEvent({ type: "load" });
    expect(splitSvgBox()).toBe("0 0 300 533.3");

    Object.assign(wideImg, { isConnected: false, naturalWidth: 2000, naturalHeight: 1000 });
    wideImg.dispatchEvent({ type: "load" });
    expect(splitSvgBox()).toBe("0 0 300 533.3");

    // canKeepPhoto branch reads img.naturalWidth / img.naturalHeight directly
    btnCompare.click();
    const shotSq = makeShot("b1-sq", { score: 88 });
    screen.render({ ...base, shots: [shotSq], selectedShotId: shotSq.id });
    Object.assign(/** @type {any} */ (root.querySelector(".gal-photo-img")), {
      complete: true,
      naturalWidth: 1000,
      naturalHeight: 1000
    });
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton")).click();
    expect(stageSvgBox()).toBe("0 0 400 400");
    screen.cleanup();
  });

  it("delays Hold-to-X-Ray to 180ms with 0 audio/haptics on short tap and re-checks canXrayHold in timer", () => {
    vi.useFakeTimers();
    const { root } = setupDom();
    const startSpy = vi.spyOn(AudioFX, "xraySuedeStart").mockImplementation(() => {});
    const stopSpy = vi.spyOn(AudioFX, "xraySuedeStop").mockImplementation(() => {});
    const focusSpy = vi.spyOn(Haptics, "focusLock").mockImplementation(() => {});
    const screen = createGalleryScreen(root);
    const pose = makePose("pose-stand", "Стоя прямо");
    const shot = makeShot("h1", { score: 91 });
    screen.render({ ...getState(), presets: [pose], shots: [shot], selectedShotId: shot.id });

    const stage = /** @type {HTMLElement} */ (root.querySelector("#gal-stage"));
    /** @param {string} type @param {number} pointerId @param {number} clientX @returns {any} */
    const ptr = (type, pointerId, clientX) => ({ type, pointerId, pointerType: "touch", clientX });

    stage.dispatchEvent(ptr("pointerdown", 1, 100));
    vi.advanceTimersByTime(100);
    stage.dispatchEvent(ptr("pointerup", 1, 100));
    expect(stage.classList.contains("is-xray")).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();
    expect(stopSpy).not.toHaveBeenCalled();
    expect(focusSpy).not.toHaveBeenCalled();

    stage.dispatchEvent(ptr("pointerdown", 2, 100));
    expect(stage.classList.contains("is-xray")).toBe(false);
    vi.advanceTimersByTime(180);
    expect(stage.classList.contains("is-xray")).toBe(true);
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    stage.dispatchEvent(ptr("pointerup", 2, 100));
    expect(stopSpy).toHaveBeenCalledTimes(1);

    startSpy.mockClear();
    stage.dispatchEvent(ptr("pointerdown", 3, 100));
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-skeleton")).click();
    vi.advanceTimersByTime(180);
    expect(startSpy).not.toHaveBeenCalled();
    screen.cleanup();
  });

  it("memoizes .gal-strip in-place, keeps fresh sibling/onSelect state, recovers empty remount & uses manual scrollTo", () => {
    setupDom();
    const strip = document.createElement("div");
    const replaceSpy = vi.spyOn(strip, "replaceChildren");
    const scrollTo = vi.fn();
    Object.assign(/** @type {any} */ (strip), {
      scrollTo,
      scrollLeft: 0,
      scrollWidth: 600,
      clientWidth: 200,
      getBoundingClientRect: () => ({ left: 0, right: 200, width: 200 })
    });

    const pose = makePose("pose-stand", "Стоя прямо");
    const g1 = makeShot("g-1", { burstGroupId: "grp", burstIndex: 1, score: 78 });
    const g2 = makeShot("g-2", { burstGroupId: "grp", burstIndex: 2, score: 94 });
    const solo = makeShot("solo", { score: 86 });
    const onSelect1 = vi.fn();
    const onSelect2 = vi.fn();
    const tickSpy = vi.spyOn(AudioFX, "playTick").mockImplementation(() => {});

    const stripArgs = (activeId, bestId, onSelect) => ({
      shots: [g1, g2, solo],
      activeId,
      presets: [pose],
      savedCalibrations: [],
      bestShotIds: new Set([bestId]),
      onSelect
    });

    renderGalleryFilmstrip(strip, stripArgs(solo.id, g2.id, onSelect1));
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    const btn1 = /** @type {any} */ (strip.querySelectorAll(".gal-thumb")[0]);
    const img1 = btn1.querySelector("img");
    btn1.getBoundingClientRect = () => ({ left: 260, right: 316, width: 56 });

    renderGalleryFilmstrip(strip, stripArgs(g1.id, g1.id, onSelect2));
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(strip.querySelectorAll(".gal-thumb")[0]).toBe(btn1);
    expect(strip.querySelectorAll(".gal-thumb")[0].querySelector("img")).toBe(img1);
    expect(btn1.classList.contains("is-active")).toBe(true);
    expect(btn1.querySelector(".gal-thumb-best")).not.toBeNull();
    expect(scrollTo).toHaveBeenCalledWith({ left: 188, behavior: "smooth" });

    /** @type {HTMLButtonElement} */ (strip.querySelectorAll(".gal-thumb")[1]).click();
    expect(tickSpy).toHaveBeenCalledWith(1.06);
    expect(onSelect1).not.toHaveBeenCalled();
    expect(onSelect2).toHaveBeenCalledWith(g2.id, { isBurstSiblingSwitch: true });

    /** @type {any} */ (strip).scrollTo = undefined;
    strip.replaceChildren();
    replaceSpy.mockClear();
    renderGalleryFilmstrip(strip, stripArgs(g1.id, g1.id, onSelect2));
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(strip.scrollLeft).toBe(188);
    expect(strip.querySelectorAll(".gal-thumb")).toHaveLength(3);
    expect(readRepo("src/ui/screens/galleryFilmstripView.js")).not.toContain("scrollIntoView");
  });

  it("plays error audio on download failure and enforces Gallery CSS contracts (44px close, hover media, lock-only emerald)", () => {
    const { root } = setupDom();
    const errSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    const onToast = vi.fn();
    const screen = createGalleryScreen(root, { onToast });
    const broken = makeShot("broken", { imageUrl: "", imageDataUrl: "" });
    screen.render({
      ...getState(),
      presets: [makePose("pose-stand", "Стоя прямо")],
      shots: [broken],
      selectedShotId: broken.id
    });
    /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-download")).click();
    expect(errSpy).toHaveBeenCalledWith(true);
    expect(hapticSpy).toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledWith("Нет корректного изображения для скачивания", {
      tone: "error"
    });
    screen.cleanup();

    const waveCss = readRepo("styles/galleryWaveB.css");
    expect(waveCss).not.toContain(".gal-xray-card");
    expect(waveCss).toMatch(/@media\s*\(hover:\s*hover\)\s*\{\s*\.gal-xray-whisper:hover/s);
    expect(waveCss).toMatch(/@media\s*\(hover:\s*hover\)\s*\{\s*\.gal-best-inline:hover/s);
    expect(readRepo("styles/galleryStage.css")).toMatch(
      /@media\s*\(hover:\s*hover\)\s*\{\s*\.gal-del-btn:hover/s
    );

    const xrayCss = readRepo("styles/galleryXray.css");
    expect(xrayCss.trimEnd().split("\n").length).toBeLessThanOrEqual(350);
    const emeraldBlocks = xrayCss.match(/[^{}]+\{[^}]*(?:#34d399|52,\s*211,\s*153)[^}]*\}/gi) || [];
    expect(emeraldBlocks).toHaveLength(5);
    emeraldBlocks.forEach((b) => expect(b).toContain('[data-xray-tier="lock"]'));
  });

  it("synchronously dismisses stale Undo toast on 2nd delete, cleanup, pagehide & re-entrant onBindDismiss", () => {
    vi.useFakeTimers();
    const { root, winListeners } = setupDom();
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: vi.fn(), revokeObjectURL });
    const toastHost = document.createElement("div");
    const toast = createToastController(toastHost);
    const screen = createGalleryScreen(root, { onToast: (t, o) => toast.show(t, o) });
    const pose = makePose("pose-stand", "Стоя прямо");
    const [s1, s2, s3, s4] = [makeShot("u-1"), makeShot("u-2"), makeShot("u-3"), makeShot("u-4")];
    [s1, s2, s3, s4].forEach(addCapturedShot);
    const syncRender = () => screen.render({ ...getState(), presets: [pose] });
    const clickDel = () =>
      /** @type {HTMLButtonElement} */ (root.querySelector("#gal-btn-delete")).click();
    syncRender();

    clickDel();
    vi.advanceTimersByTime(170);
    syncRender();
    expect([toast.isVisible(), toastHost.classList.contains("is-interactive")]).toEqual([
      true,
      true
    ]);

    clickDel();
    expect(revokeObjectURL).toHaveBeenCalledWith(s4.imageUrl);
    expect([toast.isVisible(), toastHost.classList.contains("is-interactive")]).toEqual([
      false,
      false
    ]);

    vi.advanceTimersByTime(170);
    syncRender();
    expect(toast.isVisible()).toBe(true);
    screen.cleanup();
    expect(revokeObjectURL).toHaveBeenCalledWith(s3.imageUrl);
    expect(toast.isVisible()).toBe(false);

    syncRender();
    clickDel();
    vi.advanceTimersByTime(170);
    syncRender();
    expect(toast.isVisible()).toBe(true);
    winListeners.pagehide[winListeners.pagehide.length - 1]();
    expect(revokeObjectURL).toHaveBeenCalledWith(s2.imageUrl);
    expect(toast.isVisible()).toBe(false);

    syncRender();
    clickDel();
    vi.advanceTimersByTime(170);
    syncRender();
    toast.show("Снимок сохранён", { star: true });
    screen.cleanup();
    expect(revokeObjectURL).toHaveBeenCalledWith(s1.imageUrl);
    expect(toast.isVisible()).toBe(true);
    toast.dismiss();

    expect(
      toast.show("Кадр удалён", {
        action: { label: "Отменить", onClick: vi.fn(), onBindDismiss: (d) => d() }
      })
    ).toBe(false);
    expect(toast.isVisible()).toBe(false);
    toast.destroy();
  });
});

describe("Basket 1 Settings: deferred export revoke, blink lifecycle, v1.3, 400ms reload & audio", () => {
  it("defers URL.revokeObjectURL 60s, revokes prior export immediately & binds unload once", () => {
    vi.useFakeTimers();
    const { winListeners, addWinListener } = setupDom();
    let seq = 0;
    const createObjectURL = vi.fn(() => `blob:export-${++seq}`);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    expect(downloadPosesJsonFile([])).toBe(true);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(addWinListener).toHaveBeenCalledTimes(2);

    expect(downloadPosesJsonFile([])).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-1");
    expect(addWinListener).toHaveBeenCalledTimes(2);

    winListeners.pagehide[0]();
    expect(revokeObjectURL).toHaveBeenLastCalledWith("blob:export-2");
  });

  it("enforces Pozy v1.3, 0 voices on mute, no 5th-tap kalimba clash, cleanup vs destroy & error audio", async () => {
    vi.useFakeTimers();
    const { root } = setupDom();
    const kalimbaSpy = vi.spyOn(audioFxMod, "playKalimbaNote").mockImplementation(() => {});
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});
    const dismissSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const toggleSpy = vi.spyOn(AudioFX, "toggleSwitch").mockImplementation(() => {});
    const errSpy = vi.spyOn(audioFxV13, "playErrorThud").mockImplementation(() => {});
    const hapticSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    vi.spyOn(clipboardService, "copyTextSafe").mockResolvedValue(false);
    const resetCacheSpy = vi
      .spyOn(diagnosticsService, "resetServiceWorkerCache")
      .mockResolvedValue({ ok: false, clearedCaches: 0, unregisteredWorkers: 0 });

    const onToast = vi.fn();
    const onReload = vi.fn();
    const screen = createSettingsScreen(root, {
      onOpenPrivacySheet: vi.fn(),
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onToast,
      onReload
    });
    screen.render({ ...getState(), currentScreen: "settings" });

    expect(APP_VERSION).toBe("Pozy v1.3");
    const aboutCard = findAll(root, (n) => n.className?.includes("pozy-settings-card"))[0];
    expect(aboutCard.getAttribute("aria-label")).toContain("Pozy v1.3");

    for (let i = 0; i < 4; i += 1) aboutCard.click();
    expect(kalimbaSpy).toHaveBeenCalledTimes(4);
    aboutCard.click();
    expect(kalimbaSpy).toHaveBeenCalledTimes(4);
    expect(dropletSpy).toHaveBeenCalledWith(true);
    for (let i = 0; i < 5; i += 1) aboutCard.click();
    expect(kalimbaSpy).toHaveBeenCalledTimes(8);
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(onToast).not.toHaveBeenCalled();

    findAll(root, (n) => n.dataset?.settingKey === "audioFxEnabled")[0].click();
    expect(toggleSpy).toHaveBeenCalledWith(false, false);

    findAll(root, (n) => n.dataset?.action === "copy-diagnostics")[0].click();
    await vi.advanceTimersByTimeAsync(0);
    expect(errSpy).toHaveBeenCalledWith(false);
    expect(hapticSpy).toHaveBeenCalled();

    errSpy.mockClear();
    const resetBtn = findAll(root, (n) => n.dataset?.action === "reset-sw-cache")[0];
    const confirmResetBtn = findAll(root, (n) => n.dataset?.action === "cache-reset-confirm")[0];
    resetBtn.click();
    confirmResetBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(errSpy).toHaveBeenCalledWith(false);
    resetBtn.click();
    expect(resetCacheSpy).toHaveBeenCalledTimes(1);
    screen.cleanup();
    await vi.advanceTimersByTimeAsync(400);
    expect(onReload).toHaveBeenCalledTimes(1);

    onReload.mockClear();
    screen.setActive(true);
    resetBtn.click();
    confirmResetBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    screen.destroy();
    await vi.advanceTimersByTimeAsync(500);
    expect(onReload).not.toHaveBeenCalled();
  });
});
