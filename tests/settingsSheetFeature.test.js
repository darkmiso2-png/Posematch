import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioFX } from "../src/services/audioFx.js";
import { Haptics } from "../src/services/hapticsService.js";
import { getState, updateSettings } from "../src/state/store.js";
import { createBottomSheetController } from "../src/ui/bottomSheet.js";
import { createSettingsScreen } from "../src/ui/screens/settingsScreen.js";
import { createToastController } from "../src/ui/toastController.js";

function installMinimalDom() {
  /** @param {string} tag */
  const makeEl = (tag) => {
    const classes = new Set();
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Array<(e?: any) => void>>} */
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
      className: "",
      textContent: "",
      value: "",
      placeholder: "",
      disabled: false,
      hidden: false,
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
      removeEventListener: () => {},
      dispatchEvent: (ev) => {
        for (const fn of listeners[ev.type] || []) fn(ev);
      },
      click: () => {
        if (!el.disabled) {
          for (const fn of listeners.click || []) fn({ target: el });
        }
      }
    };
    return el;
  };

  /** @param {any} node @param {(n: any) => boolean} pred @returns {any[]} */
  const findAll = (node, pred) => {
    const out = [];
    if (pred(node)) out.push(node);
    for (const c of node.children || []) out.push(...findAll(c, pred));
    return out;
  };
  /** @param {any} node @returns {string} */
  const allText = (node) =>
    [node.textContent || "", ...(node.children || []).map((c) => allText(c))].join(" ");

  vi.stubGlobal("window", {
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn(),
    matchMedia: vi.fn(() => ({ matches: false }))
  });
  vi.stubGlobal("document", {
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });

  return { makeEl, findAll, allText };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  updateSettings({
    parktronic: true,
    autoThreshold: 80,
    voiceHints: false,
    hintLang: "auto",
    lang: "RU",
    aspectRatio: "4:3",
    timer: 0,
    defaultCamera: "front",
    grid: false,
    horizonLevel: true,
    mirrorFrontCamera: true,
    hdQuality: true,
    audioFxEnabled: true,
    soundProfile: "kalimba",
    shutterSoundId: "crystal",
    coating: "sakura"
  });
});

describe("SettingsScreen (0.4)", () => {
  it("renders sections, Clear Glass badge, Полный aspect, disabled subrows & Pozy v1.2 card", () => {
    const { makeEl, findAll, allText } = installMinimalDom();
    const root = makeEl("section");

    const onOpenPrivacySheet = vi.fn();
    const onApplyCoating = vi.fn();
    const screen = createSettingsScreen(/** @type {any} */ (root), {
      onOpenPrivacySheet,
      onOpenLangSheet: vi.fn(),
      onExportPoses: vi.fn(),
      onImportPoses: vi.fn(),
      onApplyCoating
    });
    screen.render(getState());

    expect(allText(root)).toContain("Настройки");
    const badge = findAll(root, (n) => n.className === "privacy-badge")[0];
    expect(allText(badge)).toContain("100% локально");
    badge.click();
    expect(onOpenPrivacySheet).toHaveBeenCalledTimes(1);

    const fullBtn = findAll(root, (n) => n.dataset?.value === "full")[0];
    expect(fullBtn.textContent).toBe("Полный");
    fullBtn.click();
    expect(getState().settings.aspectRatio).toBe("full");

    const hintGroup = findAll(root, (n) => n.getAttribute?.("aria-label") === "Язык подсказок")[0];
    const hintBtns = findAll(hintGroup, (n) => n.tagName === "BUTTON");
    expect(hintBtns[0].disabled).toBe(true);

    findAll(root, (n) => n.dataset?.settingKey === "voiceHints")[0].click();
    screen.render(getState());
    expect(getState().settings.voiceHints).toBe(true);
    expect(getState().settings.voice).toBe(true);
    expect(hintBtns[0].disabled).toBe(false);

    findAll(root, (n) => n.dataset?.settingKey === "audioFxEnabled")[0].click();
    screen.render(getState());
    expect(getState().settings.audioFxEnabled).toBe(false);
    expect(findAll(root, (n) => n.className === "set-combo-btn")[0].disabled).toBe(true);

    const themeSpy = vi.spyOn(AudioFX, "themeChord").mockImplementation(() => {});
    const tapSpy = vi.spyOn(Haptics, "tap").mockImplementation(() => {});
    findAll(root, (n) => n.dataset?.coating === "mint")[0].click();
    expect(onApplyCoating).toHaveBeenCalledWith("mint");
    expect(themeSpy).toHaveBeenCalledWith("mint");
    expect(tapSpy).toHaveBeenCalled();
    expect(getState().settings.coating).toBe("mint");

    const aboutCard = findAll(root, (n) => n.className.includes("pozy-settings-card"))[0];
    expect(allText(aboutCard)).toContain("Pozy v1.2");
    expect(allText(aboutCard)).toContain("Здесь живёт Пози.");
    screen.destroy();
  });
});

