import { buildGalleryStripItems } from "../../core/galleryBurstLogic.js";
import { getShotImageSrc } from "../../core/galleryLogic.js";
import { resolveGalleryShotView } from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * @typedef {{
 *   shotId: string,
 *   btn: HTMLButtonElement,
 *   img: HTMLImageElement,
 *   src: string,
 *   bestEl: HTMLSpanElement | null,
 *   scoreEl: HTMLSpanElement | null,
 *   isSiblingSwitch: boolean
 * }} ThumbEntry
 *
 * @typedef {{
 *   structureKey: string,
 *   lastActiveId: string | null,
 *   entries: Map<string, ThumbEntry>,
 *   onSelect: (shotId: string, meta?: { isBurstSiblingSwitch: boolean }) => void
 * }} StripCache
 */

/** @type {WeakMap<HTMLElement, StripCache>} */
const stripCaches = new WeakMap();

/**
 * Безопасно удаляет дочерний узел (совместимо с real DOM и минимальным mock DOM).
 * @param {HTMLElement} parent
 * @param {HTMLElement | null} child
 */
function removeChildSafe(parent, child) {
  if (!child) return;
  if (typeof child.remove === "function") {
    child.remove();
    return;
  }
  if (typeof parent.removeChild === "function") {
    parent.removeChild(child);
    return;
  }
  const kids = /** @type {any} */ (parent).children;
  if (Array.isArray(kids)) {
    const idx = kids.indexOf(child);
    if (idx >= 0) kids.splice(idx, 1);
    /** @type {any} */ (child).parentElement = null;
  }
}

/**
 * Плавно прокручивает активную миниатюру в видимую зону плёнки через ручной `scrollTo`
 * по координатам `getBoundingClientRect()`.
 * @param {HTMLElement} stripEl
 * @param {HTMLElement | null} activeBtn
 */
function scrollActiveThumbIntoStrip(stripEl, activeBtn) {
  if (
    !activeBtn ||
    typeof stripEl.getBoundingClientRect !== "function" ||
    typeof activeBtn.getBoundingClientRect !== "function"
  ) {
    return;
  }
  const stripRect = stripEl.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  if (!Number.isFinite(stripRect.width) || stripRect.width <= 0) return;
  if (!Number.isFinite(btnRect.width) || btnRect.width <= 0) return;

  const margin = 8;
  if (btnRect.left >= stripRect.left + margin && btnRect.right <= stripRect.right - margin) {
    return;
  }

  const currentLeft = Number.isFinite(stripEl.scrollLeft) ? stripEl.scrollLeft : 0;
  const btnCenter = btnRect.left - stripRect.left + btnRect.width / 2;
  const rawTarget = currentLeft + btnCenter - stripRect.width / 2;
  const maxScroll =
    Number.isFinite(stripEl.scrollWidth) && Number.isFinite(stripEl.clientWidth)
      ? Math.max(0, stripEl.scrollWidth - stripEl.clientWidth)
      : Math.max(0, rawTarget);
  const targetLeft = Math.max(0, Math.min(maxScroll, Math.round(rawTarget)));
  if (Math.abs(targetLeft - currentLeft) < 1) return;

  const reduceMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof stripEl.scrollTo === "function") {
    try {
      stripEl.scrollTo({ left: targetLeft, behavior: reduceMotion ? "auto" : "smooth" });
      return;
    } catch {
      // fallback для движков без ScrollToOptions
    }
  }
  stripEl.scrollLeft = targetLeft;
}

/**
 * Создаёт кэшируемую запись миниатюры с динамическим чтением `entry.isSiblingSwitch` и `cache.onSelect`.
 * @param {string} shotId
 * @param {StripCache} cache
 * @returns {ThumbEntry}
 */
function createThumbEntry(shotId, cache) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "gal-thumb";
  btn.dataset.shotId = shotId;
  btn.setAttribute("role", "option");

  const img = document.createElement("img");
  img.loading = "lazy";
  btn.appendChild(img);

  /** @type {ThumbEntry} */
  const entry = {
    shotId,
    btn,
    img,
    src: "",
    bestEl: null,
    scoreEl: null,
    isSiblingSwitch: false
  };

  btn.addEventListener("click", () => {
    if (entry.isSiblingSwitch) {
      AudioFX.playTick(1.06);
      Haptics.tick();
    }
    cache.onSelect(entry.shotId, { isBurstSiblingSwitch: entry.isSiblingSwitch });
  });

  return entry;
}

/**
 * Рендерит и мемоизирует горизонтальную плёнку миниатюр (56×68px) с группировкой серий `.gal-burst-group`,
 * обновлением активного состояния и бейджей in-place и ручным автоскроллом `scrollTo`.
 * @param {HTMLElement} stripEl
 * @param {{
 *   shots: readonly import("../../core/types.js").CapturedShot[],
 *   activeId: string | null,
 *   presets: readonly import("../../core/types.js").PoseReference[],
 *   savedCalibrations: readonly import("../../core/types.js").PoseReference[],
 *   myPacks?: readonly import("../../core/ideasTypes.js").UserPack[],
 *   bestShotIds: ReadonlySet<string>,
 *   onSelect: (shotId: string, meta?: { isBurstSiblingSwitch: boolean }) => void
 * }} params
 */
