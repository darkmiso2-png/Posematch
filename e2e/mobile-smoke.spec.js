import { expect, test } from "@playwright/test";

const MEDIAPIPE_STUB_ESM = `
export const FilesetResolver = {
  async forVisionTasks() {
    return {};
  }
};

export const PoseLandmarker = {
  async createFromOptions() {
    return {
      detect() {
        return { landmarks: [], worldLandmarks: [] };
      },
      detectForVideo() {
        return { landmarks: [], worldLandmarks: [] };
      },
      async setOptions() {},
      close() {}
    };
  }
};

export const FaceLandmarker = {
  async createFromOptions() {
    return {
      detect() {
        return { faceLandmarks: [] };
      },
      detectForVideo() {
        return { faceLandmarks: [] };
      },
      async setOptions() {},
      close() {}
    };
  }
};
`;

const TABS = [
  { id: "hub", label: "Позы", screenSelector: "#screen-hub" },
  { id: "ideas", label: "Идеи", screenSelector: "#screen-ideas" },
  { id: "gallery", label: "Галерея", screenSelector: "#screen-gallery" },
  { id: "settings", label: "Настройки", screenSelector: "#screen-settings" }
];

test.describe("Pozy mobile smoke (390x844)", () => {
  test("loads cleanly, keeps .topbar hidden, stabilizes .tab-bar and has zero horizontal overflow", async ({
    page
  }) => {
    /** @type {string[]} */
    const consoleErrors = [];
    /** @type {string[]} */
    const pageErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.route(
      /^https:\/\/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision/,
      async (route) => {
        await route.fulfill({
          status: 200,
          headers: {
            "Access-Control-Allow-Origin": "*"
          },
          contentType: "application/javascript; charset=utf-8",
          body: MEDIAPIPE_STUB_ESM
        });
      }
    );

    await page.goto("/", { waitUntil: "load" });
    expect(consoleErrors, `Console errors on load: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(pageErrors, `Page errors on load: ${pageErrors.join(" | ")}`).toEqual([]);

    // Verify .topbar is hidden (display: none / hidden attribute)
    const topbar = page.locator(".topbar");
    await expect(topbar).toBeHidden();
    const topbarDisplay = await topbar.evaluate((el) => window.getComputedStyle(el).display);
    expect(topbarDisplay).toBe("none");

    // Navigate from initial camera screen (fallback overlay in headless) to «Позы» (hub)
    const fallbackHubBtn = page.locator("#btn-fallback-hub");
    await expect(fallbackHubBtn).toBeVisible({ timeout: 10_000 });
    await fallbackHubBtn.click();

    const tabBar = page.locator(".tab-bar");
    await expect(page.locator("#screen-hub")).toBeVisible();
    await expect(tabBar).toBeVisible();

    // Wait for .tab-wrap entrance transition (translateY 130px -> 0) to settle before measuring baseline
    await page.locator("#floating-tab-bar").evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((anim) => anim.finished.catch(() => {})));
    });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );

    const baselineBox = await tabBar.boundingBox();
    expect(baselineBox).not.toBeNull();
    if (!baselineBox) throw new Error("Expected .tab-bar boundingBox to be non-null");
    expect(baselineBox.height).toBeGreaterThan(0);

    for (const tab of TABS) {
      const btn = tabBar.locator(`button.tab-btn[data-tab="${tab.id}"]`);
      await expect(btn).toBeVisible();
      await expect(btn).toHaveText(tab.label);
      await btn.click();

      await expect(page.locator(tab.screenSelector)).toBeVisible();
      await expect(btn).toHaveAttribute("aria-current", "page");
      await expect(topbar).toBeHidden();

      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );

      const box = await tabBar.boundingBox();
      expect(box).not.toBeNull();
      if (!box) throw new Error(`Expected .tab-bar boundingBox on tab "${tab.id}"`);

      expect(Math.abs(box.height - baselineBox.height)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.y - baselineBox.y)).toBeLessThanOrEqual(0.5);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    }

    expect(consoleErrors, `Unexpected console.error: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(pageErrors, `Unexpected pageerror: ${pageErrors.join(" | ")}`).toEqual([]);
  });
});
