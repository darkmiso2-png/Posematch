/**
 * Общие DOM/SVG-хелперы (`W`) для экранов 4-шагового старта и 3-шагового тура Welcome (`[WELCOME-V13-COMPACT]`).
 */
import { t } from "../core/i18n.js";
import { createSquircleMascot } from "./squircleMascot.js";

const SVG_NS = "http://www.w3.org/2000/svg";
let svgUidSeq = 0;

/** @type {Record<string, string>} */
const CLS = Object.fromEntries(
  "A:wb-abs|R:wb-rel|C:wb-col|W:wb-row|I:wb-irow|G:wb-grid-c|B:wb-between|X:wb-center|P:wb-pill|K:wb-ptr|S:wb-w100|F:wb-f1|E:wb-g8|H:wb-hit44|N:wb-no-blur|O:opal clear-glass|V:wb-ic-coat"
    .split("|")
    .map((x) => x.split(":"))
);

/** @type {Record<string, string>} */
const ICONS = {
  back: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  deck: "M6 4h11a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|M9 2h9a2 2 0 0 1 2 2v13",
  compass:
    "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z|M16.24 7.76l-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z",
  photo:
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z|M8.5 7a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z|M21 15l-5-5L5 21",
  camFill:
    "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z|M12 9a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
  lock: "M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z|M8 11V7a4 4 0 0 1 8 0v4",
  upload: "M12 16V4|M7 9l5-5 5 5|M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  camera:
    "M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2|M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z",
  ideas: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3z",
  aperture:
    "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z|M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z|M12 3l2.5 5.8M20.6 9.2l-5.5 1.2M17.3 19.3l-3.5-4.2M6.7 19.3l3.5-4.2M3.4 9.2l5.5 1.2",
  note: "M9 18V5l12-2v13|M6 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6z|M18 13a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  phone:
    "M8.5 2h7A2.5 2.5 0 0 1 18 4.5v15a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19.5v-15A2.5 2.5 0 0 1 8.5 2z|M2 12h20",
  tripod:
    "M9.5 3h5A1.5 1.5 0 0 1 16 4.5v3A1.5 1.5 0 0 1 14.5 9h-5A1.5 1.5 0 0 1 8 7.5v-3A1.5 1.5 0 0 1 9.5 3z|M12 9v6M12 15l-5 6M12 15l5 6M12 15v6",
  light:
    "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z|M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2m-15.66 5.66-1.41 1.41m14.14-14.14-1.41 1.41",
  rear_cam:
    "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z|M12 10a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  clean_bg:
    "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z|M3 15l5-5 4 4 3-3 6 6",
  scan: "M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2|M4 12h16",
  radar:
    "M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5|M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z|M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5M19.1 4.9C23 8.8 23 15.1 19.1 19",
  voice: "M11 5L6 9H2v6h4l5 4V5z|M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14",
  grab: "M8 7l4-4 4 4M8 17l4 4 4-4M12 3v18",
  target: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z|M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"
};

