/**
 * Live Visual QA scenarios for `[WELCOME-V13-COMPACT]` (4 steps + Settings replay + 3-step Tour, 11 `V13_ONLY_STEPS`).
 * Drives real Welcome & Tour DOM controls and asserts 0 `getUserMedia` calls before Camera exit.
 */
import { decodeStockPhotoLandmarks } from "../src/core/stockPhotoCatalog.js";
import { WELCOME_AUDIO_POSE } from "../src/core/welcomeContentData.js";
import { WELCOME_AUDIO_LIMB_ORDER, WELCOME_SEEN_KEY } from "../src/core/welcomeLogic.js";
import { markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";

const OV = ".welcome-cinema-overlay";
const NEXT_SEL = `${OV} .wb-step-panel.is-active button.btn-pearl, ${OV} button[data-welcome-next], ${OV} button.btn-pearl`;
const SLIDER_SEL = `${OV} input.wb-match-slider, ${OV} #wb-match-slider, ${OV} input[type="range"]`;

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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

/**
 * Drags an active Tour Audio limb handle into its calibrated target angle (with arc-sweep fallback).
 * @param {import("@playwright/test").Page} page
 * @param {import("../src/core/welcomeLogic.js").WelcomeAudioLimbId} limbId
 * @param {import("../src/core/types.js").JointPoint[]} audioLms
 */
async function lockTourAudioLimb(page, limbId, audioLms) {
  if ((await page.locator(`${OV} .is-locked`).count()) > 0) return;
  const handle = page.locator(`${OV} [data-limb-handle="${limbId}"]`).first();
  await handle.waitFor({ state: "visible", timeout: 4_000 });
  const hBox = await handle.boundingBox();
  if (!hBox) throw new Error(`Missing boundingBox for Tour Audio handle "${limbId}"`);

  const rect = await page.evaluate((ovSel) => {
    const img = document.querySelector(`${ovSel} #wb-s5-photo, ${ovSel} .wb-s5-photo`);
    const pad = document.querySelector(`${ovSel} #wb-s5-pose-pad, ${ovSel} .wb-s5-pose-pad`);
    const ir = img ? img.getBoundingClientRect() : null;
    const r = ir && ir.width > 20 && ir.height > 20 ? ir : pad?.getBoundingClientRect();
    return r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
  }, OV);
  if (!rect) throw new Error("Missing Tour Audio stage rect for limb drag");

  const { pivot: pIdx, end: eIdx } = WELCOME_AUDIO_POSE.limbs[limbId];
  const [hx, hy] = [hBox.x + hBox.width * 0.5, hBox.y + hBox.height * 0.5];
  const [px, py] = [
    rect.left + audioLms[pIdx].x * rect.width,
    rect.top + audioLms[pIdx].y * rect.height
  ];
  const [tx, ty] = [
    clamp(rect.left + audioLms[eIdx].x * rect.width, 8, 382),
    clamp(rect.top + audioLms[eIdx].y * rect.height, 8, 836)
  ];

  await page.mouse.move(hx, hy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.up();
  await sleep(120);

  if ((await handle.count()) > 0 && (await page.locator(`${OV} .is-locked`).count()) === 0) {
    const radLen = clamp(Math.hypot(hx - px, hy - py), 44, 115);
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg * Math.PI) / 180;
      await page.mouse.move(
        clamp(px + Math.cos(a) * radLen, 8, 382),
        clamp(py + Math.sin(a) * radLen, 8, 836)
      );
      if ((await handle.count()) === 0 || (await page.locator(`${OV} .is-locked`).count()) > 0) {
        break;
      }
    }
    await page.mouse.up();
    await sleep(120);
  }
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
 * Runs all 11 Visual QA steps for `[WELCOME-V13-COMPACT]` (7 compact + 4 Tour) and verifies 0 camera calls.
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

  // Voluntary 3-step Tour from Settings (Advice 2x2 -> Audio 2/4 & 4/4 -> X-Ray 81%)
  await page.locator(`${OV} #wb-skip-btn, ${OV} .wb-skip-btn`).first().click();
  await page.locator(OV).waitFor({ state: "hidden", timeout: 5_000 });
  await page.locator("#screen-settings").waitFor({ state: "visible", timeout: 5_000 });
  const tourBtn = page.locator('#screen-settings [data-action="open-pozy-tour"]').first();
  await tourBtn.scrollIntoViewIfNeeded();
  await markDynamicsStep(page);
  await tourBtn.click();
  await waitStep(page, "v13-tour-tips", 5_000);
  await captureStep(page, snap, "v13-tour-tips", "v1.3 Tour 1/3 (Advice 2x2)", 340);

  await clickNextStep(page, "v13-tour-audio");
  await sleep(280);
  await waitUiSettled(page);
  if ((await page.locator(`${OV} .is-locked`).count()) > 0) {
    await page.locator(`${OV} #wb-audio-reroll-2d`).first().click();
    await sleep(220);
  }
  const audioLms = decodeStockPhotoLandmarks(WELCOME_AUDIO_POSE.photoUrl, "full");
  await markDynamicsStep(page);
  await lockTourAudioLimb(page, WELCOME_AUDIO_LIMB_ORDER[0], audioLms);
  await lockTourAudioLimb(page, WELCOME_AUDIO_LIMB_ORDER[1], audioLms);
  if ((await page.locator(`${OV} .is-locked`).count()) > 0) {
    throw new Error("Tour Audio entered .is-locked prematurely at 2/4");
  }
  await captureStep(page, snap, "v13-tour-audio-aim", "v1.3 Tour 2/3 (Audio 2/4)", 280);

  await markDynamicsStep(page);
  await lockTourAudioLimb(page, WELCOME_AUDIO_LIMB_ORDER[2], audioLms);
  await lockTourAudioLimb(page, WELCOME_AUDIO_LIMB_ORDER[3], audioLms);
  await page.locator(`${OV} .is-locked`).first().waitFor({ state: "visible", timeout: 4_000 });
  await captureStep(page, snap, "v13-tour-audio", "v1.3 Tour 2/3 (Audio 4/4)", 380);

  await clickNextStep(page, "v13-tour-xray");
  await captureStep(page, snap, "v13-tour-xray", "v1.3 Tour 3/3 (X-Ray 81%)", 420);
  await assertZeroCameraCalls(page, "Settings Voluntary Tour");
}
