import { normalizeUiLang } from "../core/i18n.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createTabBarArmedController, createTabPozyActivity } from "./floatingTabBarArmed.js";
import { applyI18nTree, markI18n } from "./i18nDom.js";
import { createSquircleMascot } from "./squircleMascot.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const TAB_SCREENS = new Set(["hub", "ideas", "gallery", "settings"]);

/** @type {Record<string, readonly Record<string, string>[]>} */
const TAB_ICON_SPECS = {
  pose: [
    { tag: "rect", x: "3.5", y: "3.5", width: "7", height: "7", rx: "2" },
    { tag: "rect", x: "13.5", y: "3.5", width: "7", height: "7", rx: "2" },
    { tag: "rect", x: "3.5", y: "13.5", width: "7", height: "7", rx: "2" },
    { tag: "rect", x: "13.5", y: "13.5", width: "7", height: "7", rx: "2" }
  ],
  compass: [
    { tag: "circle", cx: "12", cy: "12", r: "9" },
    { tag: "polygon", points: "16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" }
  ],
  gallery: [
    { tag: "rect", x: "3.5", y: "4.5", width: "17", height: "15", rx: "3.5" },
    { tag: "circle", cx: "9", cy: "10", r: "1.6" },
    { tag: "path", d: "M5 17.5 L10 13 L13.5 16 L16.2 13.8 L19.5 17.5" }
  ],
  settings: [
    { tag: "circle", cx: "12", cy: "12", r: "3" },
    {
      tag: "path",
      d: "M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"
    }
  ]
};

/** @param {string} kind */
function createTabIcon(kind) {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of [
    ["width", "20"],
    ["height", "20"],
    ["viewBox", "0 0 24 24"],
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "1.75"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
    ["aria-hidden", "true"]
  ]) {
    svg.setAttribute(k, v);
  }
  for (const spec of TAB_ICON_SPECS[kind] || TAB_ICON_SPECS.settings) {
    const node = document.createElementNS(SVG_NS, spec.tag);
    for (const [k, v] of Object.entries(spec)) {
      if (k !== "tag") node.setAttribute(k, v);
    }
    svg.appendChild(node);
  }
  return svg;
}

/**
 * @typedef {Object} FloatingTabBarOptions
 * @property {HTMLElement} container
 * @property {HTMLElement | null} [scrimEl]
 * @property {(screen: import("../core/types.js").ScreenId) => void} onNavigate
 * @property {(screen: import("../core/types.js").ScreenId) => void} [onReselectTab]
 * @property {() => void} [onOpenSettings]
 * @property {() => boolean} [canLaunchCamera]
 */

/**
 * Плавающий 5-слотовый концентрический таб-бар со скользящей капсулой и сквирклом Pozy:
 * Позы, Идеи, Камера (Pozy), Галерея, Настройки.
 * @param {FloatingTabBarOptions} options
 */
