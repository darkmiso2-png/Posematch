/* global document, URL */
import { afterEach, describe, expect, it, vi } from "vitest";
import * as xrayGeo from "../src/core/galleryXrayGeometryLogic.js";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import * as ideasLogic from "../src/core/ideasScreenLogic.js";
import { PACK_PHOTO_CALIBRATIONS } from "../src/core/packPhotoCalibrations.js";
import { applyFavoriteOverrides } from "../src/core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { PRECACHE_URLS } from "../src/core/pwaPrecacheList.js";
import * as trackLogic from "../src/core/trackingModeLogic.js";
import { WELCOME_AUDIO_POSE } from "../src/core/welcomeContentData.js";
import { createFaceImageService } from "../src/services/faceImageService.js";
import { runImportPoseCascade } from "../src/services/importPoseCascadeService.js";
import { createMediapipeImageService } from "../src/services/mediapipeImageService.js";
import * as mpSvc from "../src/services/mediapipeService.js";
import * as store from "../src/state/store.js";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { createImportFlowController } from "../src/ui/importFlowController.js";
import { createDeepEveningMistLoader } from "../src/ui/mistLoader.js";
import { createGalleryScreen } from "../src/ui/screens/galleryScreen.js";
import { buildXraySkeletonSvg } from "../src/ui/screens/galleryXrayView.js";
import { renderMyPacksShelf } from "../src/ui/screens/posesMyPacksShelf.js";
import { createToastController } from "../src/ui/toastController.js";
import {
  clickEl,
  deferred,
  flushTicks,
  makeShot,
  readRel,
  setupWave1Dom as setupDom
} from "./wave1AuditTestHelpers.js";

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  PoseLandmarker: { createFromOptions: vi.fn() },
  FaceLandmarker: { createFromOptions: vi.fn() }
}));

