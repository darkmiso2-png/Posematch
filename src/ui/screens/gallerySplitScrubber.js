/**
 * Вынесенный под сцену скраббер сравнения `50/50` («Эталон ↔ Твой кадр»)
 * с pointer-драгом, стрелками клавиатуры и сбросом в центр (50%).
 */
import { clamp } from "../../core/poseMath.js";
import { markI18n } from "../i18nDom.js";

/**
 * @param {(ratio: number) => void} onChange
 * @param {import("../../core/types.js").UiLang} [lang]
 */
export function createGallerySplitScrubber(onChange, lang = "RU") {
  let ratio = 0.5;
  let dragging = false;
  let pointerId = -1;

  const wrap = document.createElement("div");
  wrap.className = "gal-split-scrubber";
  wrap.hidden = true;

  const lblRef = document.createElement("span");
  lblRef.className = "gal-scrubber-lbl";
  markI18n(lblRef, "gal.refFallback", "text", lang);

  const track = document.createElement("div");
  track.className = "gal-split-track";

  const fill = document.createElement("div");
  fill.className = "gal-split-fill";

  const thumb = document.createElement("button");
  thumb.type = "button";
  thumb.className = "gal-split-thumb";
  thumb.setAttribute("role", "slider");
  markI18n(thumb, "gal.scrubberAria", "aria", lang);
  thumb.setAttribute("aria-valuemin", "5");
  thumb.setAttribute("aria-valuemax", "95");
  thumb.setAttribute("aria-valuenow", "50");

  track.append(fill, thumb);

  const lblShot = document.createElement("span");
  lblShot.className = "gal-scrubber-lbl";
  markI18n(lblShot, "gal.yourShot", "text", lang);

  wrap.append(lblRef, track, lblShot);

  /** @param {number} next @param {boolean} [emit] */
  function setRatio(next, emit = false) {
    ratio = clamp(Number.isFinite(next) ? next : 0.5, 0.05, 0.95);
    const pct = Math.round(ratio * 100);
    wrap.style.setProperty("--split-pct", `${pct}%`);
    fill.style.width = `${pct}%`;
    thumb.style.left = `${pct}%`;
    thumb.setAttribute("aria-valuenow", String(pct));
    if (emit) onChange(ratio);
  }

  /** @param {number} clientX */
  function updateFromClientX(clientX) {
    const rect = track.getBoundingClientRect?.();
    if (!rect || rect.width <= 0) return;
    setRatio((clientX - rect.left) / rect.width, true);
  }

  /** @param {number} pid */
  function releaseSafe(pid) {
    if (pid < 0) return;
    try {
      if (track.hasPointerCapture?.(pid)) track.releasePointerCapture(pid);
    } catch {
      // ignore synthetic mock pointer capture
    }
  }

  /** @param {PointerEvent} e */
  function onPointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragging = true;
    pointerId = e.pointerId;
    try {
      track.setPointerCapture?.(pointerId);
    } catch {
      // ignore synthetic mock pointer capture
    }
    updateFromClientX(e.clientX);
  }

  /** @param {PointerEvent} e */
  function onPointerMove(e) {
    if (!dragging || (pointerId >= 0 && e.pointerId !== pointerId)) return;
    e.preventDefault?.();
    updateFromClientX(e.clientX);
  }

  /** @param {PointerEvent} e */
  function onPointerEnd(e) {
    if (!dragging || (pointerId >= 0 && e.pointerId !== undefined && e.pointerId !== pointerId)) {
      return;
    }
    const pid = pointerId;
    dragging = false;
    pointerId = -1;
    releaseSafe(pid);
  }

  /** @param {KeyboardEvent} e */
  function onKeyDown(e) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setRatio(ratio - 0.05, true);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setRatio(ratio + 0.05, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      setRatio(0.05, true);
    } else if (e.key === "End") {
      e.preventDefault();
      setRatio(0.95, true);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setRatio(0.5, true);
    }
  }

  const onDblClick = () => setRatio(0.5, true);

  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("pointermove", onPointerMove);
  track.addEventListener("pointerup", onPointerEnd);
  track.addEventListener("pointercancel", onPointerEnd);
  track.addEventListener("lostpointercapture", onPointerEnd);
  thumb.addEventListener("keydown", onKeyDown);
  track.addEventListener("dblclick", onDblClick);
  setRatio(0.5, false);

  return {
    el: wrap,
    getRatio: () => ratio,
    setRatio,
    reset: () => {
      releaseSafe(pointerId);
      dragging = false;
      pointerId = -1;
      setRatio(0.5, false);
    },
    destroy() {
      releaseSafe(pointerId);
      dragging = false;
      pointerId = -1;
      track.removeEventListener("pointerdown", onPointerDown);
      track.removeEventListener("pointermove", onPointerMove);
      track.removeEventListener("pointerup", onPointerEnd);
      track.removeEventListener("pointercancel", onPointerEnd);
      track.removeEventListener("lostpointercapture", onPointerEnd);
      thumb.removeEventListener("keydown", onKeyDown);
      track.removeEventListener("dblclick", onDblClick);
    }
  };
}