/** @param {HTMLElement} el @param {string} k @param {string} v */
function data(el, k, v) {
  el.dataset[k] = v;
  el.setAttribute(`data-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, v);
}

/** @param {string} spec @param {...(string | Node | Record<string, string | number | boolean> | null | undefined)} args @returns {HTMLElement} */
function h(spec, ...args) {
  const [base, flags = ""] = spec.split("!");
  const parts = base.split(".");
  const [tag, id] = parts[0].split("#");
  const el = document.createElement(tag || "div");
  if (id) el.setAttribute("id", id);
  const cls = [...parts.slice(1), ...[...flags].map((f) => CLS[f])].filter(Boolean).join(" ");
  if (cls) el.className = cls;
  for (const arg of args) {
    if (arg === null || arg === undefined) continue;
    if (typeof arg === "string") el.textContent = arg;
    else if (typeof arg === "object" && "tagName" in arg) {
      el.appendChild(/** @type {Node} */ (/** @type {unknown} */ (arg)));
    } else if (typeof arg === "object") {
      for (const [k, v] of Object.entries(arg)) {
        if (k === "a") el.setAttribute("aria-hidden", "true");
        else if (k === "l") el.setAttribute("aria-label", String(v));
        else if (k === "s") el.setAttribute("style", String(v));
        else if (k === "hide") el.style.display = "none";
        else if (k.startsWith("data-")) {
          el.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v);
          el.setAttribute(k, String(v));
        } else el.setAttribute(k, String(v));
      }
    }
  }
  return el;
}

/** @param {string} spec @param {(() => void) | null} fn @param {...(string | Node | Record<string, string | number | boolean> | null | undefined)} args */
function hb(spec, fn, ...args) {
  const b = /** @type {HTMLButtonElement} */ (h(`button${spec}`, ...args));
  b.type = "button";
  if (fn) b.addEventListener("click", fn);
  return b;
}

/** @param {string} spec @param {string} src @param {string} [alt] @param {string} [sVal] */
function hi(spec, src, alt = "", sVal = "") {
  const img = /** @type {HTMLImageElement} */ (h(`img${spec}`, sVal ? { s: sVal } : null));
  img.src = src;
  img.alt = alt;
  return img;
}

/** @param {string} tag @param {Record<string, string | number>} [a] @param {...SVGElement} kids */
function s(tag, a = {}, ...kids) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(a)) node.setAttribute(k, String(v));
  if (kids.length) node.append(...kids);
  return node;
}

/** @param {string} name @param {number} [sz] @param {string} [cls] @param {number} [sw] */
function ic(name, sz = 16, cls = "", sw = 2) {
  /** @type {Record<string, string | number>} */
  const a = { width: sz, height: sz, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor" };
  a["stroke-width"] = sw;
  a["stroke-linecap"] = a["stroke-linejoin"] = "round";
  a["aria-hidden"] = "true";
  if (cls) a.class = cls;
  return s("svg", a, ...(ICONS[name] || ICONS.ideas).split("|").map((d) => s("path", { d })));
}

/**
 * @param {(id: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void} go
 * @param {import("../core/welcomeLogic.js").WelcomeAnyStepId | null} prev
 * @param {import("../core/welcomeLogic.js").WelcomeAnyStepId | (() => void)} next
 * @param {string} id
 * @param {string} txt
 * @param {HTMLElement | null} [mid]
 * @param {import("../core/types.js").UiLang} [lang]
 */
function acts(go, prev, next, id, txt, mid = null, lang = "RU") {
  const bk = prev
    ? hb(
        ".wb-back-btn!GK",
        () => go(prev, -1),
        { l: t("common.back", lang) },
        ic("back", 20, "", 2.2)
      )
    : null;
  const onNx = typeof next === "function" ? next : () => go(next, 1);
  const nx = hb(`#${id}.btn-pearl.wb-cta-pearl!F`, onNx, txt);
  return h("div!WE", { s: "margin-top:2px" }, bk, mid, nx);
}

/** @param {string} txtId @param {string} [cls] @param {string} [txt] @param {string} [wrapId] @param {string} [st] */
function mentor(txtId, cls = "", txt = "", wrapId = "", st = "") {
  const opts = { size: /** @type {const} */ ("director"), interactive: false, active: true };
  const m = createSquircleMascot({ ...opts, fixedExpression: "happy" });
  const textEl = h(`p#${txtId}.wb-mentor-text`, txt);
  const sp = `div${wrapId ? `#${wrapId}` : ""}.wb-mentor-strip${cls}`;
  return { el: h(sp, st ? { s: st } : null, m.el, textEl), textEl, mascot: m };
}

/** @param {HTMLElement} el @param {string} cls */
function retrigger(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** @param {HTMLButtonElement[]} btns @param {string} k @param {string} v @param {boolean} [on] */
function syncPressed(btns, k, v, on = true) {
  for (const b of btns) {
    const a = on && b.dataset[k] === v;
    b.classList.toggle("is-active", a);
    b.setAttribute("aria-pressed", String(a));
  }
}

/** @param {Record<string, number>} timers @param {string[]} [keys] */
function clr(timers, keys = Object.keys(timers)) {
  for (const k of keys) {
    if (timers[k]) {
      window.clearTimeout(timers[k]);
      delete timers[k];
    }
  }
}

/** @param {Record<string, number>} timers @param {string} k @param {ReturnType<typeof mentor>} m */
function wink(timers, k, m) {
  m.mascot.update({ fixedExpression: "wink" });
  clr(timers, [k]);
  timers[k] = window.setTimeout(() => {
    delete timers[k];
    m.mascot.update({ fixedExpression: "happy" });
  }, 680);
}

/** @param {HTMLElement} el @param {number} [mw] @param {number} [mh] @param {number} [dw] @param {number} [dh] */
function sz(el, mw = 320, mh = 560, dw = 390, dh = 844) {
  const r = el.getBoundingClientRect?.();
  return [Math.max(mw, Math.round(r?.width || dw)), Math.max(mh, Math.round(r?.height || dh))];
}

/** @param {HTMLElement} el @param {string} t @param {string} b */
const setMentor = (el, t, b) => el.replaceChildren(h("span.wb-mentor-topic", t), h("span", b));
/** @param {HTMLElement[]} kids */
const dock = (...kids) => h("div.wb-dock.glass.opal!CS", ...kids);
/** @param {HTMLElement[]} kids */
const copy = (...kids) => h("div!C", { s: "padding:0 6px;gap:5px" }, ...kids);
const HERO_EMOTIONS = /** @type {const} */ (["happy", "wink", "squint", "idle"]);

/** @param {"lg" | "sm"} size @param {(() => void) | undefined} [onTap] */
function heroMascot(size, onTap) {
  let idx = 0;
  const m = createSquircleMascot({
    size,
    interactive: true,
    active: true,
    fixedExpression: HERO_EMOTIONS[0],
    onTap: () => {
      idx = (idx + 1) % HERO_EMOTIONS.length;
      m.update({ fixedExpression: HERO_EMOTIONS[idx] });
      onTap?.();
    }
  });
  return m;
}

/** @param {HTMLElement} el @param {boolean} on */
function vis(el, on) {
  el.hidden = !on;
  el.style.display = on ? "inline-flex" : "none";
}

/** @param {number} count @param {(idx: number) => void} onJump @param {import("../core/types.js").UiLang} [lang] */
function stories(count, onJump, lang = "RU") {
  const segs = Array.from({ length: count }, () =>
    h("span.wb-story-seg", h("span.wb-story-track!RP", h("span.wb-story-fill!AP")))
  );
  const st = h(
    "div#wb-stories.wb-stories!K",
    {
      role: "progressbar",
      l: t("wb.ch.stepsAria", lang),
      "aria-valuemin": 1,
      "aria-valuemax": count,
      "aria-valuenow": 1,
      s: `--wb-seg-count:${count}`
    },
    ...segs
  );
  st.addEventListener("click", (ev) => {
    const r = st.getBoundingClientRect?.();
    if (!r?.width) return;
    const n = Number(st.getAttribute("aria-valuemax")) || count;
    onJump(Math.max(0, Math.min(n - 1, Math.floor(((ev.clientX - r.left) / r.width) * n))));
  });
  return { st, segs };
}

/** @param {HTMLElement} ov @param {(dir: -1 | 1) => void} onSwipe */
function swipe(ov, onSwipe) {
  const st = { on: false, x: 0, y: 0 };
  ov.addEventListener("pointerdown", (ev) => {
    const el = /** @type {HTMLElement | null} */ (ev.target);
    if (!el?.closest?.("input[type='range'], #wb-s5-pose-pad")) {
      Object.assign(st, { on: true, x: ev.clientX, y: ev.clientY });
    }
  });
  ov.addEventListener("pointercancel", () => {
    st.on = false;
  });
  ov.addEventListener("pointerup", (ev) => {
    if (!st.on) return;
    st.on = false;
    const [dx, dy] = [ev.clientX - st.x, ev.clientY - st.y];
    if (Math.abs(dx) >= 48 && Math.abs(dx) >= Math.abs(dy) * 1.2) onSwipe(dx < 0 ? 1 : -1);
  });
  return () => {
    st.on = false;
  };
}

/** @param {string} p */
const uid = (p) => `${p}-${(svgUidSeq += 1)}`;
const W0 = { uid, data, h, hb, hi, s, ic, acts, mentor, dock, copy, heroMascot };
export const W = { ...W0, retrigger, syncPressed, clr, wink, sz, setMentor, vis, stories, swipe };