afterEach(() => {
  store.clearShots();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wave 1 Audit Polish — Frozen Acceptance Cases (AC-101..AC-112)", () => {
  it("AC-101: X-Ray contain & xMidYMid meet with 4:3 viewBox keeping joint #11 in bounds", () => {
    setupDom();
    const vb43 = xrayGeo.resolveXrayViewBoxSize(4 / 3);
    const vb916 = xrayGeo.resolveXrayViewBoxSize(9 / 16);
    expect(vb43.vw / vb43.vh).toBeCloseTo(4 / 3, 3);
    expect(vb43).toEqual({ vw: 533.3, vh: 400 });
    expect(vb916.vw / vb916.vh).toBeCloseTo(9 / 16, 3);
    expect(vb916).toEqual({ vw: 300, vh: 533.3 });
    expect(xrayGeo.resolveXrayViewBoxSize(Number.NaN)).toEqual({ vw: 300, vh: 400 });

    const lms = createDefaultSkeleton();
    lms[11] = { x: 0.12, y: 0.3, z: 0, visibility: 0.99 };
    const m11 = xrayGeo.mapNormalizedPointToXray(lms[11], vb43);
    expect(m11.x >= 0 && m11.x <= vb43.vw && m11.y >= 0 && m11.y <= vb43.vh).toBe(true);

    const reasons = [
      {
        reasonId: /** @type {const} */ ("left_shoulder_high"),
        category: /** @type {const} */ ("shoulders"),
        jointIndex: 11,
        lossWeight: 40
      }
    ];
    const svg = buildXraySkeletonSvg(lms, "hint", reasons, 0, 4 / 3);
    expect(svg.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    const c11 = svg.querySelector('circle[data-joint-idx="11"]');
    const [cx, cy] = [Number(c11?.getAttribute("cx")), Number(c11?.getAttribute("cy"))];
    expect(cx >= 0 && cx <= vb43.vw && cy >= 0 && cy <= vb43.vh).toBe(true);
    const photoBlk = readRel("styles/galleryStage.css").match(/\.gal-photo-img\s*\{[^}]*\}/)?.[0];
    expect(photoBlk).toMatch(/object-fit:\s*contain/);
    expect(photoBlk).not.toMatch(/object-fit:\s*cover/);
  });

  it("AC-102: mediapipeImageService 7000ms timeout resets slot and closes late instance safely", async () => {
    vi.useFakeTimers();
    const lateDef = deferred();
    const lateInst = { detect: vi.fn(), close: vi.fn() };
    const freshInst = {
      detect: vi.fn(() => ({ landmarks: [createDefaultSkeleton()] })),
      close: vi.fn()
    };
    const enqueueOp = vi.fn((fn) => Promise.resolve(fn()));
    let calls = 0;
    const svc = createMediapipeImageService({
      videoState: /** @type {any} */ ({ enqueueOp, isBusy: () => true, restoreVideoMode: vi.fn() }),
      getVideoLandmarker: () => null,
      getVisionFileset: () => Promise.resolve(/** @type {any} */ ({})),
      createLandmarkerWithDelegateFallback: () =>
        ++calls === 1
          ? /** @type {any} */ (lateDef.promise)
          : Promise.resolve(/** @type {any} */ ({ instance: freshInst, delegate: "gpu" })),
      attachWorldLandmarks: (p) => p,
      getWorldLandmarksForPose: () => null
    });
    const img = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 600 });
    const onTimeout = vi.fn();
    const p1 = svc.detectPoseOnImage(
      img,
      /** @type {any} */ ({ forceHeavy: true, enableFlipTta: false, onTimeout })
    );
    await vi.advanceTimersByTimeAsync(6999);
    expect(onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await p1).toBeNull();
    expect(onTimeout).toHaveBeenCalledTimes(1);

    lateDef.resolve({ instance: lateInst, delegate: "gpu" });
    await flushTicks();
    expect(enqueueOp).toHaveBeenCalled();
    expect(lateInst.close).toHaveBeenCalledTimes(1);

    const p2 = await svc.detectPoseOnImage(img, { forceHeavy: true, enableFlipTta: false });
    expect(Array.isArray(p2)).toBe(true);
    expect(freshInst.detect).toHaveBeenCalled();
    expect(lateInst.detect).not.toHaveBeenCalled();
  });

  it("AC-103: faceImageService 7000ms timeout + closeSafe and cascade skips Face/mp_loading after Heavy timeout", async () => {
    vi.useFakeTimers();
    const lateDef = deferred();
    const lateFace = { detect: vi.fn(), close: vi.fn() };
    const enqueueOp = vi.fn((fn) => Promise.resolve(fn()));
    const faceSvc = createFaceImageService({
      getVisionFileset: () => Promise.resolve(/** @type {any} */ ({})),
      createFromOptions: () => /** @type {any} */ (lateDef.promise),
      isQueueBusy: () => true,
      enqueueOp
    });
    const img = /** @type {any} */ ({ naturalWidth: 400, naturalHeight: 600 });
    const fp = faceSvc.detectFaceOnImage(img);
    await vi.advanceTimersByTimeAsync(7000);
    expect(await fp).toMatchObject({ found: false, faceData: null });
    lateDef.resolve(lateFace);
    await flushTicks();
    expect(enqueueOp).toHaveBeenCalled();
    expect(lateFace.close).toHaveBeenCalledTimes(1);

    const faceSpy = vi.fn().mockResolvedValue({ found: false, faceData: null, blendshapes: null });
    const timedOutPose = async (_i, opts) => (opts?.onTimeout?.(), null);
    const res1 = await runImportPoseCascade(
      img,
      /** @type {any} */ ({
        aspect: 0.75,
        isMpLoading: () => true,
        detectPoseOnImage: timedOutPose,
        detectFaceOnImage: faceSpy
      })
    );
    expect(res1).toEqual({ kind: "no_human_detected", detected: false });
    expect(faceSpy).not.toHaveBeenCalled();
    const res2 = await runImportPoseCascade(
      img,
      /** @type {any} */ ({
        aspect: 0.75,
        isStale: () => true,
        isMpLoading: () => true,
        detectPoseOnImage: timedOutPose,
        detectFaceOnImage: faceSpy
      })
    );
    expect(res2).toEqual({ kind: "stale" });
    expect(faceSpy).not.toHaveBeenCalled();
  });

  it("AC-104: MistLoader cancel button & Escape abort photo scan, reset preCrop busy, and remove keydown listener", async () => {
    const env = setupDom();
    const mistHost = document.createElement("div");
    const loader = createDeepEveningMistLoader(mistHost);
    const onCancel1 = vi.fn();
    loader.start({
      mode: "photo",
      text: "Ищу позу...",
      playAppearSound: false,
      onCancel: onCancel1
    });
    const btn = /** @type {HTMLButtonElement | null} */ (
      mistHost.querySelector(".mist-cancel-btn")
    );
    expect(btn?.hidden).toBe(false);
    btn?.click();
    expect(loader.isActive()).toBe(false);
    expect(onCancel1).toHaveBeenCalledTimes(1);

    const onCancel2 = vi.fn();
    loader.start({
      mode: "photo",
      text: "Ищу позу...",
      playAppearSound: false,
      onCancel: onCancel2
    });
    env.dispatchWin("keydown", { key: "Escape", preventDefault: vi.fn() });
    expect(loader.isActive()).toBe(false);
    expect(onCancel2).toHaveBeenCalledTimes(1);

    const preHost = document.createElement("div");
    const pending = deferred();
    vi.spyOn(mpSvc, "detectPoseOnImage").mockImplementation(
      () => /** @type {any} */ (pending.promise)
    );
    const openCal = vi.fn();
    const flow = createImportFlowController({
      preCropContainer: preHost,
      getState: () => createInitialState(),
      importPosesCollection: () => ({ ok: false, error: "noop" }),
      openCalibrationDraft: openCal,
      saveImportedPoseBatch: () => ({ ok: true, savedCount: 0, poses: [] }),
      setHubFilter: vi.fn(),
      setHubFavOnly: vi.fn(),
      navigateTo: vi.fn(),
      closeSheet: vi.fn(),
      openSheet: vi.fn(() => true),
      mistLoader: loader
    });
    await flow.openPreCrop({
      img: /** @type {any} */ ({ naturalWidth: 600, naturalHeight: 800 }),
      dataUrl: "data:image/webp;base64,AA==",
      width: 600,
      height: 800,
      aspect: 0.75
    });
    const cta = /** @type {HTMLButtonElement | null} */ (preHost.querySelector("#precrop-cta"));
    cta?.click();
    expect(loader.isActive() && Boolean(cta?.disabled)).toBe(true);
    clickEl(mistHost, ".mist-cancel-btn");
    expect(loader.isActive()).toBe(false);
    expect(cta?.disabled).toBe(false);
    pending.resolve(createDefaultSkeleton());
    await flushTicks();
    expect(openCal).not.toHaveBeenCalled();

    loader.destroy();
    expect(env.remWin).toHaveBeenCalledWith("keydown", expect.any(Function));
    env.dispatchWin("keydown", { key: "Escape", preventDefault: vi.fn() });
    expect(onCancel2).toHaveBeenCalledTimes(1);
    flow.cleanup();
  });

  it("AC-105: galleryDeleteUndo defers revoke 4500ms with Undo, handles sole/second/cleanup/onToast=false, 44px bar", async () => {
    vi.useFakeTimers();
    setupDom();
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const toastEl = document.createElement("div");
    const toast = createToastController(toastEl);
    const root = document.createElement("section");
    const screen = createGalleryScreen(root, { onToast: (t, o) => toast.show(t, o) });
    const unsub = store.subscribe((st) => screen.render(st));

    store.addCapturedShot(makeShot("u1"));
    clickEl(root, ".gal-del-btn");
    await vi.advanceTimersByTimeAsync(170);
    expect(store.getState().shots).toHaveLength(0);
    expect(revokeSpy).toHaveBeenCalledTimes(0);
    const undoBtn = /** @type {HTMLButtonElement | null} */ (
      toastEl.querySelector(".toast-action-btn")
    );
    expect(undoBtn?.hidden).toBe(false);
    expect(undoBtn?.textContent).toBe("Отменить");
    undoBtn?.click();
    expect(store.getState().shots.map((s) => s.id)).toEqual(["u1"]);
    expect(revokeSpy).toHaveBeenCalledTimes(0);

    clickEl(root, ".gal-del-btn");
    await vi.advanceTimersByTimeAsync(170 + 4500);
    expect(revokeSpy).toHaveBeenCalledTimes(1);

    store.addCapturedShot(makeShot("u2"));
    store.addCapturedShot(makeShot("u3"));
    store.selectShot("u2");
    clickEl(root, ".gal-del-btn");
    await vi.advanceTimersByTimeAsync(170);
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    clickEl(root, ".gal-del-btn");
    await vi.advanceTimersByTimeAsync(170);
    expect(revokeSpy).toHaveBeenCalledTimes(2);
    expect(revokeSpy).toHaveBeenLastCalledWith("blob:https://pozy.local/u2");
    screen.cleanup();
    expect(revokeSpy).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(revokeSpy).toHaveBeenCalledTimes(3);
    unsub();

    const root2 = document.createElement("section");
    const screen2 = createGalleryScreen(root2, { onToast: () => false });
    const unsub2 = store.subscribe((st) => screen2.render(st));
    store.addCapturedShot(makeShot("u4"));
    clickEl(root2, ".gal-del-btn");
    await vi.advanceTimersByTimeAsync(170);
    expect(revokeSpy).toHaveBeenCalledTimes(4);
    unsub2();
    screen2.cleanup();

    const stageCss = readRel("styles/galleryStage.css");
    expect(stageCss).toMatch(/\.gal-retake-btn[\s\S]*?height:\s*44px/);
    expect(stageCss).toMatch(/\.gal-del-btn[\s\S]*?width:\s*44px[\s\S]*?height:\s*44px/);
    expect(readRel("styles/controls.css")).toMatch(
      /\.app-toast\.is-show\.is-interactive\s*\{[^}]*pointer-events:\s*auto/
    );
  });

  it("AC-106: resolvePoseTrackingBadge classifies skeleton/face/silhouette without middot and matches 58/47/10", () => {
    const fn = /** @type {any} */ (trackLogic).resolvePoseTrackingBadge;
    expect(typeof fn).toBe("function");
    const sil = fn({ trackingMode: "silhouette" });
    expect(sil).toMatchObject({
      supportsVoiceAuto: false,
      tone: "amber",
      shortLabel: "Силуэт, 5с"
    });
    expect(sil.shortLabel).not.toContain("\u00B7");
    for (const p of [{ trackingMode: "skeleton" }, {}, { trackingMode: "face" }]) {
      expect(fn(p)).toMatchObject({ supportsVoiceAuto: true, tone: "coating" });
    }
    const modes = IDEA_PACKS.flatMap((p) => p.poses).map(trackLogic.resolvePoseTrackingMode);
    expect(modes.filter((m) => m === "silhouette")).toHaveLength(58);
    expect(modes.filter((m) => m === "skeleton")).toHaveLength(47);
    expect(modes.filter((m) => m === "face")).toHaveLength(10);
  });

  it("AC-107: Step 7 WELCOME_AUDIO_POSE uses calibrated precached skeleton pose pack-s12-chair without middot", () => {
    expect(WELCOME_AUDIO_POSE.photoUrl).toBe("./assets/images/pack-s12-chair.webp");
    const pose = IDEA_PACKS.flatMap((p) => p.poses).find(
      (p) => p.photoUrl === WELCOME_AUDIO_POSE.photoUrl
    );
    expect(pose?.trackingMode).toBe("skeleton");
    expect(PACK_PHOTO_CALIBRATIONS[WELCOME_AUDIO_POSE.photoUrl]?.detected).toBe(true);
    expect(PRECACHE_URLS).toContain(WELCOME_AUDIO_POSE.photoUrl);
    for (const rel of ["src/core/welcomeContentData.js", "src/ui/welcomeAudioGameView.js"]) {
      const src = readRel(rel);
      expect(src).not.toContain("\u00B7");
      expect(src).not.toContain("pack-s05b-zerog-drift");
    }
  });

  it("AC-108: TabBar keeps Камера/Снять always visible, 92px bottom scrim, and Ideas button uses ✦ without cat", () => {
    setupDom();
    const host = document.createElement("div");
    const tabBar = createFloatingTabBar({
      container: host,
      scrimEl: document.createElement("div"),
      onNavigate: vi.fn()
    });
    const st = createInitialState();
    for (const [scr, ref, lbl] of /** @type {const} */ ([
      ["ideas", null, "Камера"],
      ["hub", null, "Камера"],
      ["hub", st.presets[0], "Снять"]
    ])) {
      st.currentScreen = scr;
      st.activeReference = ref;
      tabBar.render(st);
      const camLabel = host.querySelector(".tab-cam-label");
      expect(camLabel?.textContent).toBe(lbl);
      expect(camLabel?.classList.contains("is-visible")).toBe(true);
    }
    expect(readRel("styles/tabBar.css")).toMatch(
      /\.tab-bottom-scrim[\s\S]*?calc\(92px\s*\+\s*var\(--safe-bottom\)\)/
    );
    const ideasSrc = readRel("src/ui/screens/ideasScreen.js");
    expect(ideasSrc).not.toContain("headerMascot");
    expect(ideasSrc).toMatch(/ideas-surprise-spark|✦/);
  });

  it("AC-109: renderMyPacksShelf uses wide single card for 1 pack without new blur and strip for 2+", () => {
    setupDom();
    const host = document.createElement("div");
    const mk = (/** @type {string} */ id) =>
      /** @type {any} */ ({
        id,
        title: `Подборка ${id}`,
        source: "custom",
        accentBg: "#111",
        poses: [{ id: `${id}-p`, framing: "full", landmarks: createDefaultSkeleton() }]
      });
    renderMyPacksShelf(host, { visible: true, myPacks: [mk("1")], onOpenMyPack: vi.fn() });
    expect(host.querySelector(".my-packs-row--single")).not.toBeNull();
    expect(host.querySelector(".my-pack-stack--single")).not.toBeNull();
    renderMyPacksShelf(host, { visible: true, myPacks: [mk("1"), mk("2")], onOpenMyPack: vi.fn() });
    expect(host.querySelector(".my-packs-row--single")).toBeNull();
    expect(host.querySelector(".my-pack-stack--single")).toBeNull();
    const blk = readRel("styles/posesMyPacks.css").match(
      /\.my-pack-stack--single\s*\{[^}]*\}/
    )?.[0];
    expect(blk).toMatch(/width:\s*100%/);
    expect(blk).not.toContain("backdrop-filter");
  });

  it("AC-110: buildIdeasShelves exposes 8 curated deduped previewPacks, full 25 signature packs, and 26 collections", () => {
    const shelves = ideasLogic.buildIdeasShelves(IDEA_PACKS);
    const byId = (/** @type {string} */ id) =>
      /** @type {any} */ (shelves.find((s) => s.id === id));
    const [sig, home, duo] = [byId("signature"), byId("home"), byId("duo")];
    expect(sig?.previewPacks).toHaveLength(8);
    expect(sig?.packs).toHaveLength(25);
    const sig3 = new Set((sig?.previewPacks || []).slice(0, 3).map((p) => p.id));
    expect((home?.previewPacks || []).slice(0, 3).filter((p) => sig3.has(p.id))).toEqual([]);
    const home2 = new Set((home?.previewPacks || []).slice(0, 2).map((p) => p.id));
    expect((duo?.previewPacks || []).slice(0, 2).filter((p) => home2.has(p.id))).toEqual([]);
    const all = ideasLogic.getAllCollectionPacks(IDEA_PACKS);
    expect(all).toHaveLength(26);
    expect(all.length).toBe(IDEA_PACKS.length);
    expect(all.length % 2).toBe(0);
    expect(ideasLogic.getFilteredIdeaPacks("signature", IDEA_PACKS)).toHaveLength(25);
  });

  it("AC-111: presets start with 0 default likes, keep explicit overrides, and QA_CUSTOM_POSE_PHOTO has no duplicate", () => {
    expect(PRESET_DEFINITIONS).toHaveLength(6);
    expect(PRESET_DEFINITIONS.every((p) => p.favorite === false)).toBe(true);
    const applied = applyFavoriteOverrides(createInitialState().presets, {
      "stand-straight": true
    });
    expect(applied.find((p) => p.id === "stand-straight")?.favorite).toBe(true);
    expect(applied.filter((p) => p.favorite)).toHaveLength(1);
    const qaPhoto =
      readRel("scripts/visual-qa-seed.mjs").match(/QA_CUSTOM_POSE_PHOTO\s*=\s*"([^"]+)"/)?.[1] ||
      "";
    expect(qaPhoto).not.toBe("");
    expect(PRESET_DEFINITIONS.some((p) => p.photoUrl === qaPhoto)).toBe(false);
    const match = IDEA_PACKS.flatMap((p) => p.poses).find((p) => p.photoUrl === qaPhoto);
    expect(match?.trackingMode).toBe("skeleton");
    expect(PACK_PHOTO_CALIBRATIONS[qaPhoto]?.detected).toBe(true);
  });

  it("AC-112: enforces unified Позы/Подборки vocabulary, sacred #34D399 isolation, and zero middot", () => {
    const joined = [
      "src/ui/ideasSurpriseChrome.js",
      "src/ui/ideasSurpriseSheetView.js",
      "src/ui/ideasPoseDetailView.js",
      "src/ui/ideasPackSheetView.js",
      "src/ui/screens/posesScreen.js",
      "src/core/welcomeContentData.js"
    ]
      .map(readRel)
      .join("\n");
    for (const b of ["Весь пак", "В мой сет", "В сете", "Собрать серию"])
      expect(joined).not.toContain(b);
    for (const r of ["Вся подборка", "В подборку", "В подборке", "Собрать подборку"])
      expect(joined).toContain(r);
    for (const rel of [
      "styles/posesCards.css",
      "styles/ideasPoseDetail.css",
      "styles/posesMyPacks.css",
      "styles/tabBar.css",
      "styles/tabBarArmed.css",
      "styles/mistLoader.css",
      "styles/mistLoaderPill.css"
    ]) {
      expect(readRel(rel)).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }
    const camCss = readRel("styles/cameraHeader.css");
    expect(camCss).toContain(".hud-pill.is-lock");
    for (const blk of camCss.match(/\.cam-silhouette-pill[^{]*\{[^}]*\}/g) || []) {
      expect(blk).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }
    for (const rel of [
      "src/core/trackingModeLogic.js",
      "src/core/welcomeContentData.js",
      "src/ui/screens/cameraHeaderHud.js",
      "src/ui/screens/cameraDockMentor.js"
    ]) {
      expect(readRel(rel)).not.toContain("\u00B7");
    }
  });
});
