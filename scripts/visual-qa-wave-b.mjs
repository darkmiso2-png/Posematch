/**
 * Живые сценарии Visual QA для 7 `V13_ONLY_STEPS` Волны B (`[AI-40]`, `[2.7]`, `[2.2]`, `[3.1]`, `[AI-24]`, `[2.10]`).
 * Все шаги работают через реальные контроллеры приложения без обхода логики в `src/`.
 */
import { markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Устанавливает в контексте `camera` оффлайн-моки `getUserMedia` (`canvas.captureStream`),
 * `enumerateDevices` и `window.__pozyQaMpMock` для детерминированного headless-прогона.
 * @param {import("@playwright/test").BrowserContext} context
 */
export async function installCameraQaMocks(context) {
  await context.addInitScript(() => {
    const [W, H] = [540, 720];
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    /** @type {HTMLImageElement | null} */
    let bgImg = null;
    const paint = () => {
      if (!ctx) return;
      ctx.fillStyle = "#161b24";
      ctx.fillRect(0, 0, W, H);
      if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        const sc = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight);
        const [dw, dh] = [bgImg.naturalWidth * sc, bgImg.naturalHeight * sc];
        ctx.drawImage(bgImg, (W - dw) * 0.5, (H - dh) * 0.5, dw, dh);
      } else {
        ctx.fillStyle = "#2b3344";
        ctx.fillRect(140, 120, 260, 480);
      }
    };
    paint();
    window.setInterval(paint, 120);
    /** @type {any} */ (window).__pozyQaSetCameraPhoto = (/** @type {string} */ url) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => ((bgImg = img), paint(), resolve(true));
        img.onerror = () => resolve(false);
        img.src = url;
      });
    /** @type {any} */ (window).__pozyQaMpMock = {
      landmarks: [],
      worldLandmarks: [],
      faceLandmarks: [],
      faceBlendshapes: [],
      facialTransformationMatrixes: []
    };
    const fakeDevices = [
      { deviceId: "qa-rear", kind: "videoinput", label: "Back Camera", groupId: "g1" },
      { deviceId: "qa-front", kind: "videoinput", label: "Front Camera", groupId: "g2" }
    ];
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const stream = canvas.captureStream(15);
          stream.getVideoTracks().forEach((t) => {
            t.getSettings = () => ({ facingMode: "environment", width: W, height: H });
          });
          return stream;
        },
        enumerateDevices: async () => fakeDevices
      }
    });
    if (window.DeviceOrientationEvent) {
      try {
        Object.defineProperty(window.DeviceOrientationEvent, "requestPermission", {
          configurable: true,
          value: undefined
        });
      } catch {
        /* ignore */
      }
    }
  });
}

/** @param {{ page: import("@playwright/test").Page, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx */
export async function runCalibrationWaveBSteps({ page, snap }) {
  await page.evaluate(async () => {
    const { getState, openCalibrationDraft } = await import(
      new URL("./src/state/store.js", window.location.href).href
    );
    const preset = getState().presets.find((p) => p.id === "closeup-portrait");
    if (preset) openCalibrationDraft(preset);
  });
  await page.locator("#calib-mode-face.is-active").waitFor({ state: "visible", timeout: 5_000 });
  await page
    .locator("#calib-face-style-track:not([hidden])")
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(340);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-calib-mode-portrait", "v1.3 Calib mode portrait");
}

