import path from "node:path";
import { performance } from "node:perf_hooks";
import { evaluateStepTelemetry } from "./visual-qa-checks.mjs";
import { evaluateStepDynamics } from "./visual-qa-dynamics.mjs";
import { collectDynamicsSnapshot, markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { collectDomSnapshot, resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";
import { seedCalibrationCutoutInPage } from "./visual-qa-seed.mjs";
import {
  runCalibrationBasket2Steps,
  runCameraBasket2Steps,
  runGalleryBasket2Steps
} from "./visual-qa-basket2.mjs";
import { runCalibrationWaveASteps, runPosesWaveASteps } from "./visual-qa-wave-a.mjs";
import {
  runCalibrationWaveBSteps,
  runCameraWaveBSteps,
  runGalleryWaveBSteps
} from "./visual-qa-wave-b.mjs";
export { buildScreenStorageSeed, buildSeedLandmarks } from "./visual-qa-seed.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits for finite animations on the floating tab bar and sliding pill.
 * @param {import("@playwright/test").Page} page
 */
async function waitTabBarAnimations(page) {
  await waitUiSettled(page);
  await page.evaluate(async () => {
    const anims = ["#floating-tab-bar", "#floating-tab-bar .tab-sliding-pill"]
      .map((sel) => document.querySelector(sel))
      .flatMap((el) => (el ? el.getAnimations() : []))
      .filter((a) => a.effect?.getComputedTiming?.().iterations !== Infinity);
    if (anims.length > 0) {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      await Promise.race([
        Promise.all(anims.map((a) => a.finished.catch(() => {}))),
        new Promise((res) => {
          timer = setTimeout(res, 500);
        })
      ]);
      clearTimeout(timer);
    }
    await new Promise((res) => requestAnimationFrame(res));
  });
}

/**
 * Navigates from initial camera fallback overlay to the requested tab screen.
 * @param {import("@playwright/test").Page} page
 * @param {string} baseUrl
 * @param {"hub" | "ideas" | "gallery" | "settings"} tabId
 */
async function openTabScreen(page, baseUrl, tabId) {
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.locator("#btn-fallback-hub").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator("#btn-fallback-hub").click();
  await page.locator("#screen-hub").waitFor({ state: "visible", timeout: 5_000 });
  await waitTabBarAnimations(page);
  if (tabId !== "hub") {
    await page.locator(`button.tab-btn[data-tab="${tabId}"]`).click();
    await page.locator(`#screen-${tabId}`).waitFor({ state: "visible", timeout: 5_000 });
    await waitTabBarAnimations(page);
  }
  await waitUiSettled(page);
}

/**
 * Executes a single screen scenario inside an isolated Playwright Page.
 * @param {{
 *   page: import("@playwright/test").Page,
 *   screen: import("./visual-qa-checks.mjs").ScreenName,
 *   baseUrl: string,
 *   outDir: string,
 *   relDir: string,
 *   burst: boolean,
 *   runtimeErrors: string[]
 * }} ctx
 * @returns {Promise<import("./visual-qa-checks.mjs").ScreenRunReport>}
 */
export async function runScreenScenario(ctx) {
  const { page, screen, baseUrl, outDir, relDir, burst, runtimeErrors } = ctx;
  /** @type {import("./visual-qa-checks.mjs").CapturedStepRecord[]} */
  const steps = [];

  /**
   * @param {string} id
   * @param {string} label
   * @param {{ targetDtMs?: number | null, actualDtMs?: number | null, note?: string, allowToast?: boolean, keepBuffer?: boolean, burstIntermediate?: boolean }} [meta]
   */
  const snap = async (id, label, meta = {}) => {
    const fileName = `${id}.png`;
    await page.screenshot({ path: path.join(outDir, fileName), animations: "allow" });
    const dto = await collectDomSnapshot(page, screen);
    const telemetry = evaluateStepTelemetry(dto, runtimeErrors);
    const rawDyn = await collectDynamicsSnapshot(page, { keepBuffer: Boolean(meta.keepBuffer) });
    const dynamics = evaluateStepDynamics(rawDyn, {
      allowToast: Boolean(meta.allowToast),
      burstIntermediate: Boolean(meta.burstIntermediate)
    });
    steps.push({
      id,
      label,
      filePath: `${relDir}/${fileName}`,
      targetDtMs: meta.targetDtMs ?? null,
      actualDtMs: meta.actualDtMs ?? null,
      note: meta.note || "ok",
      telemetry,
      dynamics
    });
  };

  /** @param {string} id @param {string} label @param {string} note */
  const skip = (id, label, note) => {
    steps.push({
      id,
      label,
      filePath: null,
      targetDtMs: null,
      actualDtMs: null,
      skipped: true,
      note,
      telemetry: null
    });
  };

  if (screen === "poses") {
    await openTabScreen(page, baseUrl, "hub");
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await snap("01-initial", "01 Initial");

    await resetImageObserver(page);
    await markDynamicsStep(page);
    await page.locator(".pose-card .pose-stage-btn").nth(1).click();
    const tTap = performance.now();
    if (burst) {
      await snap("02-tap-t0", "02 Tap t0", {
        targetDtMs: 0,
        actualDtMs: performance.now() - tTap,
        keepBuffer: true,
        burstIntermediate: true
      });
      await sleep(Math.max(0, 60 - (performance.now() - tTap)));
      await snap("03-tap-t60ms", "03 Tap +60ms", {
        targetDtMs: 60,
        actualDtMs: performance.now() - tTap,
        keepBuffer: true,
        burstIntermediate: true
      });
      await sleep(Math.max(0, 250 - (performance.now() - tTap)));
      await snap("04-tap-t250ms", "04 Tap +250ms", {
        targetDtMs: 250,
        actualDtMs: performance.now() - tTap
      });
    } else {
      await sleep(250);
      await snap("02-tap-settled", "02 Tap settled", {
        targetDtMs: 250,
        actualDtMs: performance.now() - tTap,
        note: "--no-burst"
      });
    }

    await resetImageObserver(page);
    await markDynamicsStep(page);
    await page.locator("#poses-btn-series").click();
    await sleep(260);
    await page.locator(".pose-card .pose-stage-btn").nth(0).click();
    await sleep(260);
    await page.locator(".pose-card .pose-stage-btn").nth(1).click();
    await sleep(220);
    await snap("05-series-mode", "05 Series mode");

    await page.locator(".series-dock-wrap .series-cancel-btn").click();
    await sleep(280);

    await resetImageObserver(page);
    await markDynamicsStep(page);
    const moreBtn = page.locator(".pose-more-btn").first();
    if ((await moreBtn.count()) > 0 && (await moreBtn.isVisible())) {
      await moreBtn.click();
      await page.locator("#bottom-sheet-root.is-open .sheet").waitFor({ state: "visible" });
      await sleep(360);
      await snap("06-pose-options-sheet", "06 Pose options sheet");
      await page.keyboard.press("Escape");
      await sleep(360);
    } else {
      skip("06-pose-options-sheet", "06 Pose options sheet", "Кнопка ⋮ не найдена");
    }

    await resetImageObserver(page);
    await markDynamicsStep(page);
    const packCard = page.locator(".my-pack-card").first();
    if ((await packCard.count()) > 0 && (await packCard.isVisible())) {
      await packCard.click();
      await page.locator("#bottom-sheet-root.is-open .sheet").waitFor({ state: "visible" });
      await sleep(360);
      await waitUiSettled(page);
      await snap("07-user-pack-sheet", "07 User pack sheet");
      await page.keyboard.press("Escape");
      await sleep(360);
    } else {
      skip("07-user-pack-sheet", "07 User pack sheet", "Полка «Мои подборки» не найдена");
    }

    await resetImageObserver(page);
    await markDynamicsStep(page);
    await page.locator(".pose-card .fav-dot").first().click();
    await sleep(120);
    await page.locator(".filter-row .pill-chip").nth(2).click();
    await sleep(240);
    await snap("08-fav-and-filter", "08 Fav + filter", { allowToast: false });
    await runPosesWaveASteps({ page, baseUrl, snap });
  } else if (screen === "ideas") {
    await openTabScreen(page, baseUrl, "ideas");
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await snap("01-initial", "01 Initial");
    await markDynamicsStep(page);
    await page.locator(".ideas-filter-chip").nth(1).click();
    await sleep(220);
    await resetImageObserver(page);
    await page.locator(".idea-pack-card, .ideas-hero").first().click();
    await page.locator("#bottom-sheet-root.is-open .sheet").waitFor({ state: "visible" });
    await sleep(360);
    await waitUiSettled(page);
    await snap("02-idea-pack-sheet", "02 Idea pack sheet");
  } else if (screen === "settings") {
    await openTabScreen(page, baseUrl, "settings");
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await snap("01-initial", "01 Initial");
    await markDynamicsStep(page);
    await page.locator('.coating-lens-btn[data-coating="sakura"]').click();
    await sleep(320);
    await page.locator(".privacy-badge").click();
    await page.locator("#bottom-sheet-root.is-open .sheet").waitFor({ state: "visible" });
    await sleep(360);
    await snap("02-privacy-sheet", "02 Coating sakura + privacy sheet");
    await page.keyboard.press("Escape");
    await sleep(360);
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await page.locator('#screen-settings button[role="switch"]').first().click();
    await sleep(160);
    await page
      .locator('#screen-settings .seg-track button[role="radio"]:not([disabled])')
      .nth(1)
      .click();
    await sleep(240);
    await snap("03-toggles-and-segments", "03 Toggles + segments", { allowToast: false });
  } else if (screen === "gallery") {
    await openTabScreen(page, baseUrl, "gallery");
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await snap("01-initial", "01 Initial");
    await runGalleryWaveBSteps({ page, snap });
    await runGalleryBasket2Steps({ page, snap });
  } else if (screen === "camera") {
    await runCameraWaveBSteps({ page, baseUrl, snap });
    await runCameraBasket2Steps({ page, snap });
  } else if (screen === "calibration") {
    await openTabScreen(page, baseUrl, "hub");
    await seedCalibrationCutoutInPage(page);
    await page.locator(".pose-more-btn").first().click();
    await page.locator("#bottom-sheet-root.is-open .pose-opt-row.is-coating").first().click();
    await page.locator("#screen-calibration").waitFor({ state: "visible", timeout: 5_000 });
    await sleep(300);
    await waitUiSettled(page);
    await resetImageObserver(page);
    await markDynamicsStep(page);
    await snap("01-initial", "01 Initial", { keepBuffer: true });
    await snap("v13-calib-mode-skeleton", "v1.3 Mode skeleton");

    await markDynamicsStep(page);
    await page.locator('.calib-layer-btn[data-layer="ghost"]').click();
    await sleep(280);
    await waitUiSettled(page);
    await snap("02-layer-ghost", "02 Ghost layer", { keepBuffer: true });
    await snap("v13-calib-ghost-raster", "v1.3 Ghost raster");

    await markDynamicsStep(page);
    await page.locator("#calib-mode-silhouette").click();
    await sleep(320);
    await waitUiSettled(page);
    await snap("v13-calib-mode-silhouette", "v1.3 Mode silhouette");
    await runCalibrationWaveASteps({ page, snap });
    await runCalibrationWaveBSteps({ page, snap });
    await runCalibrationBasket2Steps({ page, snap });
  }

  return { screen, steps, runtimeErrors: [...runtimeErrors] };
}
