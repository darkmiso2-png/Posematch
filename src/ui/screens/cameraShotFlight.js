/** Анимация полёта снимка в миниатюру Галереи, прыжок миниатюры и бейдж серии (`> 1`). */
import { getShotImageSrc } from "../../core/galleryLogic.js";
import { t } from "../../core/i18n.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { createUiIcon } from "../uiIcons.js";

const MAX_ACTIVE_FLIGHTS = 3;
const FLY_DURATION_MS = 430;
const FLY_IMAGE_READY_TIMEOUT_MS = 220;
const LANDING_MS = 335;
const POP_DURATION_MS = 440;

/** @param {any} node */
function removeDomNode(node) {
  if (!node) return;
  if (typeof node.remove === "function") node.remove();
  else if (node.parentElement && Array.isArray(node.parentElement.children)) {
    node.parentElement.children = node.parentElement.children.filter((c) => c !== node);
    node.parentElement = null;
  }
}

/** @param {HTMLElement} el */
function safeRect(el) {
  if (typeof el.getBoundingClientRect !== "function") return null;
  const r = el.getBoundingClientRect();
  return r && Number.isFinite(r.width) && Number.isFinite(r.height) ? r : null;
}

/**
 * Контроллер миниатюры Галереи (`.thumb-count-badge` только при `burstBadgeCount > 1`)
 * и анимации полёта кадра в миниатюру (с ожиданием decode/load и timeout fallback).
 * @param {{ viewportBox: HTMLElement, btnGallery: HTMLButtonElement }} options
 */