export function createFloatingTabBar(options) {
  const {
    container,
    scrimEl = null,
    onNavigate,
    onReselectTab,
    onOpenSettings,
    canLaunchCamera
  } = options;

  let currentScreen = /** @type {import("../core/types.js").ScreenId} */ ("camera");
  let isArmed = false;
  let isLaunching = false;
  /** @type {number | null} */
  let launchTimerId = null;
  /** @type {number | null} */
  let pillRafId = null;

  const nav = document.createElement("nav");
  nav.className = "tab-bar glass glass--strong opal";
  markI18n(nav, "tab.nav", "aria");

  const pill = document.createElement("span");
  pill.className = "tab-sliding-pill";
  pill.setAttribute("aria-hidden", "true");
  nav.appendChild(pill);

  /** @type {Record<string, HTMLButtonElement>} */
  const tabBtns = {};

  /**
   * @param {string} id
   * @param {string} iconKind
   * @param {string} labelKey
   * @param {() => void} onClick
   */
  function makeTabBtn(id, iconKind, labelKey, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-btn";
    btn.dataset.tab = id;
    btn.appendChild(createTabIcon(iconKind));
    const span = document.createElement("span");
    markI18n(span, labelKey);
    btn.appendChild(span);
    btn.addEventListener("click", onClick);
    tabBtns[id] = btn;
    return btn;
  }

  const pozy = createSquircleMascot({
    size: "tab",
    interactive: false,
    active: false,
    enableMicroEmotions: true,
    fixedExpression: "idle"
  });

  const camSlot = document.createElement("div");
  camSlot.className = "tab-cam-slot";
  const camBtn = document.createElement("button");
  camBtn.type = "button";
  camBtn.className = "tab-cam-btn";
  markI18n(camBtn, "tab.openCamera", "aria");
  camBtn.appendChild(pozy.el);
  const camLabel = document.createElement("span");
  camLabel.className = "tab-cam-label is-visible";
  camLabel.setAttribute("aria-hidden", "true");
  markI18n(camLabel, "tab.shoot");
  camSlot.append(camBtn, camLabel);

  const armedCtrl = createTabBarArmedController({
    camSlot,
    camBtn,
    camLabel,
    pozy,
    isLaunching: () => isLaunching
  });
  const activity = createTabPozyActivity({ pozy, isArmed: () => isArmed });

  function updatePill() {
    const activeBtn = tabBtns[currentScreen];
    if (!activeBtn || !TAB_SCREENS.has(currentScreen)) {
      pill.classList.remove("is-visible");
      return;
    }
    const left = activeBtn.offsetLeft + 2;
    const width = Math.max(0, activeBtn.offsetWidth - 4);
    if (width > 0) {
      pill.style.width = `${width}px`;
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
      pill.classList.add("is-visible");
    }
  }

  function cancelLaunch() {
    if (launchTimerId !== null) {
      window.clearTimeout(launchTimerId);
      launchTimerId = null;
    }
    if (isLaunching) {
      isLaunching = false;
      camBtn.classList.remove("is-flashing");
      pozy.update({ fixedExpression: "idle" });
    }
  }

  /** @param {import("../core/types.js").ScreenId} target */
  function handleTabClick(target) {
    cancelLaunch();
    const wasSleeping = activity.registerActivity();
    if (currentScreen !== target) {
      AudioFX.tabClick();
      Haptics.tick();
      if (!wasSleeping) activity.triggerGlance(target);
      onNavigate(target);
    } else {
      onReselectTab?.(target);
    }
  }

  const posesBtn = makeTabBtn("hub", "pose", "tab.poses", () => handleTabClick("hub"));
  const ideasBtn = makeTabBtn("ideas", "compass", "tab.ideas", () => handleTabClick("ideas"));
  const galleryBtn = makeTabBtn("gallery", "gallery", "tab.gallery", () =>
    handleTabClick("gallery")
  );
  const settingsBtn = makeTabBtn("settings", "settings", "tab.settings", () => {
    cancelLaunch();
    if (onOpenSettings) {
      const wasSleeping = activity.registerActivity();
      AudioFX.tabClick();
      Haptics.tick();
      if (!wasSleeping) activity.triggerGlance("settings");
      onOpenSettings();
    } else {
      handleTabClick("settings");
    }
  });

  camBtn.addEventListener("click", () => {
    if (isLaunching) return;
    isLaunching = true;
    armedCtrl.cancelReaction();
    activity.playLaunchNote();
    Haptics.tap();
    activity.resetForLaunch();
    camBtn.classList.add("is-flashing");
    pozy.update({ sleeping: false, fixedExpression: "happy", eyeShiftX: 0 });
    pozy.pulse();
    if (launchTimerId !== null) window.clearTimeout(launchTimerId);
    launchTimerId = window.setTimeout(() => {
      launchTimerId = null;
      isLaunching = false;
      camBtn.classList.remove("is-flashing");
      pozy.update({ fixedExpression: "idle" });
      if (canLaunchCamera && !canLaunchCamera()) return;
      onNavigate("camera");
    }, 185);
  });

  nav.append(posesBtn, ideasBtn, camSlot, galleryBtn, settingsBtn);
  container.replaceChildren(nav);

  /** @type {ResizeObserver | null} */
  let ro = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(updatePill);
    ro.observe(nav);
  }

  /** @param {import("../core/types.js").AppState} state */
  function render(state) {
    const lang = normalizeUiLang(state.settings?.lang);
    applyI18nTree(nav, lang);
    const visible =
      TAB_SCREENS.has(state.currentScreen) && !(state.currentScreen === "hub" && state.seriesMode);
    if (!visible || state.currentScreen !== currentScreen) {
      cancelLaunch();
    }
    currentScreen = state.currentScreen;
    container.classList.toggle("is-hidden", !visible);
    container.setAttribute("aria-hidden", String(!visible));
    scrimEl?.classList.toggle("is-visible", visible);

    const armed = armedCtrl.sync(state, visible);
    isArmed = armed.isArmed;
    if (armed.isReacting) activity.setAwake();

    for (const [id, btn] of Object.entries(tabBtns)) {
      const isActive = id === currentScreen;
      btn.classList.toggle("is-active", isActive);
      if (isActive) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }

    pozy.update({
      active: visible,
      sleeping: isArmed ? false : activity.getSleeping()
    });
    if (visible) {
      activity.scheduleSleepTimer();
      updatePill();
      if (pillRafId !== null) window.cancelAnimationFrame?.(pillRafId);
      pillRafId = window.requestAnimationFrame(() => {
        pillRafId = null;
        updatePill();
      });
    } else {
      activity.clearSleepTimer();
      if (pillRafId !== null) {
        window.cancelAnimationFrame?.(pillRafId);
        pillRafId = null;
      }
      updatePill();
    }
  }

  return {
    render,
    cancelLaunch,
    triggerSleepForTest: activity.triggerSleepForTest,
    destroy() {
      armedCtrl.destroy();
      activity.destroy();
      cancelLaunch();
      if (pillRafId !== null) {
        window.cancelAnimationFrame?.(pillRafId);
        pillRafId = null;
      }
      ro?.disconnect();
      pozy.destroy();
    }
  };
}
