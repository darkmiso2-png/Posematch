/** Closure-free browser motion, tab-bar stability, toast hygiene & CLS sensor (addInitScript). */
import { installAudioMonitor } from "./visual-qa-audio-probe.mjs";

/** @returns {import("./visual-qa-dynamics.mjs").RawDynamicsSnapshot} */
function emptySnapshot() {
  return {
    audioEvents: [],
    ttsEvents: [],
    motionEvents: [],
    toastEvents: [],
    tabBarHeightBeforePx: null,
    tabBarHeightAfterPx: null,
    clsScore: 0,
    rawLayoutShift: 0
  };
}

/**
 * Installs Web Audio/TTS and motion/tabBar/toast/CLS sensors on a Playwright context.
 * @param {import("@playwright/test").BrowserContext} context
 */
export async function installDynamicsMonitor(context) {
  await installAudioMonitor(context);
  await context.addInitScript(() => {
    const w = /** @type {any} */ (window);
    if (w.__pozyQaDynamics) return;

    const TAB_BAR_SEL = ".floating-tab-bar, #floating-tab-bar .tab-bar, .tab-bar";
    const TOAST_SEL = '#app-toast, .app-toast, #toast, .toast[role="status"]';
    const round1 = (/** @type {number} */ n) => Math.round(n * 10) / 10;
    const round4 = (/** @type {number} */ n) => Math.round(n * 10000) / 10000;
    const desc = (/** @type {Element | null} */ el) => {
      if (!el || !(el instanceof Element)) return "unknown";
      const id = el.id ? `#${el.id}` : "";
      const raw = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
      const cls = raw.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
      return `${el.tagName.toLowerCase()}${id}${cls ? `.${cls}` : ""}`;
    };
    const measureTabBar = () => {
      const el = document.querySelector(TAB_BAR_SEL);
      if (!el) return null;
      const wrap = el.closest(".tab-wrap");
      if (wrap && wrap.classList.contains("is-hidden")) return null;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden") return null;
      const h = el.getBoundingClientRect().height;
      return h > 0.5 ? round1(h) : null;
    };

    let stepStartMs = performance.now();
    /** @type {number | null} */
    let tabBarHeightBeforePx = null;
    /** @type {any[]} */
    let motionEvents = [];
    /** @type {any[]} */
    let toastEvents = [];
    /** @type {Array<{ startTime: number, value: number, hadRecentInput: boolean }>} */
    let shiftEntries = [];

    /**
     * @param {"animation" | "transition"} kind
     * @param {string} name
     * @param {Element | null} target
     * @param {string} durProp
     * @param {string} easeProp
     */
    const pushMotion = (kind, name, target, durProp, easeProp) => {
      const st = target ? /** @type {any} */ (getComputedStyle(target)) : null;
      motionEvents.push({
        kind,
        name: name || "unnamed",
        selector: desc(target),
        durationMs: st ? round1(parseFloat(st[durProp]) * 1000 || 0) : 0,
        easing: st ? String(st[easeProp] || "") : "",
        dtMs: round1(Math.max(0, performance.now() - stepStartMs))
      });
    };
    document.addEventListener(
      "animationstart",
      (ev) =>
        pushMotion(
          "animation",
          ev.animationName,
          ev.target instanceof Element ? ev.target : null,
          "animationDuration",
          "animationTimingFunction"
        ),
      true
    );
    document.addEventListener(
      "transitionrun",
      (ev) =>
        pushMotion(
          "transition",
          ev.propertyName,
          ev.target instanceof Element ? ev.target : null,
          "transitionDuration",
          "transitionTimingFunction"
        ),
      true
    );

    try {
      const po = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const ls = /** @type {any} */ (entry);
          if (typeof ls.value === "number" && ls.value > 0) {
            shiftEntries.push({
              startTime: ls.startTime,
              value: ls.value,
              hadRecentInput: Boolean(ls.hadRecentInput)
            });
          }
        }
      });
      po.observe({ type: "layout-shift", buffered: true });
    } catch {
      // layout-shift unsupported
    }

    const shownToasts = new WeakSet();
    let toastObsStarted = false;
    const scanToasts = () => {
      for (const el of Array.from(document.querySelectorAll(TOAST_SEL))) {
        const isShown = el.classList.contains("is-show") && !el.hasAttribute("hidden");
        if (isShown && !shownToasts.has(el)) {
          shownToasts.add(el);
          toastEvents.push({
            dtMs: round1(Math.max(0, performance.now() - stepStartMs)),
            text: (el.textContent || "").replace(/\s+/g, " ").trim(),
            selector: desc(el)
          });
        } else if (!isShown && shownToasts.has(el)) {
          shownToasts.delete(el);
        }
      }
    };
    const toastObs = new MutationObserver(() => scanToasts());
    const ensureToastObs = () => {
      if (toastObsStarted || !document.documentElement) return;
      toastObsStarted = true;
      toastObs.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class", "hidden"]
      });
    };
    ensureToastObs();
    document.addEventListener("DOMContentLoaded", ensureToastObs, { once: true });

    w.__pozyQaDynamics = {
      markStep() {
        ensureToastObs();
        stepStartMs = performance.now();
        tabBarHeightBeforePx = measureTabBar();
        motionEvents = [];
        toastEvents = [];
        shiftEntries = shiftEntries.filter((e) => e.startTime >= stepStartMs);
        w.__pozyQaAudio?.markStep(stepStartMs);
      },
      flush(/** @type {boolean} */ keepBuffer = false) {
        ensureToastObs();
        scanToasts();
        const audio = w.__pozyQaAudio
          ? w.__pozyQaAudio.flush(keepBuffer)
          : { audioEvents: [], ttsEvents: [] };
        const motionOut = motionEvents.slice();
        const seenAnim = new Set(motionOut.map((m) => `${m.kind}:${m.name}:${m.selector}`));
        if (typeof document.getAnimations === "function") {
          for (const anim of document.getAnimations()) {
            const anyAnim = /** @type {any} */ (anim);
            const name = anyAnim.animationName || anyAnim.transitionProperty || "";
            if (!name) continue;
            const kind = anyAnim.animationName ? "animation" : "transition";
            const target = anyAnim.effect?.target instanceof Element ? anyAnim.effect.target : null;
            const selector = desc(target);
            const key = `${kind}:${name}:${selector}`;
            if (seenAnim.has(key)) continue;
            seenAnim.add(key);
            const timing = anyAnim.effect?.getTiming?.();
            motionOut.push({
              kind,
              name,
              selector,
              durationMs: typeof timing?.duration === "number" ? round1(timing.duration) : 0,
              easing: String(timing?.easing || ""),
              dtMs: round1(Math.max(0, performance.now() - stepStartMs))
            });
          }
        }
        let clsScore = 0;
        let rawLayoutShift = 0;
        for (const e of shiftEntries) {
          if (e.startTime < stepStartMs) continue;
          rawLayoutShift += e.value;
          if (!e.hadRecentInput) clsScore += e.value;
        }
        const snap = {
          audioEvents: audio.audioEvents,
          ttsEvents: audio.ttsEvents,
          motionEvents: motionOut,
          toastEvents: toastEvents.slice(),
          tabBarHeightBeforePx,
          tabBarHeightAfterPx: measureTabBar(),
          clsScore: round4(clsScore),
          rawLayoutShift: round4(rawLayoutShift)
        };
        if (!keepBuffer) {
          motionEvents = [];
          toastEvents = [];
        }
        return snap;
      }
    };
  });
}

/** @param {import("@playwright/test").Page} page */
export async function markDynamicsStep(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__pozyQaDynamics?.markStep();
  });
}

/**
 * @param {import("@playwright/test").Page} page
 * @param {{ keepBuffer?: boolean }} [opts]
 * @returns {Promise<import("./visual-qa-dynamics.mjs").RawDynamicsSnapshot>}
 */
export async function collectDynamicsSnapshot(page, opts = {}) {
  const keepBuffer = Boolean(opts.keepBuffer);
  const res = await page.evaluate((keep) => {
    const w = /** @type {any} */ (window);
    return w.__pozyQaDynamics ? w.__pozyQaDynamics.flush(keep) : null;
  }, keepBuffer);
  return res || emptySnapshot();
}
