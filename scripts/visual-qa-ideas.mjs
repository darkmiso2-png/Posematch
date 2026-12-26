/**
 * Live Visual QA scenarios for `[IDEAS-V13]` (`ideas` screen, Signature shelf/filter, and sheets).
 * Runs through real UI controllers in mode `Все` without bypassing `src/`.
 */
import { evaluateStepDynamics } from "./visual-qa-dynamics.mjs";
import { collectDynamicsSnapshot, markDynamicsStep } from "./visual-qa-dynamics-probe.mjs";
import { resetImageObserver, waitUiSettled } from "./visual-qa-probe.mjs";

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Clicks a live `.idea-cond-chip` inside the open sheet and verifies 1-tap mentor explanation
 * runs without emitting any toast notification.
 * @param {import("@playwright/test").Page} page
 */
async function verifyMentorConditionChip(page) {
  await markDynamicsStep(page);
  const chip = page.locator("#bottom-sheet-root.is-open .idea-cond-chip").first();
  await chip.waitFor({ state: "visible", timeout: 4_000 });
  await chip.click();
  await sleep(200);
  await page.waitForFunction(
    () => {
      const btn = document.querySelector("#bottom-sheet-root.is-open .idea-cond-chip");
      const strip = document.querySelector("#bottom-sheet-root.is-open .pozy-director-strip");
      return (
        btn?.getAttribute("aria-pressed") === "true" &&
        Boolean(strip?.classList.contains("is-explaining"))
      );
    },
    undefined,
    { timeout: 3_000 }
  );
  const mentorDyn = evaluateStepDynamics(await collectDynamicsSnapshot(page), {
    allowToast: false
  });
  if (mentorDyn.toastHygiene.violated) {
    throw new Error(
      `Toast leaked on .idea-cond-chip tap: ${mentorDyn.toastHygiene.texts.join(", ")}`
    );
  }
  await chip.click();
  await sleep(160);
  await page.waitForFunction(
    () => {
      const btn = document.querySelector("#bottom-sheet-root.is-open .idea-cond-chip");
      return btn?.getAttribute("aria-pressed") === "false";
    },
    undefined,
    { timeout: 3_000 }
  );
}

/**
 * Exercises right-swipe (+ В подборку), Undo rollback, Next button, and Undo again
 * so the surprise deck leaves zero lingering set items or open sheets.
 * @param {import("@playwright/test").Page} page
 */
async function exerciseSurpriseDeckControls(page) {
  const card = page.locator("#bottom-sheet-root.is-open .surprise-single-card");
  await card.waitFor({ state: "visible", timeout: 4_000 });
  const box = await card.boundingBox();
  if (!box) {
    throw new Error("Surprise deck card has no bounding box for swipe check");
  }

  const startX = box.x + box.width * 0.5;
  const startY = box.y + box.height * 0.45;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 115, startY, { steps: 6 });
  await page.mouse.up();
  await sleep(380);

  const undoBtn = page.locator("#bottom-sheet-root.is-open .surprise-head-undo");
  const setPill = page.locator("#bottom-sheet-root.is-open .surprise-set-pill");
  await undoBtn.waitFor({ state: "visible", timeout: 4_000 });
  await setPill.waitFor({ state: "visible", timeout: 4_000 });

  await undoBtn.click();
  await sleep(320);
  await setPill.waitFor({ state: "hidden", timeout: 4_000 });

  const rerollBtn = page.locator("#bottom-sheet-root.is-open .surprise-reroll-btn");
  await rerollBtn.click();
  await sleep(380);
  await undoBtn.waitFor({ state: "visible", timeout: 4_000 });

  await undoBtn.click();
  await sleep(320);
  await undoBtn.waitFor({ state: "hidden", timeout: 4_000 });

  await page.keyboard.press("Escape");
  await page.locator("#bottom-sheet-root.is-open").waitFor({ state: "hidden", timeout: 5_000 });
  await sleep(220);
}

/**
 * Verifies the live `Золотой стандарт` (`signature`) curated shelf (8 cards) and `★ Signature`
 * filter (25 packs), then cleanly returns to mode `Все` before opening the Hero sheet.
 * @param {import("@playwright/test").Page} page
 */
