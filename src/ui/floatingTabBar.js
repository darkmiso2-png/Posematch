import { AudioFX, playKalimbaNote } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSquircleMascot } from "./squircleMascot.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const TAB_SCREENS = new Set(["hub", "ideas", "gallery", "settings"]);
/** @type {Record<string, number>} */
const GLANCE_SHIFTS = { hub: -1.85, ideas: -1.35, gallery: 1.35, settings: 1.85 };

/** @type {Record<string, readonly Record<string, string>[]>} */
const TAB_ICON_SPECS = {
  pose: [
    { tag: "circle", cx: "12", cy: "5.2", r: "2.2" },
    { tag: "path", d: "M7 10.5 L12 8.8 L17 10.5 M12 8.8 V15.2 M9 20.5 L12 15.2 L15 20.5" }
  ],
  sparkle: [
    {
      tag: "path",
      d: "M12 2.8 C12.55 8.1 15.9 11.45 21.2 12 C15.9 12.55 12.55 15.9 12 21.2 C11.45 15.9 8.1 12.55 2.8 12 C8.1 11.45 11.45 8.1 12 2.8 Z"
    }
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
 */

/**
 * Плавающий 5-слотовый концентрический таб-бар со скользящей капсулой и сквирклом Pozy:
 * Позы, Идеи, Камера (Pozy), Галерея, Настройки.
 * @param {FloatingTabBarOptions} options
 */
export function createFloatingTabBar(options) {
  const { container, scrimEl = null, onNavigate, onReselectTab, onOpenSettings } = options;

  let currentScreen = /** @type {import("../core/types.js").ScreenId} */ ("camera");
  let isArmed = false;
  let wasArmed = false;
  /** @type {string | null} */
  let lastArmedRefId = null;
  let isSleeping = false;
  let isLaunching = false;
  let lastGlanceAt = 0;

  /** @type {number | null} */
  let sleepTimerId = null;
  /** @type {number | null} */
  let glanceTimerId = null;
  /** @type {number | null} */
  let launchTimerId = null;
  /** @type {number | null} */
  let reactTimerId = null;
  /** @type {number | null} */
  let pillRafId = null;

  const nav = document.createElement("nav");
  nav.className = "tab-bar glass glass--strong opal";
  nav.setAttribute("aria-label", "Навигация");

  const pill = document.createElement("span");
  pill.className = "tab-sliding-pill";
  pill.setAttribute("aria-hidden", "true");
  nav.appendChild(pill);

  /** @type {Record<string, HTMLButtonElement>} */
  const tabBtns = {};

  /**
   * @param {string} id
   * @param {string} iconKind
   * @param {string} label
   * @param {() => void} onClick
   */
  function makeTabBtn(id, iconKind, label, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-btn";
    btn.dataset.tab = id;
    btn.appendChild(createTabIcon(iconKind));
    const span = document.createElement("span");
    span.textContent = label;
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
  camBtn.setAttribute("aria-label", "Открыть камеру");
  camBtn.appendChild(pozy.el);
  camSlot.append(camBtn);

  /** @param {number | null} id */
  const dropTimer = (id) => {
    if (id !== null) window.clearTimeout(id);
    return null;
  };

  function clearSleepTimer() {
    sleepTimerId = dropTimer(sleepTimerId);
  }

  function scheduleSleepTimer() {
    clearSleepTimer();
    const delayMs = 35000 + Math.floor(Math.random() * 5000);
    sleepTimerId = window.setTimeout(() => {
      sleepTimerId = null;
      isSleeping = true;
      pozy.update({ sleeping: isArmed ? false : true, eyeShiftX: 0 });
    }, delayMs);
  }

  function registerActivity() {
    const wasSleeping = isSleeping;
    if (wasSleeping) {
      isSleeping = false;
      pozy.update({ sleeping: false });
      pozy.triggerWakeBlink();
    }
    scheduleSleepTimer();
    return wasSleeping;
  }

  /** @param {string} tabId */
  function triggerGlance(tabId) {
    const shift = GLANCE_SHIFTS[tabId] || 0;
    if (!shift) return;
    const now = Date.now();
    if (now - lastGlanceAt < 1500) return;
    lastGlanceAt = now;
    glanceTimerId = dropTimer(glanceTimerId);
    pozy.update({ eyeShiftX: shift });
    glanceTimerId = window.setTimeout(() => {
      glanceTimerId = null;
      pozy.update({ eyeShiftX: 0 });
    }, 700);
  }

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

  /** @param {import("../core/types.js").ScreenId} target */
  function handleTabClick(target) {
    const wasSleeping = registerActivity();
    if (currentScreen !== target) {
      AudioFX.tabClick();
      Haptics.tick();
      if (!wasSleeping) triggerGlance(target);
      onNavigate(target);
    } else {
      onReselectTab?.(target);
    }
  }

  const posesBtn = makeTabBtn("hub", "pose", "Позы", () => handleTabClick("hub"));
  const ideasBtn = makeTabBtn("ideas", "sparkle", "Идеи", () => handleTabClick("ideas"));
  const galleryBtn = makeTabBtn("gallery", "gallery", "Галерея", () => handleTabClick("gallery"));
  const settingsBtn = makeTabBtn("settings", "settings", "Настройки", () => {
    if (onOpenSettings) {
      const wasSleeping = registerActivity();
      AudioFX.tabClick();
      Haptics.tick();
      if (!wasSleeping) triggerGlance("settings");
      onOpenSettings();
    } else {
      handleTabClick("settings");
    }
  });

  camBtn.addEventListener("click", () => {
    if (isLaunching) return;
    isLaunching = true;
    playKalimbaNote();
    Haptics.tap();
    clearSleepTimer();
    isSleeping = false;
    glanceTimerId = dropTimer(glanceTimerId);
    camBtn.classList.add("is-flashing");
    pozy.update({ sleeping: false, fixedExpression: "happy", eyeShiftX: 0 });
    pozy.pulse();
    launchTimerId = dropTimer(launchTimerId);
    launchTimerId = window.setTimeout(() => {
      launchTimerId = null;
      isLaunching = false;
      camBtn.classList.remove("is-flashing");
      pozy.update({ fixedExpression: "idle" });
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
    currentScreen = state.currentScreen;
    const visible =
      TAB_SCREENS.has(currentScreen) && !(currentScreen === "hub" && state.seriesMode);
    container.classList.toggle("is-hidden", !visible);
    container.setAttribute("aria-hidden", String(!visible));
    scrimEl?.classList.toggle("is-visible", visible);

    const activeRefId = state.activeReference?.id || null;
    isArmed =
      Boolean(state.activeReference) || state.seriesIds.length > 0 || state.poseQueue.length > 0;
    camSlot.classList.toggle("is-armed", isArmed);
    camBtn.classList.toggle("is-armed", isArmed);
    camBtn.setAttribute("aria-label", isArmed ? "Снимать выбранную позу" : "Открыть камеру");

    const armedChanged =
      isArmed && (!wasArmed || (activeRefId !== null && activeRefId !== lastArmedRefId));
    if (visible && armedChanged) {
      camBtn.classList.remove("is-reacting");
      camBtn.classList.add("is-reacting");
      reactTimerId = dropTimer(reactTimerId);
      reactTimerId = window.setTimeout(() => {
        reactTimerId = null;
        camBtn.classList.remove("is-reacting");
      }, 520);
    } else if (!isArmed) {
      reactTimerId = dropTimer(reactTimerId);
      camBtn.classList.remove("is-reacting");
    }
    wasArmed = isArmed;
    lastArmedRefId = activeRefId;

    for (const [id, btn] of Object.entries(tabBtns)) {
      const isActive = id === currentScreen;
      btn.classList.toggle("is-active", isActive);
      if (isActive) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }

    pozy.update({
      active: visible,
      sleeping: isArmed ? false : isSleeping
    });
    if (visible) {
      scheduleSleepTimer();
      updatePill();
      if (pillRafId !== null) window.cancelAnimationFrame?.(pillRafId);
      pillRafId = window.requestAnimationFrame(() => {
        pillRafId = null;
        updatePill();
      });
    } else {
      clearSleepTimer();
      if (pillRafId !== null) {
        window.cancelAnimationFrame?.(pillRafId);
        pillRafId = null;
      }
      updatePill();
    }
  }

  return {
    render,
    triggerSleepForTest() {
      isSleeping = true;
      pozy.update({ sleeping: isArmed ? false : true });
    },
    destroy() {
      clearSleepTimer();
      glanceTimerId = dropTimer(glanceTimerId);
      launchTimerId = dropTimer(launchTimerId);
      reactTimerId = dropTimer(reactTimerId);
      if (pillRafId !== null) {
        window.cancelAnimationFrame?.(pillRafId);
        pillRafId = null;
      }
      ro?.disconnect();
      pozy.destroy();
    }
  };
}
