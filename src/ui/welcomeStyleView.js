/**
 * Шаг 3 («Твой Pozy»): интерактивный Пози (`lg`) в студийных наушниках внутри `.pozy-squircle-body`,
 * шторка вспышки, 11-полосная волна и 3-секционная консоль (`getSettings` / `onUpdateSettings`).
 */
import { WELCOME_STEP_COPY as C, WELCOME_STYLE_META as M } from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { previewSoundProfile } from "../services/audioProfiles.js";
import { W } from "./welcomeFinishView.js";

const WAVE_H = [10, 16, 22, 14, 26, 28, 24, 18, 22, 14, 10];
const GU = "userSpaceOnUse";
/** @type {Array<[string, Record<string, string | number>, string]>} */
const HP_GRADS = [
  [
    "linearGradient",
    { x1: 4, y1: -8, x2: 60, y2: 30, gradientUnits: GU },
    "0%:#354059|48%:#191f2e|100%:#0e121c"
  ],
  [
    "linearGradient",
    { x1: 4, y1: -8, x2: 60, y2: 42, gradientUnits: GU },
    "0%:#fff:0.9|28%:var(--coat-c1,#c7d2fe)|68%:var(--coat-c2,#f9a8d4)|100%:var(--coat-c4,#99f6e4)"
  ],
  ["radialGradient", { cx: "35%", cy: "28%", r: "74%" }, "0%:#34405a|56%:#171c29|100%:#0b0e16"],
  [
    "linearGradient",
    { x1: 0, y1: 28, x2: 0, y2: 42, gradientUnits: GU },
    "0%:var(--coat-c1,#c7d2fe)|100%:var(--coat-c2,#f9a8d4)"
  ]
];

/** @returns {SVGElement} */
function buildHeadphonesSvg() {
  const { s } = W;
  const u = W.uid("wb-hp");
  const ids = ["b", "r", "c", "l"];
  const [gb, gr, gc, gl] = ids.map((k) => `url(#${u}-${k})`);
  const mkStop = (/** @type {string} */ it) => {
    const [offset, col, op] = it.split(":");
    const st = s("stop", op ? { offset, "stop-opacity": op } : { offset });
    if (col.startsWith("var(")) st.style.stopColor = col;
    else st.setAttribute("stop-color", col);
    return st;
  };
  const gNodes = HP_GRADS.map(([t, a, sp], i) => {
    const stops = sp.split("|").map(mkStop);
    return s(t, { id: `${u}-${ids[i]}`, ...a }, ...stops);
  });
  /** @param {string} d @param {string} stroke @param {number} w @param {Record<string, string | number>} [ex] */
  const p = (d, stroke, w, ex) => {
    const at = { d, fill: "none", stroke, "stroke-width": w, "stroke-linecap": "round" };
    return s("path", { ...at, ...ex });
  };
  /** @param {number[]} xs @param {number} y @param {number} width @param {number} height @param {number} rx @param {Record<string, string | number>} ex */
  const pr = (xs, y, width, height, rx, ex) =>
    xs.map((x) => s("rect", { x, y, width, height, rx, ...ex }));
  const arcD = [
    ["M-5.8 31.2c-1.6 2.4-1.6 6 0 8.4", 1.35, 1],
    ["M-9.2 28.4c-2.4 3.8-2.4 10.2 0 14", 1.1, 0.58],
    ["M69.8 31.2c1.6 2.4 1.6 6 0 8.4", 1.35, 1],
    ["M73.2 28.4c2.4 3.8 2.4 10.2 0 14", 1.1, 0.58]
  ];
  const arcs = arcD.map(([d, w, op]) => {
    /** @type {Record<string, string | number>} */
    const ex = op === 1 ? { class: "wb-hp-arc" } : { class: "wb-hp-arc", opacity: Number(op) };
    return p(String(d), gl, Number(w), ex);
  });
  const e1 = { fill: "#181e2d", stroke: "#ffffff24", "stroke-width": 0.6 };
  const r1 = pr([4.6, 55], 26.4, 4.4, 18.2, 2.2, e1);
  const r2 = pr([-2.2, 57.6], 25.2, 8.6, 20.4, 4.3, { fill: gc, stroke: gr, "stroke-width": 1.15 });
  const r3 = pr([-0.2, 61.8], 29.4, 2.4, 12, 1.2, { class: "wb-hp-led", fill: gl });
  const rootA = { id: "wb-pozy-headphones", class: "wb-pozy-headphones", viewBox: "-16 -12 96 80" };
  const bands = [
    p("M3.2 31C2.2 4 14.5-7.5 32-7.5S61.8 4 60.8 31", gb, 5.2),
    p("M19-5.1C24-6.6 40-6.6 45-5.1", "#1c2335", 3.2),
    p("M5.6 19C7.5 1.5 18-8.2 32-8.2S56.5 1.5 58.4 19", gr, 1.35, { opacity: 0.92 }),
    p("M3.2 22.5v4.7M60.8 22.5v4.7", gr, 1.6)
  ];
  const kids = [s("defs", {}, ...gNodes), ...bands, ...r1, ...r2, ...r3, ...arcs];
  return s("svg", { ...rootA, "aria-hidden": "true" }, ...kids);
}

