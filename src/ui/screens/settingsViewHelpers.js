import { markI18n } from "../i18nDom.js";

const THRESHOLD_STOPS = /** @type {const} */ ([70, 75, 80, 85, 90, 95]);

export const POZY_SETTINGS_SUBTITLE_KEYS = /** @type {const} */ ([
  "set.heroSub",
  "set.heroGreet",
  "set.heroHint",
  "set.heroSleep"
]);

export const POZY_EXPRESSIONS = /** @type {const} */ (["idle", "happy", "wink", "squint"]);

/**
 * @param {string} key
 */
export function createSectionLabel(key) {
  const el = document.createElement("div");
  el.className = "set-label";
  return markI18n(el, key);
}

export function createSettingsCard() {
  const card = document.createElement("div");
  card.className = "set-card glass opal";
  return card;
}

/**
 * Строка с жидким тумблером (switch).
 * @param {string} key
 * @param {string} title
 * @param {string | undefined} sub
 * @param {() => void} onToggle
 * @param {string} [btnClass]
 */
export function createToggleRow(key, title, sub, onToggle, btnClass = "set-row") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = btnClass;
  btn.dataset.settingKey = key;
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", "false");

  const copy = document.createElement("div");
  const titleEl = document.createElement("div");
  titleEl.className = "set-title";
  markI18n(titleEl, title);
  copy.appendChild(titleEl);
  /** @type {HTMLDivElement | null} */
  let subEl = null;
  if (sub) {
    subEl = document.createElement("div");
    subEl.className = "set-sub";
    markI18n(subEl, sub);
    copy.appendChild(subEl);
  }

  const sw = document.createElement("span");
  sw.className = "switch";
  sw.setAttribute("aria-hidden", "true");
  btn.append(copy, sw);

  /** @type {number | null} */
  let stretchTimer = null;
  btn.addEventListener("click", () => {
    const currentlyOn = sw.classList.contains("is-on");
    sw.classList.remove("is-stretch-on", "is-stretch-off");
    sw.classList.add(currentlyOn ? "is-stretch-off" : "is-stretch-on");
    if (stretchTimer !== null) window.clearTimeout(stretchTimer);
    stretchTimer = window.setTimeout(() => {
      sw.classList.remove("is-stretch-on", "is-stretch-off");
      stretchTimer = null;
    }, 300);
    onToggle();
  });

  return {
    el: btn,
    /** @param {boolean} checked */
    setChecked(checked) {
      btn.setAttribute("aria-checked", String(checked));
      sw.classList.toggle("is-on", checked);
    },
    /** @param {string} text */
    setSubtitle(text) {
      if (subEl) subEl.textContent = text;
    },
    destroy() {
      if (stretchTimer !== null) window.clearTimeout(stretchTimer);
    }
  };
}

/**
 * Скользящий сегментный контрол (radiogroup).
 * @template {string | number} T
 * @param {{
 *   ariaLabel: string,
 *   options: ReadonlyArray<
 *     readonly [T, string] | readonly [T, string, Readonly<Record<string, string | number>>]
 *   >,
 *   extraClass?: string,
 *   tabnum?: boolean,
 *   onSelect: (val: T) => void
 * }} cfg
 */