async function verifySignatureShelfAndFilter(page) {
  const sigShelf = page.locator('#screen-ideas .ideas-shelf[data-shelf="signature"]');
  await sigShelf.waitFor({ state: "visible", timeout: 4_000 });
  const shelfTitle = (await sigShelf.locator(".ideas-section-title").textContent()) || "";
  if (!shelfTitle.includes("Золотой стандарт")) {
    throw new Error(`Expected Signature shelf title «Золотой стандарт», got "${shelfTitle}"`);
  }
  const shelfCards = await sigShelf.locator(".ideas-shelf-card").count();
  if (shelfCards !== 8) {
    throw new Error(`Expected 8 curated cards in Signature shelf, got ${shelfCards}`);
  }

  const sigChip = page.locator('#screen-ideas .ideas-filter-chip[data-filter="signature"]');
  await sigChip.click();
  await sleep(220);
  await waitUiSettled(page);
  const sigPressed = await sigChip.getAttribute("aria-pressed");
  const filteredCards = await page
    .locator("#screen-ideas .ideas-filtered-view .idea-pack-card")
    .count();
  const emptyBoxes = await page.locator("#screen-ideas .ideas-state-box").count();
  if (sigPressed !== "true" || emptyBoxes > 0 || filteredCards !== 25) {
    throw new Error(
      `Signature filter check failed (pressed=${sigPressed}, cards=${filteredCards}, empty=${emptyBoxes})`
    );
  }

  await page.locator('#screen-ideas .ideas-filter-chip[data-filter="all"]').click();
  await page.locator("#screen-ideas .ideas-hero .ideas-hero-title").waitFor({
    state: "visible",
    timeout: 4_000
  });
  await sleep(220);
  await waitUiSettled(page);
}

/**
 * Runs the 4 `V13_ONLY_STEPS` captures and interactive checks for screen `ideas`.
 * @param {{
 *   page: import("@playwright/test").Page,
 *   snap: (id: string, label: string, meta?: Record<string, unknown>) => Promise<void>
 * }} ctx
 */
export async function runIdeasV13Steps({ page, snap }) {
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await snap("01-initial", "01 Initial", { keepBuffer: true });
  await snap("v13-ideas-home", "v1.3 Ideas editorial home");

  await verifySignatureShelfAndFilter(page);

  // Open Hero pack sheet cleanly after resetting observer/dynamics from filter verification
  await resetImageObserver(page);
  await markDynamicsStep(page);
  await page.locator(".ideas-hero .ideas-hero-title").click();
  await page
    .locator("#bottom-sheet-root.is-open .sheet")
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(360);
  await waitUiSettled(page);
  await snap("v13-ideas-pack-sheet", "v1.3 Ideas pack sheet", { allowToast: false });

  // Open first pose inside the pack sheet (reset observer after view swap to avoid teardown false positives)
  await markDynamicsStep(page);
  await page.locator("#bottom-sheet-root.is-open .pack-pose-tile").first().click();
  await page
    .locator("#bottom-sheet-root.is-open .pose-detail-stage")
    .waitFor({ state: "visible", timeout: 5_000 });
  await resetImageObserver(page);
  await sleep(320);
  await waitUiSettled(page);
  await snap("v13-ideas-pose-detail", "v1.3 Ideas pose detail", { allowToast: false });

  await verifyMentorConditionChip(page);

  // Go back to pack sheet and close cleanly before opening Surprise deck
  await page.locator("#bottom-sheet-root.is-open .pose-detail-back").click();
  await page
    .locator("#bottom-sheet-root.is-open .pack-pose-tile")
    .first()
    .waitFor({ state: "visible", timeout: 5_000 });
  await sleep(280);
  await page.keyboard.press("Escape");
  await page.locator("#bottom-sheet-root.is-open").waitFor({ state: "hidden", timeout: 5_000 });
  await sleep(260);

  // Open Surprise Tinder deck and capture settled initial state (reset after sheet mount swap)
  await markDynamicsStep(page);
  await page.locator(".ideas-surprise-btn").click();
  await page
    .locator("#bottom-sheet-root.is-open .surprise-deck-stage")
    .waitFor({ state: "visible", timeout: 5_000 });
  await resetImageObserver(page);
  await sleep(360);
  await waitUiSettled(page);
  await snap("v13-ideas-surprise-single", "v1.3 Ideas surprise deck", { allowToast: false });

  await exerciseSurpriseDeckControls(page);
}