/** @param {{ page: import("@playwright/test").Page, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx */
export async function runGalleryWaveBSteps({ page, snap }) {
  await page.evaluate(async () => {
    const u = (/** @type {string} */ p) => new URL(p, window.location.href).href;
    const [store, breakdownMod, stock] = await Promise.all([
      import(u("./src/state/store.js")),
      import(u("./src/core/shotBreakdownLogic.js")),
      import(u("./src/core/stockPhotoCatalog.js"))
    ]);
    const [bStand, bWall, bPort] = await Promise.all([
      fetch("./assets/images/pose-stand-straight.webp").then((r) => r.blob()),
      fetch("./assets/images/pose-wall-lean.webp").then((r) => r.blob()),
      fetch("./assets/images/pose-closeup-portrait.webp").then((r) => r.blob())
    ]);
    const refStand = stock.decodeStockPhotoLandmarks("./assets/images/pose-stand-straight.webp", "full");
    const refWall = stock.decodeStockPhotoLandmarks("./assets/images/pose-wall-lean.webp", "full");
    const userBad = refStand.map((p) => ({ ...p }));
    userBad[12] = { ...userBad[12], y: Math.max(0.05, userBad[12].y - 0.032) };
    userBad[13] = { ...userBad[13], x: userBad[13].x + 0.004, y: userBad[13].y - 0.004 };
    userBad[15] = { ...userBad[15], x: userBad[15].x - 0.004, y: userBad[15].y - 0.016 };
    const breakdown = breakdownMod.computeShotBreakdown({
      score: 84,
      trackingMode: "skeleton",
      framing: "full",
      userLandmarks: userBad,
      refLandmarks: refStand,
      videoAspect: 0.75,
      refAspect: 0.75,
      cameraMirrored: false
    });
    const baseTs = Date.now() - 4000;
    const mk = (/** @type {string} */ id, /** @type {Blob} */ blob, /** @type {Record<string, unknown>} */ ex) => ({
      id, imageBlob: blob, imageUrl: URL.createObjectURL(blob), createdAt: baseTs + Number(ex.offset || 0),
      width: 538, height: 720, referenceId: "stand-straight", referenceName: "Уличная стойка",
      score: 94, framing: "full", trackingMode: "skeleton", userLandmarks: refStand, refLandmarks: refStand, ...ex
    });
    store.addCapturedShot(mk("qa-b1", bWall, { offset: 100, score: 86, userLandmarks: refWall, burstGroupId: "burst-qa-1", burstIndex: 1, burstCount: 3 }));
    store.addCapturedShot(mk("qa-b2", bStand, { offset: 200, score: 94, burstGroupId: "burst-qa-1", burstIndex: 2, burstCount: 3 }));
    store.addCapturedShot(mk("qa-b3", bStand, { offset: 300, score: 84, userLandmarks: userBad, breakdown, burstGroupId: "burst-qa-1", burstIndex: 3, burstCount: 3 }));
    store.annotateBurstGroup("burst-qa-1", "qa-b2", 3, { "qa-b1": 86, "qa-b2": 94, "qa-b3": 84 });
    store.addCapturedShot(mk("qa-p4", bPort, {
      offset: 400, referenceId: "closeup-portrait", referenceName: "Крупный портрет",
      score: 97, framing: "closeup", trackingMode: "face", userLandmarks: null, refLandmarks: null
    }));
    store.selectShot("qa-b2");
  });

  await page.locator(".gal-burst-group").waitFor({ state: "visible", timeout: 5_000 });
  await page.locator(".gal-best-inline:not([hidden])").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(280);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-gal-burst-best", "v1.3 Gallery burst best");

  await page.locator(".gal-burst-group .gal-thumb").nth(2).click();
  await sleep(180);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator("#gal-btn-skeleton").click();
  await page.locator("#gal-xray-card:not([hidden])").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(360);
  const firstReason = page.locator(".gal-xray-reason-btn").first();
  if ((await firstReason.count()) > 0) {
    await firstReason.click();
    await sleep(140);
  }
  await waitUiSettled(page);
  await snap("v13-gal-xray-breakdown", "v1.3 Gallery X-Ray breakdown");
}

