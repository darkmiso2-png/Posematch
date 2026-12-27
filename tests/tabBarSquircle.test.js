import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../src/state/storeHelpers.js";
import { createFloatingTabBar } from "../src/ui/floatingTabBar.js";
import { installOpalGlint } from "../src/ui/opalGlint.js";
import { createSquircleMascot } from "../src/ui/squircleMascot.js";

function installMinimalDom() {
  /** @param {string} tag */
  const makeEl = (tag) => {
    const classes = new Set();
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Array<() => void>>} */
    const listeners = {};
    const el = {
      tagName: tag.toUpperCase(),
      children: /** @type {any[]} */ ([]),
      dataset: /** @type {Record<string, string>} */ ({}),
      style: {
        setProperty: vi.fn((k, v) => {
          el.style[k] = v;
        })
      },
      offsetLeft: 10,
      offsetWidth: 72,
      offsetHeight: 40,
      className: "",
      textContent: "",
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, force) => {
          const next = force !== undefined ? force : !classes.has(n);
          if (next) classes.add(n);
          else classes.delete(n);
          return next;
        },
        contains: (n) => classes.has(n)
      },
      setAttribute: (k, v) => {
        attrs[k] = String(v);
      },
      getAttribute: (k) => attrs[k] ?? null,
      removeAttribute: (k) => {
        delete attrs[k];
      },
      appendChild: (child) => {
        el.children.push(child);
        return child;
      },
      append: (...nodes) => el.children.push(...nodes),
      insertBefore: (node) => {
        el.children.unshift(node);
        return node;
      },
      replaceChildren: (...nodes) => {
        el.children = [...nodes];
      },
      remove: () => {},
      addEventListener: (ev, fn) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      getContext: () => null,
      click: () => {
        for (const fn of listeners.click || []) fn();
      }
    };
    return el;
  };

  vi.stubGlobal("document", {
    createElement: makeEl,
    createElementNS: (_ns, tag) => makeEl(tag),
    visibilityState: "visible",
    addEventListener: vi.fn()
  });
  vi.stubGlobal("window", {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (fn) => {
      fn(0);
      return 1;
    },
    cancelAnimationFrame: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    matchMedia: () => ({ matches: true })
  });
  return { makeEl };
}

describe("opalGlint & squircleMascot & floatingTabBar", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("фиксирует --opal-angle на 135deg при prefers-reduced-motion: reduce", () => {
    const { makeEl } = installMinimalDom();
    const shell = makeEl("main");
    const stop = installOpalGlint(/** @type {any} */ (shell));
    expect(shell.style.setProperty).toHaveBeenCalledWith("--opal-angle", "135deg");
    stop();
  });

  it("сквиркл Pozy поддерживает эмоции, сон, пробуждение и очищает таймеры", () => {
    vi.useFakeTimers();
    installMinimalDom();
    const mascot = createSquircleMascot({ size: "tab", enableMicroEmotions: true });
    expect(mascot.el.dataset.emotion).toBe("idle");
    expect(mascot.el.dataset.size).toBe("tab");

    mascot.update({ sleeping: true });
    expect(mascot.el.dataset.sleeping).toBe("true");
    expect(mascot.el.dataset.emotion).toBe("squint");

    mascot.update({ sleeping: false, fixedExpression: "squint" });
    expect(mascot.el.dataset.sleeping).toBe("false");
    expect(mascot.el.dataset.emotion).toBe("squint");
    mascot.update({ fixedExpression: null });

    mascot.update({ sleeping: false });
    mascot.triggerWakeBlink();
    vi.advanceTimersByTime(120);
    expect(mascot.el.dataset.blinking).toBe("true");
    vi.advanceTimersByTime(160);
    expect(mascot.el.dataset.blinking).toBe("false");
    mascot.destroy();
  });

  it("таб-бар содержит 5 слотов (Позы, Идеи, Камера/Pozy, Галерея, Настройки), sparkle-иконку и пилюлю без #34D399", () => {
    vi.useFakeTimers();
    const { makeEl } = installMinimalDom();
    const container = makeEl("div");
    const scrim = makeEl("div");
    const onNavigate = vi.fn();

    const tabBar = createFloatingTabBar({
      container: /** @type {any} */ (container),
      scrimEl: /** @type {any} */ (scrim),
      onNavigate
    });

    const nav = container.children[0];
    const labels = nav.children
      .filter((c) => c.dataset?.tab)
      .map((c) => c.children.find((x) => x.tagName === "SPAN")?.textContent);
    expect(labels).toEqual(["Позы", "Идеи", "Галерея", "Настройки"]);
    expect(nav.children[3].className).toContain("tab-cam-slot");

    const ideasBtn = nav.children[2];
    expect(ideasBtn.dataset.tab).toBe("ideas");
    const ideasSvg = ideasBtn.children[0];
    expect(ideasSvg.children[0].tagName.toLowerCase()).toBe("circle");
    expect(ideasSvg.children[1].tagName.toLowerCase()).toBe("polygon");
    expect(ideasSvg.children[1].getAttribute("points")).toContain("16.24 7.76");

    const state = createInitialState();
    state.currentScreen = "hub";
    state.activeReference = state.presets[0];
    tabBar.render(state);
    expect(container.classList.contains("is-hidden")).toBe(false);
    const camSlot = nav.children[3];
    expect(camSlot.classList.contains("is-armed")).toBe(true);

    const pill = nav.children[0];
    for (const [idx, tabScreen] of /** @type {const} */ ([
      [1, "hub"],
      [4, "gallery"],
      [5, "settings"],
      [2, "ideas"]
    ])) {
      nav.children[idx].offsetLeft = idx * 64;
      nav.children[idx].offsetWidth = 60;
      state.currentScreen = tabScreen;
      tabBar.render(state);
      expect(pill.classList.contains("is-visible")).toBe(true);
      expect(pill.style.width).toBe("56px");
      expect(pill.style.transform).toBe(`translate3d(${idx * 64 + 2}px, 0, 0)`);
      expect(nav.children[idx].classList.contains("is-active")).toBe(true);
    }

    ideasBtn.click();
    expect(onNavigate).not.toHaveBeenCalled();
    nav.children[1].click();
    expect(onNavigate).toHaveBeenCalledWith("hub");

    state.currentScreen = "camera";
    tabBar.render(state);
    expect(container.classList.contains("is-hidden")).toBe(true);
    expect(pill.classList.contains("is-visible")).toBe(false);

    tabBar.triggerSleepForTest();
    tabBar.destroy();
  });
});