export function createCameraShotFlight(options) {
  const { viewportBox, btnGallery } = options;

  let [flightSeq, flyGen, burstBadgeCount] = [0, 0, 0];
  let renderedThumbKey = "";
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const flyTimers = new Set();
  /** @type {HTMLElement[]} */
  const activeFlyNodes = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let catchTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let popClearTimer = null;

  /** @param {import("../../core/types.js").CapturedShot[]} shots @param {unknown} [lang] */
  function syncGalleryThumb(shots, lang = getState().settings.lang) {
    const count = Array.isArray(shots) ? shots.length : 0;
    const latest = count > 0 ? shots[0] : null;
    const src = latest ? getShotImageSrc(latest) : "";
    const badgeNum = latest && src && burstBadgeCount > 1 ? burstBadgeCount : 0;
    const key = `${lang}:${count}:${latest?.id || ""}:${src}:${badgeNum}`;
    if (key === renderedThumbKey) return;
    renderedThumbKey = key;

    if (!latest || !src) {
      btnGallery.replaceChildren(createUiIcon("gallery", 18, 1.9));
      btnGallery.setAttribute("aria-label", t("cam.openGallery", lang));
      return;
    }

    const existingImg =
      typeof btnGallery.querySelector === "function"
        ? /** @type {HTMLImageElement | null} */ (btnGallery.querySelector(".thumb-preview-img"))
        : null;
    const reuseImg = Boolean(existingImg && existingImg.dataset?.shotSrc === src);
    const img = reuseImg ? existingImg : document.createElement("img");
    if (!reuseImg && img) {
      img.className = "thumb-preview-img";
      img.dataset.shotSrc = src;
      img.src = src;
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
    }

    if (reuseImg) {
      const existingBadge = btnGallery.querySelector?.("#cam-thumb-badge") || null;
      if (badgeNum > 1) {
        if (existingBadge) existingBadge.textContent = String(badgeNum);
        else {
          const badge = document.createElement("span");
          badge.id = "cam-thumb-badge";
          badge.className = "thumb-count-badge tabnum";
          badge.textContent = String(badgeNum);
          badge.setAttribute("aria-hidden", "true");
          btnGallery.appendChild(badge);
        }
      } else if (existingBadge) {
        removeDomNode(existingBadge);
      }
    } else if (badgeNum > 1 && img) {
      const badge = document.createElement("span");
      badge.id = "cam-thumb-badge";
      badge.className = "thumb-count-badge tabnum";
      badge.textContent = String(badgeNum);
      badge.setAttribute("aria-hidden", "true");
      btnGallery.replaceChildren(img, badge);
    } else if (img) {
      btnGallery.replaceChildren(img);
    }
    btnGallery.setAttribute("aria-label", t("cam.openGalleryN", lang, { n: count }));
  }

  /** @param {number} count @param {import("../../core/types.js").CapturedShot[]} [shots] */
  function setBurstThumbCount(count, shots = getState().shots) {
    burstBadgeCount = Number.isFinite(count) && count > 1 ? Math.trunc(count) : 0;
    syncGalleryThumb(shots);
  }

  function clearActiveFlights() {
    flyGen += 1;
    for (const id of flyTimers) clearTimeout(id);
    flyTimers.clear();
    while (activeFlyNodes.length > 0) removeDomNode(activeFlyNodes.pop());
    if (catchTimer !== null) clearTimeout(catchTimer);
    if (popClearTimer !== null) clearTimeout(popClearTimer);
    catchTimer = null;
    popClearTimer = null;
    btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
  }

  /** @param {HTMLImageElement} img @param {string} src @param {number} gen @param {() => void} onReady */
  function whenFlyImageReady(img, src, gen, onReady) {
    const hasDecode = typeof img.decode === "function";
    const hasComplete = typeof img.complete === "boolean";
    if (!hasDecode && !hasComplete) {
      img.src = src;
      return void onReady();
    }
    let settled = false;
    const done = () => {
      if (settled || gen !== flyGen) return;
      settled = true;
      clearTimeout(fallbackId);
      flyTimers.delete(fallbackId);
      onReady();
    };
    const fallbackId = setTimeout(done, FLY_IMAGE_READY_TIMEOUT_MS);
    flyTimers.add(fallbackId);
    img.addEventListener?.("error", done, { once: true });
    if (!hasDecode) img.addEventListener?.("load", done, { once: true });
    img.src = src;
    if (hasDecode) {
      try {
        Promise.resolve(img.decode()).then(done, done);
      } catch {
        done();
      }
    } else if (img.complete && img.naturalWidth > 0) {
      done();
    }
  }

  /** @param {import("../../core/types.js").CapturedShot | null} [shot] @param {import("../../core/types.js").CapturedShot[]} [shots] */
  function triggerShotFlight(shot = null, shots = getState().shots) {
    syncGalleryThumb(shots);
    const gen = flyGen;
    const [sRect, tRect] = [safeRect(viewportBox), safeRect(btnGallery)];
    const stageW = sRect && sRect.width > 0 ? sRect.width : 390;
    const stageH = sRect && sRect.height > 0 ? sRect.height : 844;
    const hasBoth = Boolean(sRect && tRect && sRect.width > 0 && tRect.width > 0);
    const endX =
      hasBoth && sRect && tRect ? tRect.left - sRect.left + tRect.width * 0.5 : stageW - 55;
    const endY =
      hasBoth && sRect && tRect ? tRect.top - sRect.top + tRect.height * 0.5 : stageH - 68;
    const flyEl = document.createElement("div");
    flyEl.className = "cam-fly-shot";
    flyEl.setAttribute("aria-hidden", "true");
    flyEl.style.left = `${endX.toFixed(1)}px`;
    flyEl.style.top = `${endY.toFixed(1)}px`;
    flyEl.style.setProperty("--fly-dx", `${(stageW * 0.5 - endX).toFixed(1)}px`);
    flyEl.style.setProperty("--fly-dy", `${(stageH * 0.43 - endY).toFixed(1)}px`);

    const launchFly = () => {
      if (gen !== flyGen) return;
      const parity = ++flightSeq % 2 === 1;
      while (activeFlyNodes.length >= MAX_ACTIVE_FLIGHTS) removeDomNode(activeFlyNodes.shift());
      viewportBox.appendChild(flyEl);
      activeFlyNodes.push(flyEl);

      const removeTimer = setTimeout(() => {
        flyTimers.delete(removeTimer);
        const idx = activeFlyNodes.indexOf(flyEl);
        if (idx >= 0) activeFlyNodes.splice(idx, 1);
        removeDomNode(flyEl);
      }, FLY_DURATION_MS);
      flyTimers.add(removeTimer);

      if (catchTimer !== null) clearTimeout(catchTimer);
      if (popClearTimer !== null) clearTimeout(popClearTimer);
      catchTimer = setTimeout(() => {
        catchTimer = null;
        if (!shot?.burstGroupId) AudioFX.photoLandDroplet(false);
        Haptics.tick();
        btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
        btnGallery.classList.add(parity ? "is-shot-pop-a" : "is-shot-pop-b");
        popClearTimer = setTimeout(() => {
          popClearTimer = null;
          btnGallery.classList.remove("is-shot-pop-a", "is-shot-pop-b");
        }, POP_DURATION_MS);
      }, LANDING_MS);
    };

    const previewSrc = shot ? getShotImageSrc(shot) : "";
    if (!previewSrc) return void launchFly();
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    flyEl.appendChild(img);
    whenFlyImageReady(img, previewSrc, gen, launchFly);
  }

  return {
    syncGalleryThumb,
    setBurstThumbCount,
    triggerShotFlight,
    clearActiveFlights,
    getActiveFlyCount: () => activeFlyNodes.length,
    getBurstBadgeCount: () => burstBadgeCount,
    cleanup() {
      burstBadgeCount = 0;
      clearActiveFlights();
    }
  };
}
