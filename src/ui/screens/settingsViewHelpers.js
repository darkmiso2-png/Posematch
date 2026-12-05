import { createUiIcon } from "../uiIcons.js";

const THRESHOLD_STOPS = /** @type {const} */ ([70, 75, 80, 85, 90, 95]);

export const POZY_SETTINGS_SUBTITLES = /** @type {const} */ ([
  "Твой тихий напарник по кадру",
  "Привет! Готовы снимать",
  "Удачный ракурс уже близко",
  "Притомился и спит"
]);

export const POZY_EXPRESSIONS = /** @type {const} */ (["idle", "happy", "wink", "squint"]);

/**
 * @param {string} text
 */
export function createSectionLabel(text) {
  const el = document.createElement("div");
  el.className = "set-label";
  el.textContent = text;
  return el;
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
  titleEl.textContent = title;
  copy.appendChild(titleEl);
  if (sub) {
    const subEl = document.createElement("div");
    subEl.className = "set-sub";
    subEl.textContent = sub;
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
 *   options: ReadonlyArray<readonly [T, string]>,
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
  track.setAttribute("aria-label", ariaLabel);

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
  const items = options.map(([value, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `seg-item${tabnum ? " tabnum" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.dataset.value = String(value);
    btn.textContent = label;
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
  label.textContent = "Порог автозатвора";
  const valEl = document.createElement("span");
  valEl.className = "set-slider-val tabnum";
  valEl.textContent = "80%";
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
  input.value = "80";
  input.setAttribute("aria-label", "Порог автозатвора");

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

/**
 * Бейдж «100% локально» (Clear Glass + белый щит).
 * @param {() => void} onClick
 */
export function createPrivacyBadge(onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "privacy-badge";
  btn.setAttribute("aria-label", "100% локально на устройстве — подробнее");
  const ic = document.createElement("span");
  ic.className = "privacy-badge-ic";
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createUiIcon("shield", 14, 2));
  const text = document.createElement("span");
  text.textContent = "100% локально";
  btn.append(ic, text);
  btn.addEventListener("click", onClick);
  return btn;
}

const COATING_OPTIONS = /** @type {const} */ ([
  { key: "sakura", label: "Сакура" },
  { key: "opal", label: "Опал" },
  { key: "mint", label: "Лунная мята" }
]);

/**
 * Карточка «Оттенок интерфейса» (Сакура / Опал / Лунная мята).
 * @param {(coating: import("../../core/types.js").CoatingTheme) => void} onSelect
 */
export function createCoatingCard(onSelect) {
  const card = document.createElement("div");
  card.className = "coating-card glass opal";

  const head = document.createElement("div");
  const title = document.createElement("span");
  title.className = "coating-card-title";
  title.textContent = "Оттенок интерфейса";
  head.appendChild(title);

  const row = document.createElement("div");
  row.className = "coating-row";
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", "Оттенок интерфейса");

  const buttons = COATING_OPTIONS.map((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "coating-lens-btn";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.dataset.coating = opt.key;

    const lens = document.createElement("span");
    lens.className = `coating-lens coating-lens--${opt.key}`;
    lens.setAttribute("aria-hidden", "true");
    const core = document.createElement("span");
    core.className = "coating-lens-core";
    lens.appendChild(core);

    const lbl = document.createElement("span");
    lbl.className = "coating-lens-label";
    lbl.textContent = opt.label;

    btn.append(lens, lbl);
    btn.addEventListener("click", () => onSelect(opt.key));
    row.appendChild(btn);
    return { key: opt.key, btn };
  });

  card.append(head, row);
  return {
    el: card,
    /** @param {import("../../core/types.js").CoatingTheme} current */
    update(current) {
      for (const item of buttons) {
        const active = item.key === current;
        item.btn.classList.toggle("is-active", active);
        item.btn.setAttribute("aria-checked", String(active));
      }
    }
  };
}
