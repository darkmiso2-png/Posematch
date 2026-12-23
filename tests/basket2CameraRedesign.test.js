/* global document */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { createSmoothingState } from "../src/core/poseAlignment.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import { AudioFX } from "../src/services/audioFx.js";
import * as audioFxBasket2 from "../src/services/audioFxBasket2.js";
import {
  clearPoseQueue,
  getState,
  navigateTo,
  resetOverlayTransform,
  setActiveReference,
  setCameraFaceGuideStyle,
  startPoseQueue,
  updateRuntime,
  updateSettings
} from "../src/state/store.js";
import { renderCameraFrameOverlay } from "../src/ui/cameraFrameOverlayDraw.js";
import { drawStageOverlay } from "../src/ui/overlayRenderer.js";
import { buildInitialPresets } from "../src/ui/presetRenderer.js";
import { isCameraControlTarget } from "../src/ui/screens/cameraDockHelpers.js";
import { HUD_WHISPER_AUTO_HIDE_MS } from "../src/ui/screens/cameraHudMentor.js";
import { createCameraScreen } from "../src/ui/screens/cameraScreen.js";
import * as squircleMascot from "../src/ui/squircleMascot.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = process.cwd();
const rd = (/** @type {string} */ rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const q = (/** @type {any} */ el, /** @type {string} */ sel) => el.querySelector(sel);

/** @param {Partial<import("../src/core/types.js").PoseReference>} [ov] */
function makePose(ov = {}) {
  const skel = createDefaultSkeleton();
  return /** @type {import("../src/core/types.js").PoseReference} */ ({
    id: "b2-pose-1",
    name: "Тест Камеры v1.3",
    source: "preset",
    category: "fullbody",
    framing: "full",
    trackingMode: "skeleton",
    targetPitchDeg: -15,
    imageDataUrl: "",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    aspect: 538 / 720,
    landmarks: skel,
    autoLandmarks: skel,
    autoDetected: true,
    createdAt: 1000,
    ...ov
  });
}

function makeCanvasCtx() {
  const noop = vi.fn();
  const keys =
    "save restore translate rotate rect clip beginPath closePath moveTo lineTo quadraticCurveTo setLineDash";
  return /** @type {any} */ (
    Object.assign(Object.fromEntries(keys.split(" ").map((k) => [k, noop])), {
      canvas: null,
      globalAlpha: 1,
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
      lineCap: "round",
      lineJoin: "round",
      shadowColor: "",
      shadowBlur: 0,
      clearRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: noop }),
      ellipse: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn()
    })
  );
}

/** @param {string} css */
function findUnguardedHovers(css) {
  const out = /** @type {string[]} */ ([]);
  let [depth, hoverDepth] = [0, -1];
  for (const line of css.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/)) {
    if (/@media[^{]*hover\s*:\s*hover/i.test(line)) hoverDepth = depth + 1;
    if (/:hover\b/.test(line) && (hoverDepth < 0 || depth < hoverDepth)) out.push(line.trim());
    for (const ch of line) {
      if (ch === "{") depth += 1;
      else if (ch === "}")
        [hoverDepth, depth] = [depth === hoverDepth ? -1 : hoverDepth, Math.max(0, depth - 1)];
    }
  }
  return out;
}

