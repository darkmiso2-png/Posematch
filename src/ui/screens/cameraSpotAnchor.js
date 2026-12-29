/** Перетаскиваемая метка на полу «Стой здесь» (`[AI-24]` Spot Anchor, `z-index: 9`). */
import {
  DEFAULT_SPOT_ANCHOR_POS,
  clampSpotAnchorPos,
  computeAnkleMidpoint,
  createSpotAnchorDriftTracker,
  getSpotAnchorTagText,
  supportsSpotAnchor
} from "../../core/spotAnchorLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playAnchorPinTick } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createViewportPointerBinder } from "./cameraPointerBinder.js";

/**
 * Контроллер метки «Стой здесь» поверх видоискателя (`[AI-24]`).
 * Pointer-слушатели привязаны строго к `anchorEl` (0 дополнительных слушателей на `viewportBox`).
 * @param {{ viewportBox: HTMLElement, onActiveChange?: (active: boolean) => void, onInteraction?: () => void }} options
 */
export function createCameraSpotAnchor(options) {
  const { viewportBox, onActiveChange, onInteraction } = options;
  const driftTracker = createSpotAnchorDriftTracker();

  const anchorEl = document.createElement("div");
  anchorEl.id = "cam-spot-anchor";
  anchorEl.className = "cam-spot-anchor";
  anchorEl.setAttribute("role", "button");
  anchorEl.setAttribute("tabindex", "0");
  markI18n(anchorEl, "spot.aria", "aria");
  anchorEl.hidden = true;

  const ringEl = document.createElement("div");
  ringEl.className = "cam-spot-ring";
  ringEl.setAttribute("aria-hidden", "true");

  const tagEl = document.createElement("span");
  tagEl.id = "cam-spot-tag";
  tagEl.className = "cam-spot-tag clear-glass";
  tagEl.textContent = getSpotAnchorTagText("default", "RU");

  anchorEl.append(ringEl, tagEl);
  viewportBox.appendChild(anchorEl);

  const whisperEl = document.createElement("div");
  whisperEl.id = "cam-spot-whisper";
  whisperEl.className = "cam-spot-whisper glass opal";
  whisperEl.setAttribute("role", "status");
  whisperEl.setAttribute("aria-live", "polite");
  whisperEl.hidden = true;

  const whisperChip = document.createElement("span");
  whisperChip.className = "pozy-squircle--chip";
  whisperChip.setAttribute("aria-hidden", "true");
  const whisperMascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  whisperChip.appendChild(whisperMascot.el);

  const whisperText = markI18n(document.createElement("span"), "spot.pinned");
  whisperEl.append(whisperChip, whisperText);
  viewportBox.appendChild(whisperEl);

  let [active, supported, visible, drifted, hiddenByDock] = [false, false, false, false, false];
  /** @type {unknown} */
  let currentLang = "RU";
  let pos = { ...DEFAULT_SPOT_ANCHOR_POS };
  /** @type {{ pid: number | null, sx: number, sy: number, startX: number, startY: number, captured: boolean } | null} */
  let drag = null;

  /** @param {number | null} pid */
  function releaseCaptureSafe(pid) {
    if (pid === null || typeof anchorEl.releasePointerCapture !== "function") return;
    try {
      anchorEl.releasePointerCapture(pid);
    } catch {
      /* ignore inactive capture */
    }
  }
  const abortDrag = () => {
    if (!drag) return;
    if (drag.captured) releaseCaptureSafe(drag.pid);
    drag = null;
    anchorEl.classList.remove("is-dragging");
  };
  const applyDomPosition = () => {
    anchorEl.style.left = `${(pos.x * 100).toFixed(2)}%`;
    anchorEl.style.top = `min(${(pos.y * 100).toFixed(2)}%, calc(100% - 250px - var(--safe-bottom, 0px)))`;
  };
  /** @param {string} text @param {boolean} isWarn */
  const applyVisualState = (text, isWarn) => {
    drifted = isWarn;
    tagEl.textContent = text;
    anchorEl.classList.toggle("is-drifted", isWarn);
    anchorEl.classList.toggle("is-warn", isWarn);
  };
  const syncVisibility = () => {
    const nextVisible = active && supported && !hiddenByDock;
    if (!nextVisible && drag) abortDrag();
    visible = nextVisible;
    anchorEl.hidden = !visible;
    whisperEl.hidden = !visible;
    pointerBinder.setBound(visible);
    if (visible) return void applyDomPosition();
    driftTracker.reset();
    applyVisualState(getSpotAnchorTagText("default", currentLang), false);
  };

  /** @param {PointerEvent} e */
  function handlePointerDown(e) {
    if (!visible || (typeof e.button === "number" && e.button > 0)) return;
    e.stopPropagation?.();
    e.preventDefault?.();
    onInteraction?.();
    const pid = typeof e.pointerId === "number" ? e.pointerId : null;
    let captured = false;
    if (pid !== null && typeof anchorEl.setPointerCapture === "function") {
      try {
        anchorEl.setPointerCapture(pid);
        captured = true;
      } catch {
        /* ignore synthetic pointer events */
      }
    }
    drag = {
      pid,
      sx: Number(e.clientX || 0),
      sy: Number(e.clientY || 0),
      startX: pos.x,
      startY: pos.y,
      captured
    };
    driftTracker.reset();
    anchorEl.classList.add("is-dragging");
    applyVisualState(getSpotAnchorTagText("dragging", currentLang), false);
  }

  /** @param {PointerEvent} e */
  function handlePointerMove(e) {
    if (!drag) return;
    if (drag.pid !== null && typeof e.pointerId === "number" && e.pointerId !== drag.pid) return;
    e.stopPropagation?.();
    const r =
      typeof viewportBox.getBoundingClientRect === "function"
        ? viewportBox.getBoundingClientRect()
        : null;
    const w = r && r.width > 0 ? r.width : viewportBox.clientWidth || 390;
    const h = r && r.height > 0 ? r.height : viewportBox.clientHeight || 844;
    pos = clampSpotAnchorPos({
      x: drag.startX + (Number(e.clientX || 0) - drag.sx) / Math.max(1, w),
      y: drag.startY + (Number(e.clientY || 0) - drag.sy) / Math.max(1, h)
    });
    applyDomPosition();
  }

  /** @param {PointerEvent} e @param {boolean} withHaptic */
  function finishDrag(e, withHaptic) {
    if (!drag) return;
    if (drag.pid !== null && typeof e?.pointerId === "number" && e.pointerId !== drag.pid) return;
    e.stopPropagation?.();
    abortDrag();
    driftTracker.reset();
    applyVisualState(getSpotAnchorTagText("default", currentLang), false);
    if (withHaptic) Haptics.tick();
  }

  const pointerBinder = createViewportPointerBinder(anchorEl, [
    ["pointerdown", handlePointerDown],
    ["pointermove", handlePointerMove],
    ["pointerup", (e) => finishDrag(e, true)],
    ["pointercancel", (e) => finishDrag(e, false)]
  ]);

  /** @param {{ activePlaylist?: boolean, pose: Pick<import("../../core/types.js").PoseReference, "framing" | "category" | "trackingMode"> | null | undefined, completed?: boolean, hasCameraError?: boolean, hideWhenDockOpen?: boolean, lang?: unknown }} ctx */
  function syncContext(ctx) {
    if (ctx.lang !== undefined) {
      const prevLang = currentLang;
      currentLang = ctx.lang;
      if (prevLang !== currentLang && !drag) {
        tagEl.textContent = getSpotAnchorTagText(drifted ? "drifted" : "default", currentLang);
      }
    }
    const canKeep = Boolean(!ctx.completed && !ctx.hasCameraError && ctx.pose);
    if (!canKeep && active) {
      active = false;
      onActiveChange?.(false);
    }
    supported = Boolean(canKeep && supportsSpotAnchor(ctx.pose));
    hiddenByDock = Boolean(ctx.hideWhenDockOpen);
    syncVisibility();
  }

  /** @param {readonly import("../../core/types.js").JointPoint[] | null} [userLandmarks] @param {boolean} [mirrorCamera] */
  function toggle(userLandmarks = null, mirrorCamera = false) {
    if (!supported) return false;
    if (active) {
      active = false;
      syncVisibility();
      AudioFX.softDismiss();
      Haptics.tick();
      onActiveChange?.(false);
      return false;
    }
    pos = clampSpotAnchorPos(computeAnkleMidpoint(userLandmarks, mirrorCamera));
    active = true;
    driftTracker.reset();
    applyVisualState(getSpotAnchorTagText("default", currentLang), false);
    syncVisibility();
    playAnchorPinTick(true);
    Haptics.tick();
    onActiveChange?.(true);
    return true;
  }

  /** @param {{ userLandmarks: readonly import("../../core/types.js").JointPoint[] | null | undefined, mirrorCamera?: boolean }} frame */
  function evaluateFrame(frame) {
    const res = driftTracker.update({
      anchorPos: pos,
      userLandmarks: frame.userLandmarks,
      mirrorCamera: frame.mirrorCamera,
      active: visible,
      dragging: Boolean(drag),
      lang: currentLang
    });
    if (visible) applyVisualState(res.tagText, res.drifted);
    return res;
  }

  return {
    el: anchorEl,
    tagEl,
    syncContext,
    toggle,
    evaluateFrame,
    setPosition(nextPos) {
      pos = clampSpotAnchorPos(nextPos);
      if (visible) applyDomPosition();
    },
    isActive: () => active,
    isSupported: () => supported,
    isVisible: () => visible,
    getState: () => ({
      active,
      supported,
      visible,
      drifted,
      dragging: Boolean(drag),
      pos: { ...pos }
    }),
    cleanup() {
      abortDrag();
      [active, supported, visible, hiddenByDock] = [false, false, false, false];
      driftTracker.reset();
      applyVisualState(getSpotAnchorTagText("default", currentLang), false);
      anchorEl.hidden = true;
      whisperEl.hidden = true;
      whisperMascot.update({ active: false });
      pointerBinder.setBound(false);
    }
  };
}
