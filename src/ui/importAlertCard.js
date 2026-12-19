/**
 * Единая карточка предупреждений и ошибок импорта (`.upload-alert-card--warn` / `--danger`).
 */
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * @param {number} size
 * @param {readonly { tag: string, attrs: Record<string, string> }[]} shapes
 * @returns {SVGSVGElement}
 */
function buildSvg(size, shapes) {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of [
    ["width", String(size)],
    ["height", String(size)],
    ["viewBox", "0 0 24 24"],
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
    ["aria-hidden", "true"]
  ]) {
    svg.setAttribute(k, v);
  }
  for (const s of shapes) {
    const node = document.createElementNS(SVG_NS, s.tag);
    for (const [k, v] of Object.entries(s.attrs)) node.setAttribute(k, v);
    svg.appendChild(node);
  }
  return svg;
}

/** @param {number} [size] @returns {SVGSVGElement} */
export function createShareNodesIcon(size = 13) {
  return buildSvg(size, [
    { tag: "circle", attrs: { cx: "18", cy: "5", r: "3" } },
    { tag: "circle", attrs: { cx: "6", cy: "12", r: "3" } },
    { tag: "circle", attrs: { cx: "18", cy: "19", r: "3" } },
    { tag: "path", attrs: { d: "M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" } }
  ]);
}

/**
 * @typedef {Object} ImportAlertCardOptions
 * @property {"warn" | "danger"} tone
 * @property {string} title
 * @property {string} desc
 * @property {string} [actionLabel]
 * @property {() => void} [onAction]
 */

/**
 * Создаёт единую карточку предупреждения/ошибки для шторок импорта и Pre-Crop.
 * @param {ImportAlertCardOptions} opts
 * @returns {HTMLDivElement}
 */
export function createImportAlertCard(opts) {
  const isDanger = opts.tone === "danger";
  const card = document.createElement("div");
  card.className = `upload-alert-card upload-alert-card--${isDanger ? "danger" : "warn"}`;
  card.setAttribute("role", isDanger ? "alert" : "status");

  const ic = Object.assign(document.createElement("span"), { className: "upload-alert-ic" });
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(
    buildSvg(
      15,
      isDanger
        ? [
            { tag: "path", attrs: { d: "M12 9v4M12 17h.01" } },
            {
              tag: "path",
              attrs: {
                d: "M10.3 3.9L1.8 18.2A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z"
              }
            }
          ]
        : [
            { tag: "circle", attrs: { cx: "12", cy: "12", r: "9" } },
            { tag: "path", attrs: { d: "M12 8v5M12 16.5h.01" } }
          ]
    )
  );

  const copy = Object.assign(document.createElement("div"), { className: "upload-alert-copy" });
  copy.append(
    Object.assign(document.createElement("b"), { textContent: opts.title }),
    Object.assign(document.createElement("span"), { textContent: opts.desc })
  );

  const top = Object.assign(document.createElement("div"), { className: "upload-alert-top" });
  top.append(ic, copy);
  card.appendChild(top);

  if (opts.actionLabel && typeof opts.onAction === "function") {
    const actions = Object.assign(document.createElement("div"), {
      className: "upload-alert-actions"
    });
    const btn = Object.assign(document.createElement("button"), {
      type: "button",
      className: "upload-alert-pill",
      textContent: opts.actionLabel
    });
    btn.addEventListener("click", () => opts.onAction?.());
    actions.appendChild(btn);
    card.appendChild(actions);
  }
  return card;
}

/**
 * Единая карточка нехватки памяти `localStorage` (`quotaExceeded`) с опциональной кнопкой «Открыть «Мои»».
 * @param {(() => void) | null | undefined} [onOpenMyPoses]
 * @returns {HTMLDivElement}
 */
export function createQuotaAlertCard(onOpenMyPoses) {
  return createImportAlertCard({
    tone: "danger",
    title: "Мало места для новых поз",
    desc: "Удали пару старых в «Моих», чтобы освободить место",
    ...(typeof onOpenMyPoses === "function"
      ? { actionLabel: "Открыть «Мои»", onAction: onOpenMyPoses }
      : {})
  });
}