describe("Basket 2 Track 4 (@camera-redesign): Optical HUD, Arbitration, Symmetric Dock, NoPose AI & Stock Pitch", () => {
  /** @type {HTMLElement} */
  let root;

  beforeEach(() => {
    installPosesMinimalDom();
    vi.useFakeTimers();
    root = document.createElement("section");
    root.id = "screen-camera";
    clearPoseQueue();
    resetOverlayTransform();
    navigateTo("camera");
    updateSettings({
      captureMode: "auto",
      autoThreshold: 80,
      overlayStyle: "skeleton",
      overlayOpacity: 62,
      timer: 0,
      parktronic: true
    });
    updateRuntime({ cameraReady: true, cameraError: null, holdMs: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearPoseQueue();
  });

  /** @param {Record<string, any>} [extra] */
  function mount(extra = {}) {
    const view = createCameraScreen(root, {
      onSwitchCamera: vi.fn(),
      onRetryCamera: vi.fn(),
      onManualShutter: vi.fn(),
      ...extra
    });
    view.render(getState());
    return view;
  }

  it("renders optical frameless HUD button and clickable HUD pills (hud-pill, pitch-tag, park-muted + Включить, playlist-mid, burst-pill -> gallery)", () => {
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const tabSpy = vi.spyOn(AudioFX, "tabClick").mockImplementation(() => {});
    const destroySpies = /** @type {Array<ReturnType<typeof vi.spyOn>>} */ ([]);
    const origCreateMascot = squircleMascot.createSquircleMascot;
    vi.spyOn(squircleMascot, "createSquircleMascot").mockImplementation((opts) => {
      const m = origCreateMascot(opts);
      destroySpies.push(vi.spyOn(m, "destroy"));
      return m;
    });

    const st = getState();
    setActiveReference(makePose({ id: st.presets[1].id, targetPitchDeg: -15 }));
    startPoseQueue([st.presets[1].id, st.presets[0].id]);
    updateSettings({ parktronic: false });
    const view = mount();
    const hudPill = q(root, "#hud-pill");
    expect([hudPill.tabIndex, hudPill.getAttribute("aria-hidden")]).toEqual([-1, "true"]);
    view.updateHud(74, "Сделай полшага влево", 0, "in_frame");

    const [whisper, whisperCta] = [q(root, "#cam-hud-whisper"), q(root, "#cam-hud-whisper-cta")];
    const whisperTxt = q(whisper, ".cam-hud-whisper-text");
    const [parkMuted, pitchTag, plMid] = [
      "#cam-park-muted",
      "#cam-pitch-tag",
      ".cam-playlist-mid"
    ].map((s) => q(root, s));
    expect([
      hudPill.tabIndex,
      hudPill.getAttribute("aria-hidden"),
      parkMuted.tabIndex,
      q(root, "#cam-pitch-wrap").getAttribute("aria-hidden"),
      q(root, "#cam-pitch-gauge").getAttribute("aria-hidden")
    ]).toEqual([0, "false", 0, null, "true"]);
    expect([
      hudPill.tagName,
      hudPill.classList.contains("is-optical"),
      hudPill.classList.contains("clear-glass"),
      parkMuted.tagName,
      pitchTag.tagName,
      plMid.tagName,
      isCameraControlTarget(whisper)
    ]).toEqual(["BUTTON", true, false, "BUTTON", "BUTTON", "BUTTON", true]);

    hudPill.click();
    expect([whisper.hidden, whisperTxt.textContent.includes("74%")]).toEqual([false, true]);
    expect(mentorSpy).toHaveBeenCalledWith(true);
    vi.advanceTimersByTime(HUD_WHISPER_AUTO_HIDE_MS);
    expect(whisper.hidden).toBe(true);
    view.updateHud(0, "", 0, "waiting");
    expect([hudPill.tabIndex, hudPill.getAttribute("aria-hidden")]).toEqual([-1, "true"]);

    pitchTag.click();
    expect([whisper.hidden, whisperTxt.textContent.includes("Наклони телефон")]).toEqual([
      false,
      true
    ]);

    parkMuted.click();
    expect([whisper.hidden, whisperCta.hidden, whisperCta.textContent]).toEqual([
      false,
      false,
      "Включить"
    ]);
    whisperCta.click();
    view.render(getState());
    expect([getState().settings.parktronic, whisper.hidden, parkMuted.tabIndex]).toEqual([
      true,
      true,
      -1
    ]);

    plMid.click();
    expect([whisper.hidden, whisperTxt.textContent.includes("свайпай")]).toEqual([false, true]);

    view.setBurstStatus({ phase: "result", completed: 3, total: 3 });
    const burstBtn = q(root, ".cam-burst-pill");
    expect(burstBtn.tagName).toBe("BUTTON");
    burstBtn.click();
    expect(getState().currentScreen).toBe("gallery");
    expect(tabSpy).toHaveBeenCalled();

    navigateTo("camera");
    view.render(getState());
    view.cleanup();
    expect(destroySpies.some((s) => s.mock.calls.length >= 1)).toBe(true);
    expect(whisper.hidden).toBe(true);
    for (const el of [hudPill, parkMuted, pitchTag]) {
      expect(el.removeEventListener).toHaveBeenCalledWith("click", expect.any(Function));
    }

    view.render(getState());
    view.updateHud(88, "Замри", 300, "locked");
    hudPill.click();
    expect([whisper.hidden, whisperTxt.textContent.includes("88%")]).toEqual([false, true]);
    view.cleanup();
  });

  it("enforces Variant A layer arbitration on dock open/close and unlocks solo Spot Anchor in Вид -> Подгонка", () => {
    const st = getState();
    setActiveReference(
      makePose({ id: st.presets[0].id, framing: "full", trackingMode: "skeleton" })
    );
    startPoseQueue([st.presets[0].id, st.presets[1].id]);
    const view = mount();

    const [seriesBar, spotAnchorEl, whisper] = [
      q(root, "#cam-series-bar"),
      q(root, "#cam-spot-anchor"),
      q(root, "#cam-hud-whisper")
    ];
    const [hudPill, btnView, btnCloseView] = [
      q(root, "#hud-pill"),
      q(root, "#btn-morph-view"),
      q(root, "#btn-morph-view-close")
    ];

    view.updateHud(72, "Выровняй плечи", 0, "in_frame");
    hudPill.click();
    expect(view.toggleSpotAnchor()).toBe(true);
    expect([whisper.hidden, spotAnchorEl.hidden, seriesBar.hidden]).toEqual([false, false, false]);

    btnView.click();
    expect([
      root.classList.contains("has-morph-open"),
      seriesBar.hidden,
      spotAnchorEl.hidden,
      whisper.hidden
    ]).toEqual([true, true, true, true]);

    btnCloseView.click();
    expect([
      root.classList.contains("has-morph-open"),
      seriesBar.hidden,
      spotAnchorEl.hidden
    ]).toEqual([false, false, false]);

    expect(view.toggleSpotAnchor()).toBe(false);
    setActiveReference(makePose({ id: "solo-full", framing: "full", trackingMode: "skeleton" }));
    view.render(getState());
    expect(getState().poseQueue).toEqual([]);
    btnView.click();
    q(root, "#btn-view-tab-adjust").click();
    const adjAnchorBtn = q(root, "#btn-adjust-anchor");
    expect([adjAnchorBtn.hidden, adjAnchorBtn.classList.contains("is-active")]).toEqual([
      false,
      false
    ]);
    adjAnchorBtn.click();
    expect([adjAnchorBtn.classList.contains("is-active"), spotAnchorEl.hidden]).toEqual([
      true,
      true
    ]);

    btnCloseView.click();
    expect(spotAnchorEl.hidden).toBe(false);

    setActiveReference(makePose({ id: "solo-waist", framing: "waist", trackingMode: "skeleton" }));
    view.render(getState());
    expect(adjAnchorBtn.hidden).toBe(true);
    view.cleanup();
  });

  it("provides adaptive Вид -> Стиль (skeleton/face/silhouette), face photo early-return, symmetric dock & Режим clear/info", () => {
    const mentorSpy = vi.spyOn(audioFxBasket2, "playMentorTip").mockImplementation(() => {});
    const faceData = PRESET_DEFINITIONS.find((p) => p.id === "closeup-portrait")?.faceData || null;
    const facePose = makePose({
      id: "face-b2",
      framing: "closeup",
      trackingMode: "face",
      faceGuideStyle: "oval",
      faceData
    });
    setActiveReference(facePose);
    const view = mount();

    q(root, "#btn-morph-view").click();
    const styleSubpane = q(root, "#ov-subpane-style");
    expect(
      Array.from(styleSubpane.querySelectorAll(".seg-item")).map((b) => b.textContent)
    ).toEqual(["Овал", "Оси", "Фото"]);

    q(root, '[data-face-guide-style="axes"]').click();
    expect([getState().cameraFaceGuideStyle, getState().settings.overlayStyle]).toEqual([
      "axes",
      "skeleton"
    ]);

    const cAxes = makeCanvasCtx();
    const fakeCanvas = /** @type {any} */ ({
      width: 390,
      height: 844,
      clientWidth: 390,
      clientHeight: 844
    });
    renderCameraFrameOverlay({
      ctx: cAxes,
      canvas: fakeCanvas,
      cameraView: view,
      ref: facePose,
      userLandmarks: null,
      refLms: null,
      evaluation: null,
      decisionMode: "detected",
      isFaceFrame: true,
      trackingMode: "face",
      faceEvaluation: null,
      effectiveMirrorRef: false,
      mirrorCamera: false,
      smoothing: createSmoothingState(),
      settings: getState().settings,
      overlayTransform: getState().overlayTransform,
      palette: { c1: "#C7D2FE", c2: "#F9A8D4" }
    });
    expect(cAxes.stroke).toHaveBeenCalled();

    q(root, '[data-overlay-style="photo"]').click();
    expect(getState().settings.overlayStyle).toBe("photo");
    const cPhoto = makeCanvasCtx();
    drawStageOverlay(
      cPhoto,
      390,
      844,
      null,
      null,
      538 / 720,
      false,
      createSmoothingState(),
      null,
      80,
      {
        trackingMode: "face",
        overlayStyle: "photo",
        faceData,
        faceGuideStyle: "axes"
      }
    );
    expect([
      cPhoto.clearRect.mock.calls.length,
      cPhoto.ellipse.mock.calls.length,
      cPhoto.stroke.mock.calls.length
    ]).toEqual([1, 0, 0]);

    setCameraFaceGuideStyle(null);
    setActiveReference(makePose({ id: "sil-b2", trackingMode: "silhouette" }));
    view.render(getState());
    expect(
      Array.from(styleSubpane.querySelectorAll(".seg-item")).map((b) => b.textContent)
    ).toEqual(["Призрак", "Фото"]);

    q(q(root, "#morph-pane-view"), ".dock-mentor-bar").click();
    expect(mentorSpy).toHaveBeenCalledWith(true);

    setActiveReference(makePose({ id: "skel-b2", trackingMode: "skeleton" }));
    view.render(getState());
    q(root, "#btn-morph-mode").click();
    const paneMode = q(root, "#morph-pane-mode");
    expect(q(q(paneMode, ".morph-head"), "#btn-clear-pose")).not.toBeNull();
    const infoBtn = q(root, "#btn-dock-thresh-info");
    infoBtn.click();
    expect(infoBtn.getAttribute("aria-expanded")).toBe("true");
    expect(q(paneMode, ".dock-mentor-text").textContent).toContain("80%");
    view.cleanup();
  });

  it("rebuilds NoPose card with AI CTA, propagates stock targetPitchDeg, wires nav audio & enforces static invariants", () => {
    const tabSpy = vi.spyOn(AudioFX, "tabClick").mockImplementation(() => {});
    const dismissSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const dropletSpy = vi.spyOn(AudioFX, "opticalDroplet").mockImplementation(() => {});

    getState().activeReference = null;
    const view = mount();
    expect(q(root, ".cam-nopose-card").querySelectorAll(".pozy-squircle")).toHaveLength(1);
    q(root, "#btn-nopose-ideas").click();
    expect([dropletSpy.mock.calls[0]?.[0], getState().currentScreen]).toEqual([true, "ideas"]);

    navigateTo("camera");
    const onOpenIdeas = vi.fn();
    view.cleanup();
    const view2 = mount({ onOpenIdeas });
    q(root, "#btn-nopose-ideas").click();
    expect(onOpenIdeas).toHaveBeenCalledTimes(1);

    setActiveReference(makePose());
    view2.render(getState());
    view2.setCameraList(
      [
        /** @type {MediaDeviceInfo} */ ({ deviceId: "c1", label: "Передняя" }),
        /** @type {MediaDeviceInfo} */ ({ deviceId: "c2", label: "Задняя" })
      ],
      "c1",
      "user"
    );
    tabSpy.mockClear();
    dismissSpy.mockClear();
    for (const id of [
      "#cam-btn-hub",
      "#btn-cam-settings",
      "#cam-btn-gallery",
      "#btn-switch-camera"
    ]) {
      navigateTo("camera");
      q(root, id).click();
    }
    expect(tabSpy.mock.calls.length).toBeGreaterThanOrEqual(4);

    for (const [openId, closeId] of [
      ["#btn-morph-view", "#btn-morph-view-close"],
      ["#btn-morph-mode", "#btn-morph-close"]
    ]) {
      q(root, openId).click();
      q(root, closeId).click();
    }
    expect(dismissSpy).toHaveBeenCalledTimes(2);
    view2.cleanup();

    const validPitch = (/** @type {any} */ p) => [-15, 0, 15].includes(p.targetPitchDeg);
    const builtPresets = buildInitialPresets();
    expect(builtPresets.map((p) => p.targetPitchDeg)).toEqual(
      PRESET_DEFINITIONS.map((p) => p.targetPitchDeg)
    );
    expect(builtPresets.filter(validPitch).length).toBeGreaterThanOrEqual(5);
    expect(
      new Set(builtPresets.map((p) => p.targetPitchDeg).filter((v) => typeof v === "number"))
    ).toEqual(new Set([-15, 0, 15]));
    const ideaPitchOk = (/** @type {any} */ p) =>
      p.targetPitchDeg === undefined ||
      p.targetPitchDeg === null ||
      (Number.isFinite(p.targetPitchDeg) && p.targetPitchDeg >= -45 && p.targetPitchDeg <= 45);
    expect(IDEA_PACKS.flatMap((pack) => pack.poses).every(ideaPitchOk)).toBe(true);
    expect(DEMO_REFERENCE_POSES.every(validPitch)).toBe(true);

    const cssFiles =
      "camera cameraHeader cameraDock cameraStyleOverlay cameraNoPose cameraPitchGauge cameraWaveBBurstPlaylist".split(
        " "
      );
    for (const f of cssFiles) expect(findUnguardedHovers(rd(`styles/${f}.css`)), f).toEqual([]);

    for (const rel of "src/ui/screens/cameraHudMentor.js src/ui/screens/cameraDockMentor.js src/ui/screens/cameraNoPoseCard.js styles/cameraDock.css styles/cameraStyleOverlay.css styles/cameraNoPose.css".split(
      " "
    )) {
      expect(rd(rel), rel).not.toMatch(/#34d399|52,\s*211,\s*153/i);
    }

    const noPoseCss = rd("styles/cameraNoPose.css");
    const ctaStart = noPoseCss.indexOf(".cam-ai-idea-cta {");
    expect(noPoseCss.slice(ctaStart, noPoseCss.indexOf("}", ctaStart))).not.toMatch(
      /drop-shadow|rgba\(0,\s*0,\s*0/
    );

    for (const f of "presetData ideaCatalogHelpers ideaPacksCatalogA ideaPacksCatalogB ideaPacksCatalogC ideaPacksCatalogD ideaPacksData".split(
      " "
    )) {
      const stripped = rd(`src/core/${f}.js`).replace(/"[^"]*"|'[^']*'/g, "");
      expect(stripped, f).not.toMatch(/\b(document|window|navigator|localStorage)\b/);
    }
  });
});
