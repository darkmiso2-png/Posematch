/**
 * Дополнительные сценарии Visual QA для экранов Волны A `v1.3` (`[0.12]`, `[0.15]`, `[AI-45]`).
 * Все шаги прогоняют живые контроллеры приложения без обхода логики в `src/`.
 */
import { SHARE_META_CACHE_PATH, SHARE_TARGET_CACHE_NAME } from "../src/core/shareTargetLogic.js";
import { markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";
import { buildSeedLandmarks, QA_CUSTOM_POSE_PHOTO } from "./visual-qa-seed.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Сидит входящий кэш PWA Web Share Target реальным `.webp`-файлом через Cache API браузера.
 * @param {import("@playwright/test").Page} page
 * @param {number} fileCount
 */
async function seedShareTargetCache(page, fileCount) {
  await page.evaluate(
    async ({ cacheName, metaPath, photoUrl, count }) => {
      const resp = await fetch(photoUrl);
      const blob = await resp.blob();
      const cache = await caches.open(cacheName);
      /** @type {Array<{ url: string, type: string }>} */
      const items = [];
      for (let i = 0; i < count; i += 1) {
        const entryUrl = new URL(`/__pozy_share_target__/file-${i}`, window.location.origin).href;
        await cache.put(
          entryUrl,
          new Response(blob, { headers: { "Content-Type": blob.type || "image/webp" } })
        );
        items.push({ url: entryUrl, type: blob.type || "image/webp" });
      }
      const metaUrl = new URL(metaPath, window.location.origin).href;
      await cache.put(
        metaUrl,
        new Response(JSON.stringify({ items }), {
          headers: { "Content-Type": "application/json" }
        })
      );
    },
    {
      cacheName: SHARE_TARGET_CACHE_NAME,
      metaPath: SHARE_META_CACHE_PATH,
      photoUrl: QA_CUSTOM_POSE_PHOTO,
      count: fileCount
    }
  );
}

/**
 * Прогоняет 5 новых Wave A шагов на экране `poses` (`[0.15]` и `[0.12]`).
 * @param {{
 *   page: import("@playwright/test").Page,
 *   baseUrl: string,
 *   snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void>
 * }} ctx
 */
export async function runPosesWaveASteps({ page, baseUrl, snap }) {
  // Возвращаем полный каталог после 08-fav-and-filter для чистого фона за шторками
  const allChip = page.locator(".filter-row .pill-chip").first();
  if ((await allChip.count()) > 0 && (await allChip.isVisible())) {
    await allChip.click();
    await sleep(220);
  }

  // 1) [0.15] Шторка «Новая поза из фото»
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator("#poses-btn-upload").click();
  await page.locator("#bottom-sheet-root.is-open .upload-dropzone").waitFor({ state: "visible" });
  await sleep(360);
  await waitUiSettled(page);
  await snap("v13-upload-sheet-import", "v1.3 Upload sheet import");
  await page.keyboard.press("Escape");
  await sleep(340);

  // 2) [0.15] Шторка приёма Web Share Target (`/?share-target=1`, 1 фото)
  await seedShareTargetCache(page, 1);
  await page.goto(`${baseUrl}/?share-target=1`, { waitUntil: "load" });
  await page.locator("#screen-hub").waitFor({ state: "visible", timeout: 5_000 });
  await page
    .locator("#bottom-sheet-root.is-open .share-preview-img")
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(360);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-share-target-receive", "v1.3 Share target receive");

  // 3) [0.12] Pre-Crop в режиме «Обрезка» (прямой переход по CTA «Продолжить»)
  await markDynamicsStep(page);
  await page.locator("#share-btn-go").click();
  await page.locator("#precrop-screen:not([hidden])").waitFor({ state: "visible", timeout: 5_000 });
  await page.locator("#precrop-photo").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(360);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await snap("v13-precrop-crop", "v1.3 Pre-Crop crop");

  // 4) [0.12] Pre-Crop в режиме «Коллаж» (AI-35, 3 из 4 активных кадра)
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator('[data-precrop-mode="splitter"]').click();
  await page
    .locator('#precrop-splitter-view .precrop-cell[data-cell-num="3"]')
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(220);
  await page.locator('#precrop-splitter-view .precrop-cell[data-cell-num="3"]').click();
  await sleep(280);
  await waitUiSettled(page);
  await snap("v13-precrop-splitter", "v1.3 Pre-Crop splitter");

  await page.locator("#precrop-back-btn").click();
  await page.locator("#bottom-sheet-root.is-open .upload-dropzone").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await sleep(320);

  // 5) [0.15] Карточка ошибки QuotaExceededError в шторке загрузки (живой пакетный импорт 2 фото)
  await seedShareTargetCache(page, 2);
  await page.goto(`${baseUrl}/?share-target=1`, { waitUntil: "load" });
  await page.locator("#bottom-sheet-root.is-open #share-btn-go").waitFor({ state: "visible" });
  await sleep(260);
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    /** @type {any} */ (window).__pozyOrigSetItem = orig;
    Storage.prototype.setItem = function patchedSetItem(k, v) {
      if (k === "posematch_calibrations_v1") {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return orig.call(this, k, v);
    };
  });
  await resetImageObserver(page);
  await markDynamicsStep(page);
  try {
    await page.locator("#share-btn-go").click();
    await page
      .locator("#bottom-sheet-root.is-open .upload-alert-card--danger")
      .waitFor({ state: "visible", timeout: 8_000 });
  } finally {
    await page.evaluate(() => {
      const orig = /** @type {any} */ (window).__pozyOrigSetItem;
      if (typeof orig === "function") {
        Storage.prototype.setItem = orig;
        delete (/** @type {any} */ (window).__pozyOrigSetItem);
      }
    });
  }
  await sleep(360);
  await waitUiSettled(page);
  await snap("v13-upload-sheet-quota-error", "v1.3 Upload sheet quota error");
  await page.keyboard.press("Escape");
  await sleep(220);
}