/** @param {{ page: import("@playwright/test").Page, baseUrl: string, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx */
export async function runCameraWaveBSteps({ page, baseUrl, snap }) {
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.locator("#screen-camera").waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForFunction(() => {
    const v = /** @type {HTMLVideoElement | null} */ (document.querySelector("#webcam"));
    return Boolean(v && v.readyState >= 2 && v.videoWidth > 0);
  });
  await page.waitForFunction(
    () => {
      const el = /** @type {HTMLElement | null} */ (document.querySelector(".deep-mist-overlay"));
      return !el || el.dataset.phase === "idle";
    },
    undefined,
    { timeout: 6_000 }
  );

  // 1) [AI-40] Portrait Guide
  await page.evaluate(async () => {
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto("./assets/images/pose-closeup-portrait.webp");
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const blob = await (await fetch("./assets/images/pose-stand-straight.webp")).blob();
    store.addCapturedShot({
      id: "qa-cam-seed-1", imageBlob: blob, imageUrl: URL.createObjectURL(blob),
      createdAt: Date.now() - 2000, width: 538, height: 720, referenceId: "stand-straight",
      referenceName: "Уличная стойка", score: 91, framing: "full", userLandmarks: null, refLandmarks: null
    });
    const preset = store.getState().presets.find((p) => p.id === "closeup-portrait");
    if (preset) store.setActiveReference(preset);
    store.updateSettings({ captureMode: "auto", horizonLevel: false, audioFxEnabled: true });

    const [cx, cy, rx, ry] = [0.5, 0.44, 0.21, 0.19];
    const lms = Array.from({ length: 478 }, () => ({ x: cx, y: cy, z: 0 }));
    lms[234] = { x: cx - rx, y: cy, z: -0.04 };
    lms[454] = { x: cx + rx, y: cy, z: 0.04 };
    lms[10] = { x: cx, y: cy - ry, z: 0 };
    lms[152] = { x: cx, y: cy + ry, z: 0 };
    lms[33] = { x: cx - rx * 0.48, y: cy - ry * 0.12, z: 0 };
    lms[263] = { x: cx + rx * 0.48, y: cy - ry * 0.12, z: 0 };
    lms[1] = { x: cx + 0.03, y: cy + 0.01, z: -0.05 };
    const rad = (10 * Math.PI) / 180;
    const [cyw, syw] = [Math.cos(rad), Math.sin(rad)];
    const mat = new Float32Array([cyw, 0, -syw, 0, 0, 1, 0, 0, syw, 0, cyw, 0, 0, 0, -40, 1]);
    /** @type {any} */ (window).__pozyQaMpMock = {
      landmarks: [],
      worldLandmarks: [],
      faceLandmarks: [lms],
      faceBlendshapes: [{ categories: [{ categoryName: "eyeBlinkLeft", score: 0.05 }] }],
      facialTransformationMatrixes: [{ data: mat }]
    };
  });
  await sleep(420);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-cam-portrait-guide", "v1.3 Camera portrait guide");

  // 2) [2.7] Target Camera Pitch
  await page.evaluate(async () => {
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto("./assets/images/pose-stand-straight.webp");
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const stand = store.getState().presets.find((p) => p.id === "stand-straight");
    if (stand) {
      store.setActiveReference({ ...stand, id: "qa-pitch-pose", targetPitchDeg: -15 });
      const live = stand.landmarks.map((p, i) =>
        i === 13
          ? { ...p, x: p.x + 0.08, y: p.y - 0.02 }
          : i === 15
            ? { ...p, x: p.x - 0.09, y: p.y - 0.14 }
            : i === 14
              ? { ...p, x: p.x - 0.06, y: p.y - 0.01 }
              : i === 16
                ? { ...p, x: p.x + 0.08, y: p.y - 0.12 }
                : { ...p }
      );
      /** @type {any} */ (window).__pozyQaMpMock = {
        landmarks: [live],
        worldLandmarks: [],
        faceLandmarks: [],
        faceBlendshapes: [],
        facialTransformationMatrixes: []
      };
    }
    store.updateSettings({ horizonLevel: true, captureMode: "auto", threshold: 95 });
  });
  for (let i = 0; i < 6; i += 1) {
    await page.evaluate(() => {
      const ev = new Event("deviceorientation");
      Object.defineProperties(ev, { alpha: { value: 0 }, beta: { value: 94 }, gamma: { value: 2 } });
      window.dispatchEvent(ev);
    });
    await sleep(45);
  }
  await page.locator(".cam-pitch-wrap.is-ready").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(260);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-cam-target-pitch", "v1.3 Camera target pitch");

  // 3) [2.2] Smart Burst 3 frames
  await page.evaluate(async () => {
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const stand = store.getState().presets.find((p) => p.id === "stand-straight");
    if (stand) store.setActiveReference({ ...stand, targetPitchDeg: null });
    store.updateSettings({ horizonLevel: false, captureMode: "burst" });
  });
  await sleep(220);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator("#btn-manual-shutter").click();
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".cam-burst-pill");
      return Boolean(el && !el.closest("[hidden]") && /Выбрал лучший кадр/.test(el.textContent || ""));
    },
    undefined,
    { timeout: 6_000 }
  );
  await sleep(520);
  await resetImageObserver(page);
  await snap("v13-cam-smart-burst", "v1.3 Camera smart burst");

  // 4) [3.1] Guided Pose Playlist + [AI-24] Spot Anchor
  await page.evaluate(async () => {
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto("./assets/images/pose-wall-lean.webp");
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const presets = store.getState().presets;
    const queueIds = ["stand-straight", "wall-lean", "half-turn", "in-motion", "chair-sit"]
      .filter((id) => presets.some((p) => p.id === id));
    store.updateSettings({ captureMode: "auto", threshold: 95, horizonLevel: false });
    store.startPoseQueue(queueIds);
    store.setPoseQueueIndex(1);
    const wall = presets.find((p) => p.id === "wall-lean");
    if (wall) {
      const live = wall.landmarks.map((p, i) =>
        i === 13
          ? { ...p, x: p.x + 0.09, y: p.y - 0.02 }
          : i === 15
            ? { ...p, x: p.x - 0.08, y: p.y - 0.15 }
            : i === 14
              ? { ...p, x: p.x - 0.07, y: p.y + 0.01 }
              : i === 16
                ? { ...p, x: p.x + 0.08, y: p.y - 0.13 }
                : { ...p }
      );
      /** @type {any} */ (window).__pozyQaMpMock = {
        landmarks: [live],
        worldLandmarks: [],
        faceLandmarks: [],
        faceBlendshapes: [],
        facialTransformationMatrixes: []
      };
    }
  });
  await page.waitForFunction(
    () => Boolean(document.querySelector(".cam-playlist-pill") && document.querySelector(".cam-anchor-btn")),
    undefined,
    { timeout: 5_000 }
  );
  await sleep(260);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator(".cam-anchor-btn").click();
  await page.locator(".cam-spot-anchor:not([hidden])").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(280);
  await waitUiSettled(page);
  await snap("v13-cam-playlist-anchor", "v1.3 Camera playlist + anchor");
}
