/**
 * DOM-хелперы живого переключения языка `RU <-> EN` без перезагрузки (`[4.5]`).
 * Обходит дерево строго через `.children` (без `querySelectorAll`, совместимо с
 * `tests/posesDomMock.js` и `tests/diagnosticsFeature.test.js`). Запрещено вызывать в `rAF`.
 */
import { normalizeUiLang, t } from "../core/i18n.js";

/** @typedef {"text" | "aria" | "title" | "placeholder"} I18nAttrKind */

/** @type {Readonly<Record<I18nAttrKind, { ds: string, attr: string }>>} */
const ATTR_SPEC = Object.freeze({
  text: Object.freeze({ ds: "i18n", attr: "data-i18n" }),
  aria: Object.freeze({ ds: "i18nAria", attr: "data-i18n-aria" }),
  title: Object.freeze({ ds: "i18nTitle", attr: "data-i18n-title" }),
  placeholder: Object.freeze({ ds: "i18nPlaceholder", attr: "data-i18n-placeholder" })
});

/** @type {readonly (readonly [import("../core/types.js").ScreenId, string])[]} */
const SCREEN_ARIA_KEYS = Object.freeze([
  ["hub", "screen.hub"],
  ["ideas", "screen.ideas"],
  ["calibration", "screen.calibration"],
  ["camera", "screen.camera"],
  ["gallery", "screen.gallery"],
  ["settings", "screen.settings"]
]);

/** @param {any} node @param {string} ds @param {string} attr @returns {string} */
function readDataAttr(node, ds, attr) {
  const fromDs = node?.dataset?.[ds];
  if (typeof fromDs === "string" && fromDs) return fromDs;
  const fromAttr = typeof node?.getAttribute === "function" ? node.getAttribute(attr) : null;
  return typeof fromAttr === "string" ? fromAttr : "";
}

/** @param {any} node @param {string} ds @param {string} attr @param {string} value */
function writeDataAttr(node, ds, attr, value) {
  if (node?.dataset && typeof node.dataset === "object") node.dataset[ds] = value;
  if (typeof node?.setAttribute === "function") node.setAttribute(attr, value);
}

/** @param {any} node @returns {Record<string, string | number> | null} */
function readParams(node) {
  const raw = readDataAttr(node, "i18nParams", "data-i18n-params");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** @param {any} node @param {I18nAttrKind} kind @param {string} text */
function applyValueToNode(node, kind, text) {
  if (kind === "text") {
    if (!node.children || node.children.length === 0) node.textContent = text;
    return;
  }
  if (kind === "aria") {
    node.setAttribute?.("aria-label", text);
    return;
  }
  if (kind === "title") {
    node.setAttribute?.("title", text);
    return;
  }
  node.setAttribute?.("placeholder", text);
  if (node.tagName === "INPUT" || node.tagName === "TEXTAREA") node.placeholder = text;
}

/** @param {any} node @param {import("../core/types.js").UiLang} lang */
function applyNodeBindings(node, lang) {
  const params = readParams(node);
  const textKey = readDataAttr(node, ATTR_SPEC.text.ds, ATTR_SPEC.text.attr);
  if (textKey) applyValueToNode(node, "text", t(textKey, lang, params));
  const ariaKey = readDataAttr(node, ATTR_SPEC.aria.ds, ATTR_SPEC.aria.attr);
  if (ariaKey) applyValueToNode(node, "aria", t(ariaKey, lang, params));
  const titleKey = readDataAttr(node, ATTR_SPEC.title.ds, ATTR_SPEC.title.attr);
  if (titleKey) applyValueToNode(node, "title", t(titleKey, lang, params));
  const phKey = readDataAttr(node, ATTR_SPEC.placeholder.ds, ATTR_SPEC.placeholder.attr);
  if (phKey) applyValueToNode(node, "placeholder", t(phKey, lang, params));
}

/**
 * Помечает DOM-узел ключом локализации и сразу применяет начальную строку.
 * Для `attr === "text"` применяется строго к листовым узлам (без дочерних элементов).
 * @template {Element | null | undefined} T
 * @param {T} el
 * @param {string} key
 * @param {I18nAttrKind} [attr]
 * @param {unknown} [lang]
 * @param {Readonly<Record<string, string | number>> | null} [params]
 * @returns {T}
 */
export function markI18n(el, key, attr = "text", lang = "RU", params = null) {
  if (!el || !key) return el;
  const spec = ATTR_SPEC[attr] || ATTR_SPEC.text;
  const node = /** @type {any} */ (el);
  if (attr === "text" && node.children && node.children.length > 0) return el;
  writeDataAttr(node, spec.ds, spec.attr, key);
  if (params && typeof params === "object") {
    writeDataAttr(node, "i18nParams", "data-i18n-params", JSON.stringify(params));
  }
  applyValueToNode(node, attr, t(key, normalizeUiLang(lang), params));
  return el;
}

/**
 * Обновляет все помеченные `data-i18n*` узлы внутри `root` обходом `.children`.
 * Пропускает проход при совпадении `root.dataset.i18nLang === lang` (если `!opts?.force`).
 * @param {Element | null | undefined} root
 * @param {unknown} [lang]
 * @param {{ force?: boolean }} [opts]
 * @returns {boolean}
 */
export function applyI18nTree(root, lang = "RU", opts = { force: false }) {
  if (!root) return false;
  const norm = normalizeUiLang(lang);
  const rootNode = /** @type {any} */ (root);
  const prevLang = readDataAttr(rootNode, "i18nLang", "data-i18n-lang");
  if (!opts?.force && prevLang === norm) return false;

  /** @type {any[]} */
  const stack = [rootNode];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    applyNodeBindings(node, norm);
    const kids = node.children;
    if (kids && kids.length > 0) {
      for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
    }
  }
  writeDataAttr(rootNode, "i18nLang", "data-i18n-lang", norm);
  return true;
}

/**
 * Синхронизирует `document.documentElement.lang` (`"ru" | "en"`) и `aria-label` всех 6 экранов.
 * @param {unknown} [lang]
 * @param {Partial<Record<import("../core/types.js").ScreenId, Element | null | undefined>> | null} [screens]
 */
export function syncDocumentLang(lang = "RU", screens = null) {
  const norm = normalizeUiLang(lang);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = norm === "EN" ? "en" : "ru";
  }
  if (!screens || typeof screens !== "object") return;
  for (const [id, key] of SCREEN_ARIA_KEYS) {
    const section = screens[id];
    if (section && typeof section.setAttribute === "function") {
      section.setAttribute("aria-label", t(key, norm));
    }
  }
}