/**
 * Прогоняет шаг `[AI-45]` Калибровки после свежего импорта с авто-раздвижкой комка суставов.
 * @param {{
 *   page: import("@playwright/test").Page,
 *   snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void>
 * }} ctx
 */
export async function runCalibrationWaveASteps({ page, snap }) {
  const clumpedLandmarks = buildSeedLandmarks();
  // Сближаем левое запястье (15) и левое бедро (23) ближе 0.045, чтобы сработала живая авто-раздвижка
  const hip23 = clumpedLandmarks[23];
  clumpedLandmarks[15] = { x: hip23.x + 0.008, y: hip23.y - 0.012, z: 0, visibility: 0.99 };
  clumpedLandmarks[23] = { ...hip23, visibility: 1 };

  await page.evaluate(
    async ({ photoUrl, landmarks }) => {
      const storeUrl = new URL("./src/state/store.js", window.location.href).href;
      const { openCalibrationDraft } = await import(storeUrl);
      openCalibrationDraft({
        id: "qa-wave-a-unclump",
        name: "Уличная стойка",
        source: "upload",
        category: "saved",
        framing: "full",
        framingLabel: "Полный рост",
        favorite: false,
        isCustom: true,
        imageDataUrl: "",
        photoUrl,
        aspect: 0.75,
        landmarks: landmarks.map((p) => ({ ...p })),
        autoLandmarks: landmarks.map((p) => ({ ...p })),
        autoDetected: true,
        trackingMode: "skeleton",
        createdAt: Date.now()
      });
    },
    { photoUrl: QA_CUSTOM_POSE_PHOTO, landmarks: clumpedLandmarks }
  );

  await page
    .locator("#calib-unclump-pill:not([hidden])")
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(320);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("v13-calib-unclump-swap", "v1.3 Calib unclump + L/R");
}