/** @typedef {{ getSettings?: () => import("../core/welcomeLogic.js").WelcomeSettingsSnapshot, onUpdateSettings?: (patch: import("../core/welcomeLogic.js").WelcomeSettingsPatch) => { ok?: boolean, quotaExceeded?: boolean, error?: string } | void, getCoating?: () => import("../core/types.js").CoatingTheme, isAudioEnabled?: () => boolean }} StyleCallbacks */

/** @param {{ go: (stepId: import("../core/welcomeLogic.js").WelcomeStepId, dir: -1 | 1) => void, callbacks: StyleCallbacks }} deps */
export function createWelcomeStyleView({ go, callbacks }) {
  const { h, hb, s, ic } = W;
  const A1 = { a: 1 };
  /** @type {import("../core/types.js").CoatingTheme} */
  let coating = "opal";
  /** @type {"kalimba" | "studio" | "mute"} */
  let soundMode = "kalimba";
  /** @type {import("../core/types.js").ShutterSoundId} */
  let shutterSoundId = "crystal";
  /** @type {Record<string, number>} */
  const timers = {};

  const flashCurtain = h("span#wb-s8b-flash.wb-s8-flash-curtain!A", A1);
  const coatChipLbl = h("span#wb-s8b-coat-chip", "Опал");
  const soundChipLbl = h("span#wb-s8b-sound-chip", "Кристалл");
  const onCycle = () => {
    const nxt = M.coatOrder[(M.coatOrder.indexOf(coating) + 1) % M.coatOrder.length];
    selectCoating(nxt);
  };
  const onPreview = () => {
    if (soundMode === "mute") return;
    AudioFX.shutter(true, false, shutterSoundId);
    triggerFeedback(true, true, true);
  };
  const cFace = h("span.wb-s8-chip!IP", h("span.wb-s8-chip-dot!P"), coatChipLbl);
  const sFace = h("span.wb-s8-chip!IP", ic("aperture", 13, "wb-s8-chip-ic"), soundChipLbl);
  const coatChipBtn = hb("#wb-s8b-coat-btn.wb-s8-chip-btn!HI", onCycle, { l: "Оттенок" }, cFace);
  const shutChipBtn = hb(
    "#wb-s8b-shutter-btn.wb-s8-chip-btn!HI",
    onPreview,
    { l: "Затвор" },
    sFace
  );

  const mTap = () => triggerFeedback(true, false, false);
  const mascot = W.heroMascot("lg", mTap);
  mascot.el.querySelector(".pozy-squircle-body")?.appendChild(buildHeadphonesSvg());
  const bars = WAVE_H.map((ht, i) => {
    const st = `--bar-h:${ht}px;animation-delay:${(i * 0.14).toFixed(2)}s`;
    return h("span.wb-s8b-bar!P", { s: st });
  });
  const waveEl = h("div#wb-s8b-wave.wb-s8b-wave!RWXS", A1, ...bars);
  const hpWrap = h("div.wb-pozy-hp-wrap!RG", h("div#wb-mascot-step3-style", mascot.el));
  const rOut = h("span.wb-s8b-ring.wb-s8b-ring--outer!AP");
  const center = h("div.wb-s8b-center!RG", rOut, h("span.wb-s8b-ring!AP"), hpWrap);
  const topRow = h("div.wb-s8b-top!RWBES", coatChipBtn, shutChipBtn);
  const stage = h("div#wb-s8b-stage.wb-s8b-stage.opal!RCF", flashCurtain, topRow, center, waveEl);

  const coatMeta = h("span.wb-style-card-meta", "Опал");
  const profMeta = h("span.wb-style-card-meta", M.profileMetas.kalimba);
  const shutMeta = h("span.wb-style-card-meta", M.shutterMetas.crystal);
  const rA = (/** @type {string} */ k, /** @type {string} */ v) => ({
    [k]: v,
    role: "radio",
    "aria-checked": "false"
  });
  const coatBtns = M.coatOrder.map((id) => {
    const lens = h(`span.wb-s8-lens-mini.wb-style-lens--${id}!G`, h("span.wb-style-lens-core"));
    const at = rA("data-style-coat", id);
    return hb(
      ".wb-s8-coat-pill!IXK",
      () => selectCoating(id),
      at,
      lens,
      h("span", M.coatShort[id])
    );
  });
  const profs = /** @type {const} */ ([
    ["kalimba", "Калимба"],
    ["studio", "Студия"],
    ["mute", "Без звука"]
  ]);
  const profBtns = profs.map(([id, lbl]) => {
    const at = rA("data-style-profile", id);
    return hb(".wb-style-pill!IXK", () => selectProfile(id), at, h("span", lbl));
  });
  const shutIds = /** @type {const} */ (["crystal", "leica", "silk", "drop"]);
  const triA = { class: "wb-style-play-ic", viewBox: "0 0 12 12", fill: "currentColor" };
  const shutBtns = shutIds.map((id) => {
    const tri = s(
      "svg",
      { ...triA, "aria-hidden": "true" },
      s("path", { d: "M2.5 1.8l7.5 4.2-7.5 4.2z" })
    );
    const at = rA("data-style-shutter", id);
    return hb(
      ".wb-style-pill!IXK",
      () => selectShutter(id),
      at,
      tri,
      h("span", M.shutterNames[id])
    );
  });
  /** @param {string} t @param {HTMLElement} m @param {SVGElement | null} icEl @param {HTMLElement} body @param {string} [sp] */
  const mkSec = (t, m, icEl, body, sp = "") => {
    const hdr = h("div!WBE", h("span.wb-style-card-title!I", icEl, h("span", t)), m);
    return h(`div${sp}.wb-s8-console-sec!C`, hdr, body);
  };
  const cRow = h("div.wb-s8-coat-pills", { role: "radiogroup", l: "Оттенок" }, ...coatBtns);
  const pRow = h("div.wb-style-profile-row", { role: "radiogroup", l: "Отклик" }, ...profBtns);
  const sRow = h("div.wb-style-shutter-grid", { role: "radiogroup", l: "Затвор" }, ...shutBtns);
  const coatSec = mkSec("Оттенок", coatMeta, null, cRow);
  const profSec = mkSec("Отклик и сигналы", profMeta, ic("note", 13, "wb-style-sec-ic"), pRow);
  const sId = "#wb-s8bc-shutter-sec.wb-style-shutter-sec";
  const shutSec = mkSec(
    "Щелчок затвора",
    shutMeta,
    ic("aperture", 13, "wb-style-sec-ic"),
    sRow,
    sId
  );
  const k3 = h("span.wb-s1-kicker", C.s3Kicker);
  const head = h("div.wb-s8bc-head!C", k3, h("h2#wb-s8bc-style-title.wb-style-title", C.s3Title));
  const errBanner = h("p#wb-style-err.wb-style-err", { role: "alert" });
  errBanner.hidden = true;
  const cons = h("div.wb-s8-console!CN", coatSec, profSec, shutSec, errBanner);
  const layout = h("div.wb-s8bc-layout!CF", head, stage, cons);
  const acts = W.acts(go, "v13-welcome-step2", "v13-welcome-step4", "wb-s8-style-next", C.s3Cta);
  const pA = { "data-panel": "v13-welcome-step3" };
  const panel = h("section#panel-step8.wb-step-panel.wb-style-panel!C", pA, layout, acts);

  /** @param {string} k @param {HTMLElement} el @param {string} cls @param {number} ms */
  function pulse(k, el, cls, ms) {
    W.retrigger(el, cls);
    W.clr(timers, [k]);
    timers[k] = window.setTimeout(() => {
      delete timers[k];
      el.classList.remove(cls);
    }, ms);
  }

  /** @param {boolean} ring @param {boolean} shut @param {boolean} m */
  function triggerFeedback(ring, shut, m) {
    if (m) mascot.pulse();
    if (ring) pulse("r", stage, "is-pulsing", 280);
    if (soundMode !== "mute") pulse("w", waveEl, "is-burst", 420);
    if (shut) pulse("f", flashCurtain, "is-flashing", 280);
  }

  /** @param {HTMLButtonElement[]} btns @param {string} k @param {string} v @param {boolean} dis */
  function syncR(btns, k, v, dis) {
    btns.forEach((b) => {
      const a = b.dataset[k] === v;
      b.classList.toggle("is-active", a);
      b.setAttribute("aria-checked", String(a));
      b.disabled = dis;
    });
  }

  function syncUi() {
    const muted = soundMode === "mute";
    coatMeta.textContent = coatChipLbl.textContent = M.coatLabels[coating] || "Опал";
    profMeta.textContent = M.profileMetas[soundMode];
    shutMeta.textContent = muted ? "Выключено" : M.shutterMetas[shutterSoundId];
    soundChipLbl.textContent = muted ? "Тихий режим" : M.shutterNames[shutterSoundId] || "Кристалл";
    shutChipBtn.disabled = muted;
    [stage, waveEl, shutSec].forEach((el) => el.classList.toggle("is-muted", muted));
    syncR(coatBtns, "styleCoat", coating, false);
    syncR(profBtns, "styleProfile", soundMode, false);
    syncR(shutBtns, "styleShutter", shutterSoundId, muted);
  }

  /** @param {string} [msg] */
  function setErr(msg = "") {
    errBanner.textContent = msg;
    errBanner.hidden = !msg;
  }

  /** @param {string} [msg] */
  function rollbackFromSettings(msg) {
    const snap = callbacks.getSettings?.();
    if (snap) {
      AudioFX.setEnabled(snap.audioFxEnabled);
      AudioFX.setSoundProfile(snap.soundProfile);
      AudioFX.setShutterSoundId(snap.shutterSoundId);
    }
    hydrate();
    setErr(msg || "Не удалось сохранить настройку");
  }

  /** @param {import("../core/types.js").CoatingTheme} next */
  function selectCoating(next) {
    const res = callbacks.onUpdateSettings?.({ coating: next });
    if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
    coating = next;
    setErr();
    if (soundMode !== "mute") AudioFX.themeChord(next);
    triggerFeedback(true, false, true);
    syncUi();
  }

  /** @param {"kalimba" | "studio" | "mute"} next */
  function selectProfile(next) {
    if (next === "mute") {
      try {
        window.speechSynthesis?.cancel?.();
      } catch {
        /* noop */
      }
      AudioFX.setEnabled(false);
      const res = callbacks.onUpdateSettings?.({ audioFxEnabled: false });
      if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
      soundMode = next;
      setErr();
    } else {
      AudioFX.setEnabled(true);
      AudioFX.setSoundProfile(next);
      const res = callbacks.onUpdateSettings?.({ audioFxEnabled: true, soundProfile: next });
      if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
      soundMode = next;
      setErr();
      previewSoundProfile(AudioFX, next);
      triggerFeedback(true, false, true);
    }
    syncUi();
  }

  /** @param {import("../core/types.js").ShutterSoundId} next */
  function selectShutter(next) {
    if (soundMode === "mute") return;
    AudioFX.setShutterSoundId(next);
    const res = callbacks.onUpdateSettings?.({ shutterSoundId: next });
    if (res && res.ok === false && res.quotaExceeded) return rollbackFromSettings(res.error);
    shutterSoundId = next;
    setErr();
    AudioFX.shutter(true, false, next);
    triggerFeedback(true, true, true);
    syncUi();
  }

  function hydrate() {
    const snap = callbacks.getSettings?.();
    coating = snap?.coating ?? callbacks.getCoating?.() ?? "opal";
    const fbOn = callbacks.isAudioEnabled?.() ?? AudioFX.audioFxEnabled;
    const on = snap ? snap.audioFxEnabled : fbOn;
    soundMode = on ? (snap?.soundProfile ?? AudioFX.soundProfile ?? "kalimba") : "mute";
    shutterSoundId = snap?.shutterSoundId ?? AudioFX.shutterSoundId ?? "crystal";
    setErr();
    syncUi();
  }

  function pauseTransient() {
    W.clr(timers);
    setErr();
    stage.classList.remove("is-pulsing");
    waveEl.classList.remove("is-burst");
    flashCurtain.classList.remove("is-flashing");
  }
  hydrate();
  const destroy = () => {
    pauseTransient();
    mascot.destroy();
  };
  return { panel, hydrate, pauseTransient, destroy };
}
