/**
 * Live Visual QA scenarios for `[WELCOME-V13-COMPACT]` (4 steps, 7 `V13_ONLY_STEPS`).
 * Drives real Welcome DOM controls and asserts 0 `getUserMedia` calls before Camera exit.
 */
import { WELCOME_SEEN_KEY } from "../src/core/welcomeLogic.js";
import { markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";

const OV = ".welcome-cinema-overlay";
const NEXT_SEL = `${OV} .wb-step-panel.is-active button.btn-pearl, ${OV} button[data-welcome-next], ${OV} button.btn-pearl`;
const SLIDER_SEL = `${OV} input.wb-match-slider, ${OV} #wb-match-slider, ${OV} input[type="range"]`;

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {import("@playwright/test").Page} page */
async function installGetUserMediaSpy(page) {
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__pozyQaGetUserMediaCalls = 0;
    const rejectMedia = async () => {
      w.__pozyQaGetUserMediaCalls += 1;
      throw new DOMException("Blocked in Welcome Visual QA", "NotAllowedError");
    };
    const fakeMedia = { getUserMedia: rejectMedia, enumerateDevices: async () => [] };
    try {
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: fakeMedia });
    } catch {
      if (navigator.mediaDevices) {
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: rejectMedia
        });
      }
    }
  });
}

/** @param {import("@playwright/test").Page} page @param {string} phase */
async function assertZeroCameraCalls(page, phase) {
  const calls = await page.evaluate(() =>
    Number(/** @type {any} */ (window).__pozyQaGetUserMediaCalls || 0)
  );
  if (calls !== 0) throw new Error(`Expected getUserMediaCalls === 0 (${phase}), got ${calls}`);
}

/** @param {import("@playwright/test").Page} page @param {string} stepId @param {number} [timeout] */
async function waitStep(page, stepId, timeout = 6_000) {
  await page.locator(`${OV}[data-active-step="${stepId}"]`).waitFor({ state: "visible", timeout });
}

/** @param {import("@playwright/test").Page} page @param {string} expectedStepId */
async function clickNextStep(page, expectedStepId) {
  await markDynamicsStep(page);
  const btn = page.locator(NEXT_SEL).locator("visible=true").first();
  await btn.waitFor({ state: "visible", timeout: 5_000 });
  await btn.click();
  await waitStep(page, expectedStepId);
}

/**
 * @param {import("@playwright/test").Page} page
 * @param {(id: string, label: string, meta?: Record<string, unknown>) => Promise<void>} snap
 * @param {string} id @param {string} label @param {number} [settleMs]
 */
async function captureStep(page, snap, id, label, settleMs = 320) {
  await sleep(settleMs);
  await waitUiSettled(page);
  await resetImageObserver(page);
  await snap(id, label, { allowToast: false });
}

/** @param {import("@playwright/test").Page} page @param {number} value */
async function setStep2Score(page, value) {
  const slider = page.locator(SLIDER_SEL).first();
  await slider.waitFor({ state: "visible", timeout: 5_000 });
  await slider.evaluate((el, v) => {
    const input = /** @type {HTMLInputElement} */ (el);
    input.value = String(v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

/** @param {import("@playwright/test").Page} page */
async function jumpReplayToStep4(page) {
  const stories = page.locator(`${OV} .wb-stories`).first();
  if ((await stories.count()) > 0 && (await stories.isVisible())) {
    const box = await stories.boundingBox();
    if (box && box.width > 0) {
      await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
      await sleep(220);
    }
  }
  for (let i = 0; i < 3; i += 1) {
    if ((await page.locator(OV).getAttribute("data-active-step")) === "v13-welcome-step4") return;
    const btn = page.locator(NEXT_SEL).locator("visible=true").first();
    await btn.waitFor({ state: "visible", timeout: 4_000 });
    await btn.click();
    await sleep(160);
  }
  await waitStep(page, "v13-welcome-step4");
}

/**
 * Runs all 7 compact Visual QA steps for `[WELCOME-V13-COMPACT]` and verifies 0 camera calls.
 * @param {import("@playwright/test").Page} page
 * @param {{ baseUrl: string, snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void> }} opts
 */
export async function runWelcomeV13Steps(page, { baseUrl, snap }) {
  await installGetUserMediaSpy(page);
  await page.goto(baseUrl, { waitUntil: "load" });
  await waitStep(page, "v13-welcome-step1", 10_000);
  await markDynamicsStep(page);
  await captureStep(page, snap, "v13-welcome-step1", "v1.3 Welcome Step 1 (Intro)", 320);
  await assertZeroCameraCalls(page, "Step 1");

  await clickNextStep(page, "v13-welcome-step2");
  await markDynamicsStep(page);
  await setStep2Score(page, 68);
  await page.waitForFunction((s) => !document.querySelector(`${s} .is-locked`), OV, {
    timeout: 4_000
  });
  await captureStep(page, snap, "v13-welcome-step2-aim", "v1.3 Welcome Step 2 (Aim 68%)", 300);

  await markDynamicsStep(page);
  await setStep2Score(page, 88);
  await page
    .locator(`${OV} .is-locked.is-captured`)
    .first()
    .waitFor({ state: "visible", timeout: 4_000 });
  await captureStep(page, snap, "v13-welcome-step2", "v1.3 Welcome Step 2 (Lock 88%)", 560);

  await markDynamicsStep(page);
  await setStep2Score(page, 42);
  await page
    .locator(`${OV} [data-s2-style="silhouette"], ${OV} [data-overlay-mode="silhouette"]`)
    .first()
    .click();
  await page.waitForFunction((s) => !document.querySelector(`${s} .is-locked`), OV, {
    timeout: 4_000
  });
  await captureStep(
    page,
    snap,
    "v13-welcome-step2-silhouette",
    "v1.3 Welcome Step 2 (Silhouette)",
    320
  );

  await clickNextStep(page, "v13-welcome-step3");
  await page.locator(`${OV} #wb-pozy-headphones`).waitFor({ state: "visible", timeout: 4_000 });
  await captureStep(page, snap, "v13-welcome-step3", "v1.3 Welcome Step 3 (Style & Sound)", 340);

  await clickNextStep(page, "v13-welcome-step4");
  await captureStep(page, snap, "v13-welcome-step4", "v1.3 Welcome Step 4 (Clean Start)", 340);
  await assertZeroCameraCalls(page, "Steps 1..4");

  await page.locator(`${OV} #wb-entry-ideas, ${OV} [data-welcome-exit="ideas"]`).first().click();
  await page.locator(OV).waitFor({ state: "hidden", timeout: 5_000 });
  await page.locator("#screen-ideas").waitFor({ state: "visible", timeout: 5_000 });
  if ((await page.evaluate((k) => localStorage.getItem(k), WELCOME_SEEN_KEY)) !== "1") {
    throw new Error(`Expected ${WELCOME_SEEN_KEY} === "1" after Step 4 exit`);
  }

  await page.locator('button.tab-btn[data-tab="settings"]').click();
  await page.locator("#screen-settings").waitFor({ state: "visible", timeout: 5_000 });
  await sleep(260);
  const replayBtn = page.locator('#screen-settings [data-action="replay-welcome"]').first();
  await replayBtn.scrollIntoViewIfNeeded();
  await replayBtn.click();
  await page.locator(OV).waitFor({ state: "visible", timeout: 5_000 });
  await jumpReplayToStep4(page);
  await markDynamicsStep(page);
  await captureStep(page, snap, "v13-welcome-replay", "v1.3 Welcome Replay (Settings)", 340);
  await assertZeroCameraCalls(page, "Settings Replay");
}
