/** MutationObserver reset and steady-state wait helpers (pre-extracted from `visual-qa-probe.mjs`). */

/**
 * Installs or resets the in-page `MutationObserver` tracking `<img>` churn (direct & nested).
 * @param {import("@playwright/test").Page} page
 */
export async function resetImageObserver(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    if (w.__pozyQaObserver) w.__pozyQaObserver.disconnect();
    w.__pozyQaImgEvents = [];
    /** @param {Element} el */
    const desc = (el) => {
      const id = el.id ? `#${el.id}` : "";
      const raw = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
      const cls = raw.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
      return `${el.tagName.toLowerCase()}${id}${cls ? `.${cls}` : ""}`;
    };
    /** @param {Node} node @returns {HTMLImageElement[]} */
    const collectImgs = (node) => {
      if (!(node instanceof Element)) return [];
      /** @type {HTMLImageElement[]} */
      const out = [];
      if (node.tagName === "IMG") out.push(/** @type {HTMLImageElement} */ (node));
      if (node.querySelectorAll) node.querySelectorAll("img").forEach((img) => out.push(img));
      return out;
    };
    /** @param {HTMLImageElement} img */
    const imgSrc = (img) => img.currentSrc || img.getAttribute("src") || img.src || "";
    const obs = new MutationObserver((records) => {
      const ts = performance.now();
      for (const rec of records) {
        if (rec.type === "childList") {
          rec.removedNodes.forEach((n) => {
            for (const img of collectImgs(n)) {
              w.__pozyQaImgEvents.push({
                kind: "removed",
                src: imgSrc(img),
                selector: desc(img),
                ts
              });
            }
          });
          rec.addedNodes.forEach((n) => {
            for (const img of collectImgs(n)) {
              w.__pozyQaImgEvents.push({
                kind: "added",
                src: imgSrc(img),
                selector: desc(img),
                ts,
                complete: img.complete,
                naturalWidth: img.naturalWidth,
                insideSheet: Boolean(
                  img.closest(".sheet-bg, .bottom-sheet, #bottom-sheet, [role='dialog']")
                )
              });
            }
          });
        } else if (rec.type === "attributes" && rec.target instanceof HTMLImageElement) {
          const img = rec.target;
          w.__pozyQaImgEvents.push({
            kind: "attr",
            src: imgSrc(img),
            selector: desc(img),
            ts,
            complete: img.complete,
            naturalWidth: img.naturalWidth
          });
        }
      }
    });
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srcset"]
    });
    w.__pozyQaObserver = obs;
  });
}

/**
 * Waits for fonts, `<img>` decoding, and two animation frames before capturing a steady state.
 * @param {import("@playwright/test").Page} page
 */
export async function waitUiSettled(page) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready;
    const imgs = Array.from(document.querySelectorAll("img"));
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((res) => {
              img.addEventListener("load", res, { once: true });
              img.addEventListener("error", res, { once: true });
              setTimeout(res, 1500);
            })
      )
    );
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  });
}
