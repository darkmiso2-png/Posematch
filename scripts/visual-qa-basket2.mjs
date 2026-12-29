/**
 * Живые сценарии Visual QA для 5 новых шагов Корзины 2 (`v1.3` Liquid Glass Redesign).
 * Прогоняются через реальные экраны и контроллеры без обхода `src/`.
 */
import { markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";
import { QA_CUSTOM_POSE_PHOTO } from "./visual-qa-seed.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Шаг Калибровки: честный Empty-state «0 людей на фото» (Вариант A).
 * @param {{ page: import("@playwright/test").Page, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx
 */
export async function runCalibrationBasket2Steps({ page, snap }) {
  await page.evaluate(async (photoUrl) => {
    const storeUrl = new URL("./src/state/store.js", window.location.href).href;
    const { openCalibrationDraft } = await import(storeUrl);
    openCalibrationDraft({
      id: "qa-basket2-no-human",
      name: "Кадр без человека",
      source: "upload",
      category: "saved",
      framing: "full",
      framingLabel: "Полный рост",
      favorite: false,
      isCustom: true,
      imageDataUrl: "",
      photoUrl,
      aspect: 0.75,
      landmarks: [],
      autoLandmarks: [],
      autoDetected: false,
      noHumanDetected: true,
      trackingMode: "skeleton",
      createdAt: Date.now()
    });
  }, QA_CUSTOM_POSE_PHOTO);
  await page
    .locator("#calib-no-human-card:not([hidden])")
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(320);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-calib-no-human-gate", "v1.3 Calib 0-human Variant A");
}

/**
 * Шаги Камеры Корзины 2: симметричный док `Вид -> Подгонка`, портретный `Вид` и карточка «Поза не выбрана».
 * @param {{ page: import("@playwright/test").Page, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx
 */
export async function runCameraBasket2Steps({ page, snap }) {
  // 1) Симметричный док Вид -> Подгонка (арбитраж слоёв A, оптический HUD %)
  await page.evaluate(async () => {
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto("./assets/images/pose-wall-lean.webp");
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const wall = store.getState().presets.find((p) => p.id === "wall-lean");
    if (wall) store.setActiveReference(wall);
    store.updateSettings({ captureMode: "auto", threshold: 85, horizonLevel: false });
  });
  await sleep(240);
  await page.locator("#btn-morph-view").click();
  await page.locator("#morph-pane-view.is-active").waitFor({ state: "visible", timeout: 5_000 });
  await page.locator("#btn-view-tab-adjust").click();
  await sleep(260);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-camera-dock-clean", "v1.3 Camera symmetric View->Adjust");

  // 2) Адаптивный портретный док Вид -> Стиль (Овал | Оси | Фото)
  await page.evaluate(async () => {
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto(
      "./assets/images/pose-closeup-portrait.webp"
    );
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const portrait = store.getState().presets.find((p) => p.id === "closeup-portrait");
    if (portrait) store.setActiveReference(portrait);
  });
  await sleep(240);
  await page.locator("#btn-view-tab-style").click();
  await sleep(240);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-camera-portrait-dock", "v1.3 Camera portrait View->Style");

  // 3) Открытый видоискатель без позы: Clear Glass панель 3 действий над затвором (0 .cam-nopose-card)
  await page.locator("#btn-morph-view-close").click();
  await sleep(260);
  await page.evaluate(async () => {
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    store.clearActivePose();
  });
  await page
    .locator("#cam-freepose-wrap:not([hidden])")
    .waitFor({ state: "visible", timeout: 5_000 });
  const legacyNoPoseCount = await page.locator(".cam-nopose-card").count();
  if (legacyNoPoseCount !== 0) {
    throw new Error(`Expected 0 .cam-nopose-card in camera-first mode, found ${legacyNoPoseCount}`);
  }
  await sleep(300);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-camera-nopose-ideas", "v1.3 Camera-First open viewfinder 3-action bar");

  // 4) Одноразовая подсказка Слоя 2 cameraSoloTips (0 #34D399, 0 backdrop-filter, закрытие в 1 тап)
  await page.evaluate(async () => {
    localStorage.removeItem("pozy_hint_camera_solo_v1");
    await /** @type {any} */ (window).__pozyQaSetCameraPhoto("./assets/images/pose-wall-lean.webp");
    const store = await import(new URL("./src/state/store.js", window.location.href).href);
    const wall = store.getState().presets.find((p) => p.id === "wall-lean");
    if (wall) store.setActiveReference(wall);
    store.updateSettings({
      shootingRole: "solo",
      voice: false,
      captureMode: "auto",
      threshold: 85
    });
  });
  const soloHintBtn = page
    .locator('#cam-solo-tips-slot:not([hidden]) [data-coach-hint="cameraSoloTips"]')
    .first();
  await soloHintBtn.waitFor({ state: "visible", timeout: 5_000 });
  await sleep(260);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-camera-solo-tips", "v1.3 Camera Layer-2 solo tips coach hint");
  await soloHintBtn.click();
  await page.locator("#cam-solo-tips-slot").waitFor({ state: "hidden", timeout: 4_000 });
  const soloSeen = await page.evaluate(() => localStorage.getItem("pozy_hint_camera_solo_v1"));
  if (soloSeen !== "1") {
    throw new Error(`Expected pozy_hint_camera_solo_v1 === "1" after dismiss, got ${soloSeen}`);
  }
}

/**
 * Шаг Галереи Корзины 2: режим сравнения 50/50 поверх X-Ray (`v13-gallery-split-aligned`).
 * @param {{ page: import("@playwright/test").Page, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} ctx
 */
export async function runGalleryBasket2Steps({ page, snap }) {
  await markDynamicsStep(page);
  // 1-клик 50/50 (Wave 3): off <-> split + вынесенный скраббер под сценой
  await page.locator("#gal-btn-compare").click();
  await page.locator(".gal-stage.is-split-compare").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(300);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await snap("v13-gallery-split-aligned", "v1.3 Gallery 50/50 split compare");
}
