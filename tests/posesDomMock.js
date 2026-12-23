import { vi } from "vitest";

/** @param {any} node @param {string} sel */
function matchSimpleSelector(node, sel) {
  if (!node || typeof node !== "object") return false;
  for (const part of sel.split(/(?=[.#\[])/)) {
    if (part.startsWith("#")) {
      if (node.id !== part.slice(1)) return false;
    } else if (part.startsWith(".")) {
      if (!node.classList?.contains(part.slice(1))) return false;
    } else if (part.startsWith("[")) {
      const m = part.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      if (!m) return false;
      const [, attr, val] = m;
      const actual = attr === "data-pose-id" ? node.dataset?.poseId : node.getAttribute?.(attr);
      if (actual !== val) return false;
    } else if (part && node.tagName !== part.toUpperCase()) {
      return false;
    }
  }
  return true;
}

/** @param {any} root @param {string} sel @returns {any[]} */
function queryAll(root, sel) {
  /** @type {any[]} */
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (matchSimpleSelector(c, sel)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

export function installPosesMinimalDom() {
  /** @param {string} tag */
  const makeEl = (tag) => {
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Array<(e?: any) => void>>} */
    const listeners = {};
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      hidden: false,
      disabled: false,
      _text: "",
      get textContent() {
        return el._text || el.children.map((c) => c.textContent || "").join("");
      },
      set textContent(v) {
        el._text = String(v ?? "");
        el.children = [];
      },
      parentElement: /** @type {any} */ (null),
      children: /** @type {any[]} */ ([]),
      dataset: /** @type {Record<string, string>} */ ({}),
      style: /** @type {Record<string, any>} */ ({ setProperty: vi.fn() }),
      _cls: "",
      get className() {
        return el._cls;
      },
      set className(v) {
        el._cls = String(v || "");
      },
      classList: {
        add: (...c) => {
          const s = new Set(el._cls.split(/\s+/).filter(Boolean));
          c.forEach((x) => s.add(x));
          el._cls = [...s].join(" ");
        },
        remove: (...c) => {
          const s = new Set(el._cls.split(/\s+/).filter(Boolean));
          c.forEach((x) => s.delete(x));
          el._cls = [...s].join(" ");
        },
        toggle: (c, f) => {
          const has = el.classList.contains(c);
          const next = f === undefined ? !has : Boolean(f);
          if (next) el.classList.add(c);
          else el.classList.remove(c);
          return next;
        },
        contains: (c) => el._cls.split(/\s+/).includes(c)
      },
      setAttribute: (k, v) => {
        if (k === "id") el.id = String(v);
        if (k === "class") el.className = String(v);
        if (k === "hidden") el.hidden = true;
        attrs[k] = String(v);
      },
      getAttribute: (k) => (k === "type" ? el.type : (attrs[k] ?? null)),
      hasAttribute: (k) =>
        k === "hidden" ? el.hidden : Object.prototype.hasOwnProperty.call(attrs, k),
      removeAttribute: (k) => {
        if (k === "hidden") el.hidden = false;
        delete attrs[k];
      },
      appendChild: (c) => {
        if (c?._isFrag) c.children.forEach((x) => el.appendChild(x));
        else if (c) {
          c.parentElement = el;
          el.children.push(c);
        }
        return c;
      },
      append: (...nodes) => nodes.forEach((n) => el.appendChild(n)),
      insertBefore: (n, ref) => {
        const idx = el.children.indexOf(ref);
        n.parentElement = el;
        if (idx >= 0) el.children.splice(idx, 0, n);
        else el.children.push(n);
        return n;
      },
      replaceChildren: (...nodes) => {
        el.children = [];
        el.append(...nodes);
      },
      addEventListener: (ev, fn) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      removeEventListener: vi.fn(),
      dispatchEvent: (ev) => {
        const evt = Object.assign(
          { target: el, preventDefault: vi.fn(), stopPropagation: vi.fn() },
          ev
        );
        (listeners[ev.type] || []).forEach((fn) => fn(evt));
        return true;
      },
      click: () => el.dispatchEvent({ type: "click" }),
      focus: vi.fn(),
      getContext: () => null,
      querySelector: (sel) => queryAll(el, sel.split(" ").pop() || sel)[0] ?? null,
      querySelectorAll: (sel) => queryAll(el, sel),
      get innerHTML() {
        /** @param {any} n @returns {string} */
        const ser = (n) =>
          `${JSON.stringify(n.attrs || {})}${n._text || ""}${(n.children || []).map(ser).join("")}`;
        return ser(el);
      }
    };
    return el;
  };

  const store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  });
  vi.stubGlobal("document", {
    createElement: makeEl,
    createElementNS: (_ns, t) => makeEl(t),
    createDocumentFragment: () => {
      const frag = {
        _isFrag: true,
        children: /** @type {any[]} */ ([]),
        appendChild: (c) => {
          frag.children.push(c);
          return c;
        }
      };
      return frag;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  });
  vi.stubGlobal("window", {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (cb) => {
      cb(0);
      return 1;
    }
  });
  vi.stubGlobal(
    "Event",
    class MockEvent {
      constructor(type) {
        this.type = type;
      }
    }
  );
  vi.stubGlobal(
    "File",
    class MockFile {
      constructor(_p, name, opts = {}) {
        this.name = name;
        this.type = opts.type || "";
      }
    }
  );
  vi.stubGlobal("requestAnimationFrame", (cb) => {
    cb(0);
    return 1;
  });
}