export function createSegmentedControl(cfg) {
  const { ariaLabel, options, extraClass = "", tabnum = false, onSelect } = cfg;
  const track = document.createElement("div");
  track.className =
    `seg-track seg-track--${options.length} seg-track--sliding is-initializing ${extraClass}`.trim();
  track.style.setProperty("--seg-count", String(options.length));
  track.style.setProperty("--seg-index", "0");
  track.setAttribute("role", "radiogroup");
  markI18n(track, ariaLabel, "aria");

  const thumb = document.createElement("span");
  thumb.className = "seg-sliding-thumb";
  thumb.setAttribute("aria-hidden", "true");
  track.appendChild(thumb);

  let initialized = false;

  /**
   * @param {T} activeValue
   * @param {boolean} [disabled]
   */
  function applyActive(activeValue, disabled) {
    let activeIdx = 0;
    items.forEach((item, idx) => {
      const isActive = item.value === activeValue;
      if (isActive) activeIdx = idx;
      item.btn.classList.toggle("is-active", isActive);
      item.btn.setAttribute("aria-checked", String(isActive));
      if (disabled !== undefined) item.btn.disabled = disabled;
    });
    track.style.setProperty("--seg-index", String(activeIdx));
  }

  function clearInit() {
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => track.classList.remove("is-initializing"));
    } else {
      track.classList.remove("is-initializing");
    }
  }

  /** @type {Array<{ value: T, btn: HTMLButtonElement }>} */
  const items = options.map(([value, label, params]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `seg-item${tabnum ? " tabnum" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.dataset.value = String(value);
    markI18n(btn, label, "text", "RU", params || null);
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      track.classList.remove("is-initializing");
      initialized = true;
      applyActive(value);
      onSelect(value);
    });
    track.appendChild(btn);
    return { value, btn };
  });

  return {
    el: track,
    /**
     * @param {T} activeValue
     * @param {boolean} [disabled]
     */
    update(activeValue, disabled = false) {
      applyActive(activeValue, disabled);
      if (!initialized) {
        initialized = true;
        clearInit();
      }
    }
  };
}

/**
 * Ползунок «Порог автозатвора» (70–95%, шаг 5%).
 * @param {(nextVal: number) => void} onChange
 */
export function createThresholdRow(onChange) {
  const row = document.createElement("div");
  row.className = "set-row set-row--static set-row--stack set-row--slider";

  const head = document.createElement("div");
  head.className = "set-slider-head";
  const label = document.createElement("label");
  label.className = "set-title";
  label.htmlFor = "set-threshold-range";
  markI18n(label, "set.threshold");
  const valEl = document.createElement("span");
  valEl.className = "set-slider-val tabnum";
  valEl.textContent = "85%";
  head.append(label, valEl);

  const wrap = document.createElement("div");
  wrap.className = "set-range-wrap";
  const track = document.createElement("div");
  track.className = "set-range-track";
  track.setAttribute("aria-hidden", "true");
  const fill = document.createElement("div");
  fill.className = "set-range-fill";
  const ticks = document.createElement("div");
  ticks.className = "set-range-ticks";
  const tickEls = THRESHOLD_STOPS.map(() => {
    const s = document.createElement("span");
    ticks.appendChild(s);
    return s;
  });
  track.append(fill, ticks);

  const input = document.createElement("input");
  input.id = "set-threshold-range";
  input.type = "range";
  input.className = "set-range-input";
  input.min = "70";
  input.max = "95";
  input.step = "5";
  input.value = "85";
  markI18n(input, "set.threshold", "aria");

  /** @param {number} rawVal @returns {number} */
  function syncVisual(rawVal) {
    const min = Number(input.min) || 70;
    const max = Number(input.max) || 95;
    const val = Math.max(min, Math.min(max, Number.isFinite(rawVal) ? rawVal : min));
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    valEl.textContent = `${val}%`;
    input.value = String(val);
    fill.style.width = `${pct}%`;
    wrap.style.setProperty("--range-pct", `${pct}%`);
    tickEls.forEach((el, idx) => {
      el.classList.toggle("is-passed", val >= THRESHOLD_STOPS[idx]);
    });
    return val;
  }

  let lastEmittedVal = syncVisual(Number(input.value));
  input.addEventListener("input", () => {
    const next = syncVisual(Number(input.value));
    lastEmittedVal = next;
    onChange(next);
  });
  input.addEventListener("change", () => {
    const next = syncVisual(Number(input.value));
    if (next !== lastEmittedVal) {
      lastEmittedVal = next;
      onChange(next);
    }
  });

  wrap.append(track, input);
  row.append(head, wrap);

  return {
    el: row,
    /** @param {number} val */
    update(val) {
      lastEmittedVal = syncVisual(val);
    }
  };
}