describe("BottomSheet & ToastController hygiene", () => {
  it("blocks toasts over open sheet, triggers softDismiss on explicit close & validates import", () => {
    const { makeEl, findAll, allText } = installMinimalDom();
    const toastEl = makeEl("div");
    const sheetEl = makeEl("div");

    /** @type {ReturnType<typeof createBottomSheetController> | null} */
    let sheetCtrl = null;
    const toast = createToastController(/** @type {any} */ (toastEl), {
      isBlocked: () => Boolean(sheetCtrl?.isOpen())
    });

    const onImportPosesJson = vi.fn(() => false);
    sheetCtrl = createBottomSheetController({
      container: /** @type {any} */ (sheetEl),
      getUiLang: () => "RU",
      onBeforeOpen: () => toast.dismiss(),
      onSelectUiLang: vi.fn(),
      onImportPosesJson
    });

    expect(toast.show("Коллекция из 3 поз скопирована", { star: true })).toBe(true);
    expect(toast.isVisible()).toBe(true);

    sheetCtrl.open("privacy");
    expect(sheetCtrl.isOpen()).toBe(true);
    expect(toast.isVisible()).toBe(false);
    expect(toast.show("Blocked")).toBe(false);

    const dismissSpy = vi.spyOn(AudioFX, "softDismiss").mockImplementation(() => {});
    const tickSpy = vi.spyOn(Haptics, "tick").mockImplementation(() => {});
    findAll(sheetEl, (n) => n.className.includes("privacy-sheet-btn"))[0].click();
    expect(sheetCtrl.isOpen()).toBe(false);
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(tickSpy).toHaveBeenCalledTimes(1);

    sheetCtrl.open("importPoses");
    const ta = findAll(sheetEl, (n) => n.className === "import-textarea")[0];
    const submitBtn = findAll(sheetEl, (n) => n.textContent === "Импортировать")[0];
    expect(ta.placeholder).toContain('"app":"Pozy"');
    expect(submitBtn.disabled).toBe(true);

    ta.value = "{bad json";
    ta.dispatchEvent({ type: "input" });
    expect(submitBtn.disabled).toBe(false);

    const form = findAll(sheetEl, (n) => n.className === "import-form")[0];
    form.dispatchEvent({ type: "submit", preventDefault: vi.fn() });
    expect(onImportPosesJson).toHaveBeenCalledWith("{bad json");
    expect(findAll(sheetEl, (n) => n.className === "import-error")[0].hidden).toBe(false);

    sheetCtrl.registerView("customSheet", (panel) => {
      const p = makeEl("p");
      p.textContent = "Custom";
      panel.appendChild(/** @type {any} */ (p));
    });
    expect(sheetCtrl.open("customSheet")).toBe(true);
    expect(allText(sheetEl)).toContain("Custom");

    sheetCtrl.destroy();
    toast.destroy();
  });
});