export function renderGalleryFilmstrip(stripEl, params) {
  const {
    shots,
    activeId,
    presets,
    savedCalibrations,
    myPacks = [],
    bestShotIds,
    onSelect
  } = params;

  let cache = stripCaches.get(stripEl);
  if (!cache) {
    cache = { structureKey: "", lastActiveId: null, entries: new Map(), onSelect };
    stripCaches.set(stripEl, cache);
  }
  cache.onSelect = onSelect;

  const liveIds = new Set(shots.map((s) => s.id));
  for (const id of cache.entries.keys()) {
    if (!liveIds.has(id)) cache.entries.delete(id);
  }

  const activeShot = shots.find((s) => s.id === activeId) || null;
  const activeGroupId =
    typeof activeShot?.burstGroupId === "string" ? activeShot.burstGroupId.trim() : "";
  const items = buildGalleryStripItems(shots);
  const structureKey = items
    .map((item) =>
      item.kind === "burstGroup"
        ? `G:${item.groupId}[${item.shots.map((s) => s.id).join(",")}]`
        : `S:${item.shot.id}`
    )
    .join("|");
  const needsRebuild = structureKey !== cache.structureKey || stripEl.children.length === 0;

  let flatIdx = 0;
  /** @type {HTMLButtonElement | null} */
  let activeBtn = null;

  /**
   * @param {import("../../core/types.js").CapturedShot} shot
   * @param {boolean} inBurstGroup
   */
  const syncThumb = (shot, inBurstGroup) => {
    flatIdx += 1;
    let entry = cache.entries.get(shot.id);
    if (!entry) {
      entry = createThumbEntry(shot.id, cache);
      cache.entries.set(shot.id, entry);
    }

    const view = resolveGalleryShotView(shot, presets, savedCalibrations, myPacks);
    const isActive = activeId === shot.id;
    const isBest = bestShotIds.has(shot.id);
    const showThumbScore = Boolean(shot.referenceId && view.score > 0);
    const shotGroupId = typeof shot.burstGroupId === "string" ? shot.burstGroupId.trim() : "";

    entry.isSiblingSwitch = Boolean(
      inBurstGroup && !isActive && activeGroupId && activeGroupId === shotGroupId
    );
    entry.btn.classList.toggle("is-active", isActive);
    entry.btn.setAttribute("aria-selected", String(isActive));
    entry.btn.setAttribute(
      "aria-label",
      `${view.title}${showThumbScore ? `, точность ${view.score}%` : ""}${isBest ? ", лучший кадр" : ""}, кадр ${flatIdx} из ${shots.length}`
    );

    const nextSrc = getShotImageSrc(shot);
    if (entry.src !== nextSrc) {
      entry.src = nextSrc;
      entry.img.src = nextSrc;
    }
    if (entry.img.alt !== view.title) entry.img.alt = view.title;

    if (isBest) {
      if (!entry.bestEl) {
        const bestEl = document.createElement("span");
        bestEl.className = "gal-thumb-best";
        bestEl.setAttribute("aria-hidden", "true");
        bestEl.appendChild(createUiIcon("star", 9, 2, "currentColor"));
        entry.btn.appendChild(bestEl);
        entry.bestEl = bestEl;
      }
      entry.bestEl.title = inBurstGroup ? "Лучший кадр серии" : "Лучший дубль";
    } else if (entry.bestEl) {
      removeChildSafe(entry.btn, entry.bestEl);
      entry.bestEl = null;
    }

    if (showThumbScore) {
      if (!entry.scoreEl) {
        const scoreEl = document.createElement("span");
        scoreEl.className = "gal-thumb-score tabnum";
        entry.btn.appendChild(scoreEl);
        entry.scoreEl = scoreEl;
      }
      entry.scoreEl.dataset.tier = view.tier;
      entry.scoreEl.textContent = `${view.score}%`;
    } else if (entry.scoreEl) {
      removeChildSafe(entry.btn, entry.scoreEl);
      entry.scoreEl = null;
    }

    if (isActive) activeBtn = entry.btn;
    return entry.btn;
  };

  if (needsRebuild) {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
      if (item.kind === "burstGroup") {
        const groupEl = document.createElement("div");
        groupEl.className = "gal-burst-group";
        groupEl.dataset.burstGroupId = item.groupId;
        groupEl.setAttribute("role", "group");
        groupEl.setAttribute("aria-label", `Серия из ${item.shots.length} кадров`);
        for (const sibling of item.shots) {
          groupEl.appendChild(syncThumb(sibling, true));
        }
        fragment.appendChild(groupEl);
      } else {
        fragment.appendChild(syncThumb(item.shot, false));
      }
    }
    stripEl.replaceChildren(fragment);
    cache.structureKey = structureKey;
  } else {
    for (const item of items) {
      if (item.kind === "burstGroup") {
        for (const sibling of item.shots) syncThumb(sibling, true);
      } else {
        syncThumb(item.shot, false);
      }
    }
  }

  if (activeBtn && (activeId !== cache.lastActiveId || needsRebuild)) {
    scrollActiveThumbIntoStrip(stripEl, activeBtn);
  }
  cache.lastActiveId = activeId;
}
