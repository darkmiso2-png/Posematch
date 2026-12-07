const SVG_NS = "http://www.w3.org/2000/svg";
const HEART_SPARK_PATH =
  "M 0 -5 C 0.35 -1.1 1.1 -0.35 5 0 C 1.1 0.35 0.35 1.1 0 5 C -0.35 1.1 -1.1 0.35 -5 0 C -1.1 -0.35 -0.35 -1.1 0 -5 Z";

/**
 * Безопасно удаляет DOM-узел (поддерживает minimal DOM mock без `.remove()`).
 * @param {Element | null | undefined} node
 */
export function removeDomNode(node) {
  if (!node) return;
  if (typeof node.remove === "function") {
    node.remove();
    return;
  }
  const parent = /** @type {{ children?: Element[] } | null} */ (node.parentElement);
  if (parent && Array.isArray(parent.children)) {
    const idx = parent.children.indexOf(node);
    if (idx >= 0) parent.children.splice(idx, 1);
    /** @type {any} */ (node).parentElement = null;
  }
}

/**
 * Создаёт слой опалового кольца и 3 лучистых искр для анимации лайка `♡`.
 * @returns {[HTMLSpanElement, HTMLSpanElement]}
 */
function buildHeartBurstNodes() {
  const ring = document.createElement("span");
  ring.className = "fav-ring";
  ring.setAttribute("aria-hidden", "true");

  const sparksLayer = document.createElement("span");
  sparksLayer.className = "fav-sparks-layer";
  sparksLayer.setAttribute("aria-hidden", "true");

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "fav-sparks");
  svg.setAttribute("viewBox", "-24 -24 48 48");
  svg.setAttribute("aria-hidden", "true");

  for (const idx of [1, 2, 3]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", HEART_SPARK_PATH);
    path.setAttribute("class", `fav-spark fav-spark--${idx}`);
    svg.appendChild(path);
  }
  sparksLayer.appendChild(svg);
  return [ring, sparksLayer];
}

/**
 * Сбрасывает активный burst-эффект на кнопке сердечка.
 * @param {HTMLElement} favBtn
 * @param {string} poseId
 * @param {Map<string, number>} [burstTimers]
 */
export function clearFavHeartBurst(favBtn, poseId, burstTimers) {
  const prevTimer = burstTimers?.get(poseId);
  if (prevTimer !== undefined) {
    clearTimeout(prevTimer);
    burstTimers?.delete(poseId);
  }
  favBtn.classList.remove("is-bursting");
  removeDomNode(favBtn.querySelector(".fav-ring"));
  removeDomNode(favBtn.querySelector(".fav-sparks-layer"));
}

/**
 * Запускает эталонную spring-анимацию сердечка, опаловое кольцо и искры.
 * @param {HTMLElement} favBtn
 * @param {string} poseId
 * @param {Map<string, number>} [burstTimers]
 */
export function triggerFavHeartBurst(favBtn, poseId, burstTimers) {
  clearFavHeartBurst(favBtn, poseId, burstTimers);
  favBtn.classList.add("is-bursting");
  const [ring, sparksLayer] = buildHeartBurstNodes();
  favBtn.append(ring, sparksLayer);
  const timerId = setTimeout(() => {
    favBtn.classList.remove("is-bursting");
    removeDomNode(ring);
    removeDomNode(sparksLayer);
    burstTimers?.delete(poseId);
  }, 360);
  burstTimers?.set(poseId, /** @type {number} */ (/** @type {unknown} */ (timerId)));
}

/**
 * Снимает активный rim-sweep блик с карточки позы.
 * @param {HTMLElement} card
 * @param {string} poseId
 * @param {Map<string, number>} [sweepTimers]
 */
function clearCardRimSweep(card, poseId, sweepTimers) {
  const prevTimer = sweepTimers?.get(poseId);
  if (prevTimer !== undefined) {
    clearTimeout(prevTimer);
    sweepTimers?.delete(poseId);
  }
  removeDomNode(card.querySelector(".card-rim-sweep"));
}

/**
 * Запускает 1px опаловый rim-sweep блик по внешнему контуру карточки на 380мс.
 * @param {HTMLElement} card
 * @param {string} poseId
 * @param {Map<string, number>} [sweepTimers]
 */
export function triggerCardRimSweep(card, poseId, sweepTimers) {
  clearCardRimSweep(card, poseId, sweepTimers);
  const sweep = document.createElement("span");
  sweep.className = "card-rim-sweep";
  sweep.setAttribute("aria-hidden", "true");
  card.insertBefore(sweep, card.firstChild ?? card.children?.[0] ?? null);
  const timerId = setTimeout(() => {
    removeDomNode(sweep);
    sweepTimers?.delete(poseId);
  }, 380);
  sweepTimers?.set(poseId, /** @type {number} */ (/** @type {unknown} */ (timerId)));
}

/**
 * Проверяет, является ли `nextIds` подпоследовательностью `prevIds` в том же порядке.
 * @param {readonly string[]} nextIds
 * @param {readonly string[]} prevIds
 * @returns {boolean}
 */
function isSameOrSubsetOrder(nextIds, prevIds) {
  let i = 0;
  for (const id of prevIds) {
    if (i < nextIds.length && nextIds[i] === id) i += 1;
  }
  return i === nextIds.length;
}

/**
 * Точечно синхронизирует DOM-сетку карточек поз без полной пересборки при лайке/выборе.
 * @param {{
 *   contentHost: HTMLElement,
 *   list: readonly import("../../core/types.js").PoseReference[],
 *   cardMap: Map<string, HTMLElement>,
 *   burstTimers: Map<string, number>,
 *   currentGrid: HTMLElement | null,
 *   renderedIds: string[],
 *   buildCard: (pose: import("../../core/types.js").PoseReference) => HTMLElement,
 *   updateCard: (card: HTMLElement, pose: import("../../core/types.js").PoseReference) => void
 * }} ctx
 * @returns {{ currentGrid: HTMLElement, renderedIds: string[] }}
 */
export function reconcilePoseGrid(ctx) {
  const { contentHost, list, cardMap, currentGrid, renderedIds, buildCard, updateCard } = ctx;
  const nextIds = list.map((p) => p.id);
  const gridMounted = Boolean(
    currentGrid && contentHost.children.length === 1 && contentHost.children[0] === currentGrid
  );
  const canPatchInPlace =
    gridMounted &&
    nextIds.every((id) => cardMap.has(id)) &&
    isSameOrSubsetOrder(nextIds, renderedIds);

  if (canPatchInPlace && currentGrid) {
    const nextSet = new Set(nextIds);
    for (const id of renderedIds) {
      if (!nextSet.has(id)) {
        removeDomNode(cardMap.get(id));
        cardMap.delete(id);
      }
    }
    for (const pose of list) {
      const card = cardMap.get(pose.id);
      if (card) updateCard(card, pose);
    }
    return { currentGrid, renderedIds: nextIds };
  }

  const grid = document.createElement("div");
  grid.className = "pose-grid";
  const frag = document.createDocumentFragment();
  const nextMap = new Map();
  for (const pose of list) {
    const existing = cardMap.get(pose.id);
    if (existing) {
      updateCard(existing, pose);
      nextMap.set(pose.id, existing);
      frag.appendChild(existing);
    } else {
      const built = buildCard(pose);
      nextMap.set(pose.id, built);
      frag.appendChild(built);
    }
  }
  cardMap.clear();
  for (const [id, el] of nextMap.entries()) cardMap.set(id, el);
  grid.appendChild(frag);
  contentHost.replaceChildren(grid);
  return { currentGrid: grid, renderedIds: nextIds };
}
