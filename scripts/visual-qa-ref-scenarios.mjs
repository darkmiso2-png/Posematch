/** Playwright scenarios for the local Read-Only reference app (pozy-moc), synced with Pozy PWA step IDs. */
import path from "node:path";
import { performance } from "node:perf_hooks";
import { evaluateStepDynamics } from "./visual-qa-dynamics.mjs";
import { collectDynamicsSnapshot, markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { waitUiSettled } from "./visual-qa-probe.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TINY_JPEG_B64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

/**
 * Seeds `pozy_my_packs_v1` matching `C:\Antigravity-ref\pozy-moc\src\utils\myPacksStorage.ts`.
 * @param {import("./visual-qa-checks.mjs").ScreenName} screen
 * @returns {Record<string, string>}
 */
export function buildRefStorageSeed(screen) {
  if (screen !== "poses") return {};
  return {
    pozy_my_packs_v1: JSON.stringify([
      {
        id: "pack-cinema-90s",
        source: "idea",
        ideaPackId: "pack-cinema-90s",
        title: "Кино 90-х · Улица",
        poses: [],
        createdAt: Date.now()
      }
    ])
  };
}

/**
 * Opens the target tab inside `pozy-moc` starting from `#screen-camera`.
 * @param {import("@playwright/test").Page} page
 * @param {string} baseUrl
 * @param {"poses" | "ideas" | "gallery" | "settings"} screen
 */
async function openMocTab(page, baseUrl, screen) {
  await page.goto(baseUrl, { waitUntil: "load" });
  const cta = page.locator(".cam-nopose-cta");
  await cta.waitFor({ state: "visible", timeout: 15_000 });
  await cta.click();
  await page.locator("#screen-poses.is-active").waitFor({ state: "visible", timeout: 8_000 });
  if (screen !== "poses") {
    /** @type {Record<string, string>} */
    const tabLabels = { ideas: "Идеи", gallery: "Галерея", settings: "Настройки" };
    await page.locator("button.tab-btn", { hasText: tabLabels[screen] }).first().click();
    await page.locator(`#screen-${screen}.is-active`).waitFor({ state: "visible", timeout: 8_000 });
  }
  await waitUiSettled(page);
  await sleep(180);
}

/**
 * Creates a custom pose inside `pozy-moc` via upload sheet -> calibration (and optionally saves it).
 * @param {import("@playwright/test").Page} page
 * @param {boolean} saveAndReturnToPoses
 */
async function uploadCustomPoseInMoc(page, saveAndReturnToPoses) {
  await page.locator(".upload-pill-btn").first().click();
  await page
    .locator(".sheet-bg.is-open input[type='file']")
    .waitFor({ state: "attached", timeout: 5_000 });
  await page.locator(".sheet-bg.is-open input[type='file']").setInputFiles({
    name: "qa-ref-pose.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(TINY_JPEG_B64, "base64")
  });
  await page
    .locator("#screen-calibration.is-active")
    .waitFor({ state: "visible", timeout: 12_000 });
  await page
    .locator(".calib-save-btn:not([disabled])")
    .waitFor({ state: "visible", timeout: 12_000 });
  await sleep(320);
  if (saveAndReturnToPoses) {
    await page.locator(".calib-save-btn").click();
    await page.locator("#screen-poses.is-active").waitFor({ state: "visible", timeout: 8_000 });
    await waitUiSettled(page);
    await sleep(220);
  }
}

/**
 * Captures baseline PNGs and Level-2 dynamics profile for one screen in `pozy-moc`.
 * @param {{
 *   page: import("@playwright/test").Page,
 *   screen: import("./visual-qa-checks.mjs").ScreenName,
 *   baseUrl: string,
 *   outDir: string,
 *   burst: boolean
 * }} ctx
 * @returns {Promise<{ screen: import("./visual-qa-checks.mjs").ScreenName, capturedAt: string, steps: Record<string, { fileName: string, dynamics: import("./visual-qa-dynamics.mjs").StepDynamicsSummary }> }>}
 */
export async function runRefScreenScenario({ page, screen, baseUrl, outDir, burst }) {
  /** @type {Record<string, { fileName: string, dynamics: import("./visual-qa-dynamics.mjs").StepDynamicsSummary }>} */
  const steps = {};

  /**
   * @param {string} id
   * @param {{ allowToast?: boolean, keepBuffer?: boolean, burstIntermediate?: boolean }} [opts]
   */
  const snap = async (id, opts = {}) => {
    const fileName = `${id}.png`;
    await page.screenshot({ path: path.join(outDir, fileName), animations: "allow" });
    const rawDyn = await collectDynamicsSnapshot(page, { keepBuffer: Boolean(opts.keepBuffer) });
    steps[id] = {
      fileName,
      dynamics: evaluateStepDynamics(rawDyn, {
        allowToast: Boolean(opts.allowToast),
        burstIntermediate: Boolean(opts.burstIntermediate)
      })
    };
  };

  if (screen === "poses") {
    await openMocTab(page, baseUrl, "poses");
    await markDynamicsStep(page);
    await snap("01-initial");

    await markDynamicsStep(page);
    await page.locator(".pose-card .pose-stage-btn").nth(1).click();
    const tTap = performance.now();
    if (burst) {
      await snap("02-tap-t0", { keepBuffer: true, burstIntermediate: true });
      await sleep(Math.max(0, 60 - (performance.now() - tTap)));
      await snap("03-tap-t60ms", { keepBuffer: true, burstIntermediate: true });
      await sleep(Math.max(0, 250 - (performance.now() - tTap)));
      await snap("04-tap-t250ms");
    } else {
      await sleep(250);
      await snap("02-tap-settled");
    }

    await markDynamicsStep(page);
    await page.locator(".series-trigger-btn").click();
    await page.locator(".pose-card .pose-stage-btn").nth(0).click();
    await page.locator(".pose-card .pose-stage-btn").nth(1).click();
    await sleep(220);
    await snap("05-series-mode");

    await page.locator(".series-dock-wrap .series-cancel-btn").click();
    await sleep(280);

    await uploadCustomPoseInMoc(page, true);
    await page.locator(".filter-row .pill-chip").first().click();
    await sleep(220);
    await markDynamicsStep(page);
    const moreBtn = page.locator(".pose-more-btn").first();
    if ((await moreBtn.count()) > 0 && (await moreBtn.isVisible())) {
      await moreBtn.click();
      await page.locator(".sheet-bg.is-open .sheet").waitFor({ state: "visible", timeout: 5_000 });
      await sleep(360);
      await snap("06-pose-options-sheet");
      await page.locator(".sheet-bg.is-open .pose-opt-close").first().click();
      await sleep(360);
    }

    await markDynamicsStep(page);
    const packCard = page.locator(".my-pack-card").first();
    if ((await packCard.count()) > 0 && (await packCard.isVisible())) {
      await packCard.click();
      await page.locator(".sheet-bg.is-open .sheet").waitFor({ state: "visible", timeout: 5_000 });
      await sleep(360);
      await waitUiSettled(page);
      await snap("07-user-pack-sheet");
      await page.locator(".sheet-bg.is-open .pose-opt-close").first().click();
      await sleep(360);
    }

    await markDynamicsStep(page);
    await page.locator(".pose-card .fav-dot").first().click();
    await sleep(120);
    await page.locator(".filter-row .pill-chip").nth(2).click();
    await sleep(240);
    await snap("08-fav-and-filter", { allowToast: false });
  } else if (screen === "ideas") {
    await openMocTab(page, baseUrl, "ideas");
    await markDynamicsStep(page);
    await snap("01-initial");

    await markDynamicsStep(page);
    await page.locator(".ideas-filter-chip").nth(1).click();
    await sleep(220);
    await page.locator(".idea-pack-card, .ideas-hero").first().click();
    await page.locator(".sheet-bg.is-open .sheet").waitFor({ state: "visible", timeout: 5_000 });
    await sleep(360);
    await waitUiSettled(page);
    await snap("02-idea-pack-sheet");
  } else if (screen === "settings") {
    await openMocTab(page, baseUrl, "settings");
    await markDynamicsStep(page);
    await snap("01-initial");

    await markDynamicsStep(page);
    await page.locator(".coating-lens-btn:has(.coating-lens--sakura)").click();
    await sleep(320);
    await page.locator(".privacy-badge").click();
    await page.locator(".sheet-bg.is-open .sheet").waitFor({ state: "visible", timeout: 5_000 });
    await sleep(360);
    await snap("02-privacy-sheet");

    await page.locator(".sheet-bg.is-open .privacy-sheet-btn").click();
    await sleep(360);
    await markDynamicsStep(page);
    await page.locator('#screen-settings button[role="switch"]').first().click();
    await sleep(160);
    await page
      .locator('#screen-settings .seg-track button[role="radio"]:not([disabled])')
      .nth(1)
      .click();
    await sleep(240);
    await snap("03-toggles-and-segments", { allowToast: false });
  } else if (screen === "gallery") {
    await openMocTab(page, baseUrl, "gallery");
    await markDynamicsStep(page);
    await snap("01-initial");
  } else if (screen === "calibration") {
    await openMocTab(page, baseUrl, "poses");
    await uploadCustomPoseInMoc(page, false);
    await waitUiSettled(page);
    await markDynamicsStep(page);
    await snap("01-initial");

    await markDynamicsStep(page);
    await page.locator(".calib-layer-btn", { hasText: "Призрак" }).first().click();
    await sleep(220);
    await snap("02-layer-ghost");
  }

  return { screen, capturedAt: new Date().toISOString(), steps };
}
