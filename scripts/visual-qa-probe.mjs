/** Self-contained browser-side MutationObserver and DOM-telemetry DTO probe (no closures). */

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

/**
 * Collects a serializable visible-DOM + MutationObserver DTO inside Chromium (strictly closure-free).
 * @param {import("@playwright/test").Page} page
 * @param {string} screen
 * @returns {Promise<import("./visual-qa-checks.mjs").DomTelemetrySnapshot>}
 */
export async function collectDomSnapshot(page, screen) {
  return page.evaluate((screenName) => {
    const w = /** @type {any} */ (window);
    const imgMutations = Array.isArray(w.__pozyQaImgEvents) ? w.__pozyQaImgEvents.splice(0) : [];
    const vw = window.innerWidth || 390;

    /** @param {Element} el */
    const desc = (el) => {
      const id = el.id ? `#${el.id}` : "";
      const raw = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
      const cls = raw.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
      return `${el.tagName.toLowerCase()}${id}${cls ? `.${cls}` : ""}`;
    };

    /** @param {Element | null} el */
    const isVisible = (el) => {
      if (!el || !(el instanceof Element)) return false;
      /** @type {Element | null} */
      let cur = el;
      while (cur && cur !== document.documentElement) {
        if (cur instanceof HTMLElement && cur.hidden) return false;
        const st = getComputedStyle(cur);
        if (st.display === "none" || st.visibility === "hidden" || st.visibility === "collapse") {
          return false;
        }
        const cl = cur.classList;
        if (
          (cl.contains("screen") && !cl.contains("active")) ||
          (cl.contains("sheet-bg") && !cl.contains("is-open")) ||
          (cl.contains("series-dock-wrap") && cl.contains("is-hidden")) ||
          (cl.contains("tab-wrap") && cl.contains("is-hidden")) ||
          (cl.contains("deep-mist-overlay") && !cl.contains("is-active")) ||
          cl.contains("ambient-bg")
        ) {
          return false;
        }
        cur = cur.parentElement;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    /** @param {Element} el */
    const zoneOf = (el) => {
      if (el.closest(".sheet-bg.is-open")) return "sheet";
      if (el.closest("#floating-tab-bar, .tab-bar")) return "tabBar";
      if (el.closest("#screen-hub")) return "poses";
      if (el.closest("#screen-ideas")) return "ideas";
      if (el.closest("#screen-settings")) return "settings";
      if (el.closest("#screen-gallery")) return "gallery";
      if (el.closest("#screen-calibration")) return "calibration";
      if (el.closest("#screen-camera")) return "camera";
      return screenName;
    };

    /** @param {Element} el */
    const countTextLines = (el) => {
      const ys = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent || !n.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const rect of Array.from(range.getClientRects())) {
          if (
            rect.width > 0.5 &&
            rect.height > 0.5 &&
            !ys.some((y) => Math.abs(y - rect.top) <= 2)
          ) {
            ys.push(rect.top);
          }
        }
      }
      return Math.max(1, ys.length);
    };

    const openSheet = document.querySelector(
      '.sheet-bg.is-open .sheet, .sheet-bg.is-open [role="dialog"], .bottom-sheet.is-open'
    );
    const scopeRoot = openSheet || document.body;

    const textSel =
      ".pose-title,.pose-sub,.my-pack-title,.my-pack-sub,.btn-pearl,.filter-chip,.ideas-filter-chip,.pose-opt-row b,.pose-opt-row span,.hub-count,.series-trigger-btn,.tab-lbl,.set-title,.seg-item,.calib-layer-btn,.calib-framing-btn,.calib-tool-btn,.ideas-hero-cta,.ideas-hero-title,.idea-pack-title,.idea-pack-sub,.gal-meta-title,.gal-stage-chip";
    const textNodes = [];
    for (const el of Array.from(scopeRoot.querySelectorAll(textSel))) {
      if (!isVisible(el)) continue;
      const isBtnPearl = el.classList.contains("btn-pearl");
      textNodes.push({
        selector: desc(el),
        text: el.textContent || "",
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        isBtnPearl,
        lineCount: isBtnPearl ? countTextLines(el) : 1
      });
    }

    const repeatSel =
      ".pose-card,.my-pack-stack,.idea-pack-card,.ideas-shelf,.ideas-shelf-card,.ideas-shelf-head,.pack-pose-tile,.gal-thumb,[role='listitem']";
    const actionNodes = [];
    for (const el of Array.from(scopeRoot.querySelectorAll("button,[role='button'],a[href]"))) {
      if (!isVisible(el)) continue;
      const role = el.getAttribute("role") || "";
      if (role === "radio" || role === "switch" || role === "tab") continue;
      const label = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!label) continue;
      const containerKey = el.closest(".sheet-bg.is-open")
        ? "sheet"
        : el.closest("#floating-tab-bar, .tab-bar")
          ? "tab-bar"
          : `screen:${screenName}`;
      actionNodes.push({
        selector: desc(el),
        label,
        containerKey,
        insideRepeatingItem: Boolean(el.closest(repeatSel))
      });
    }

    const styleProps =
      "color,backgroundColor,borderTopColor,borderColor,outlineColor,boxShadow,backgroundImage,fill,stroke".split(
        ","
      );
    const emeraldHint = /52[\s,]+211[\s,]+153|34d399/i;
    const hScrollSel =
      ".filter-row,.ideas-filter-row,.my-packs-row,.ideas-shelf-row,.series-chips,.gal-strip,.calib-hidden-chips";
    const styleNodes = [];
    const overflowNodes = [];
    const scopedAll = openSheet
      ? [openSheet, ...Array.from(openSheet.querySelectorAll("*"))]
      : Array.from(document.querySelectorAll(".app-shell *"));
    for (const el of scopedAll) {
      if (!isVisible(el)) continue;
      const st = getComputedStyle(el);
      /** @type {Record<string, string>} */
      const matched = {};
      let hasHit = false;
      for (const prop of styleProps) {
        const val = /** @type {any} */ (st)[prop];
        if (typeof val === "string" && emeraldHint.test(val)) {
          matched[prop] = val;
          hasHit = true;
        }
      }
      if (hasHit) styleNodes.push({ selector: desc(el), zone: zoneOf(el), styles: matched });

      if (el instanceof HTMLElement) {
        const r = el.getBoundingClientRect();
        let [left, right] = [r.left, r.right];
        let inHScroll = Boolean(el.closest(hScrollSel));
        for (
          let anc = el.parentElement;
          anc && anc !== document.documentElement;
          anc = anc.parentElement
        ) {
          const ast = getComputedStyle(anc);
          if (ast.overflowX === "auto" || ast.overflowX === "scroll") inHScroll = true;
          if (ast.overflowX === "hidden" || ast.overflowX === "clip") {
            const ar = anc.getBoundingClientRect();
            left = Math.max(left, ar.left);
            right = Math.min(right, ar.right);
          }
        }
        if (left < -1 || right > vw + 1) {
          overflowNodes.push({
            selector: desc(el),
            left,
            right,
            insideHorizontalScroller: inHScroll
          });
        }
      }
    }

    const brokenImages = [];
    const scopedImgs = openSheet
      ? Array.from(openSheet.querySelectorAll("img"))
      : Array.from(document.querySelectorAll(".app-shell img"));
    for (const img of scopedImgs) {
      if (!(img instanceof HTMLImageElement) || !isVisible(img)) continue;
      const src = img.currentSrc || img.getAttribute("src") || img.src || "";
      if (src && (!img.complete || img.naturalWidth === 0)) {
        brokenImages.push({
          selector: desc(img),
          src,
          complete: img.complete,
          naturalWidth: img.naturalWidth
        });
      }
    }

    const handle = openSheet ? openSheet.querySelector(".sheet-handle") : null;
    const hRect = handle ? handle.getBoundingClientRect() : null;
    const hSt = handle ? getComputedStyle(handle) : null;
    const sheetHasHandle = Boolean(
      handle &&
      hRect &&
      hSt &&
      hSt.display !== "none" &&
      hSt.visibility !== "hidden" &&
      hRect.width >= 20 &&
      hRect.height >= 2
    );

    return {
      screen: screenName,
      viewportWidth: vw,
      docScrollWidth: document.documentElement.scrollWidth,
      sheetOpen: Boolean(openSheet),
      sheetHasHandle,
      textNodes,
      actionNodes,
      styleNodes,
      overflowNodes,
      imgMutations,
      brokenImages
    };
  }, screen);
}
