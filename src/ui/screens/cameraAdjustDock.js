import { clampScalePct, isOverlayTransformModified } from "../../core/overlayTransformLogic.js";
import { supportsSpotAnchor } from "../../core/spotAnchorLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, resetOverlayTransform, setOverlayTransform } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Подвкладка дока «Вид → Подгонка» (симметричная с «Стиль»):
 * Ряд 2 — `Отразить | Метка на полу | Сброс` (37px),
 * Ряд 3 — чистый ползунок `Масштаб` (28px, без `−/+`, лейбл `min-width: 64px`).
 * @param {{
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void,
 *   isSpotAnchorActive?: () => boolean,
 *   onToggleSpotAnchor?: () => boolean
 * }} [callbacks]
 */
export function createCameraAdjustDock(callbacks = {}) {
  let lastScaleStep = Math.round((getState().overlayTransform?.scale ?? 1) * 10);

  const subpane = document.createElement("div");
  subpane.id = "ov-subpane-adjust";
  subpane.className = "ov-subpane";

  const btnRow = document.createElement("div");
  btnRow.className = "adj-btn-row";

  const flipBtn = document.createElement("button");
  flipBtn.type = "button";
  flipBtn.id = "btn-adjust-flip";
  flipBtn.className = "adj-chip";
  flipBtn.setAttribute("aria-pressed", "false");
  const flipLbl = markI18n(document.createElement("span"), "cam.dock.flip");
  flipBtn.append(createUiIcon("flip", 13, 1.9), flipLbl);

  const anchorBtn = document.createElement("button");
  anchorBtn.type = "button";
  anchorBtn.id = "btn-adjust-anchor";
  anchorBtn.className = "adj-chip adj-chip--wide";
  anchorBtn.setAttribute("aria-pressed", "false");
  anchorBtn.hidden = true;
  const anchorLbl = markI18n(document.createElement("span"), "cam.dock.spotAnchor");
  anchorBtn.append(createUiIcon("mapPin", 13, 1.9), anchorLbl);

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.id = "btn-adjust-reset";
  resetBtn.className = "adj-chip";
  resetBtn.disabled = true;
  const resetLbl = markI18n(document.createElement("span"), "common.reset");
  resetBtn.append(createUiIcon("reset", 13, 1.9), resetLbl);

  btnRow.append(flipBtn, anchorBtn, resetBtn);

  const ctlRow = document.createElement("div");
  ctlRow.className = "dock-slider-inline";

  const label = document.createElement("span");
  label.className = "dock-slider-label";
  markI18n(label, "cam.dock.scale");

  const rangeWrap = document.createElement("div");
  rangeWrap.className = "set-range-wrap adj-scale-track-wrap";
  const rangeTrack = document.createElement("div");
  rangeTrack.className = "set-range-track";
  const rangeFill = document.createElement("div");
  rangeFill.className = "set-range-fill";
  rangeTrack.appendChild(rangeFill);

  const scaleTick = document.createElement("span");
  scaleTick.className = "adj-scale-tick";
  scaleTick.setAttribute("aria-hidden", "true");

  const slider = document.createElement("input");
  slider.id = "dock-scale-slider";
  slider.className = "set-range-input";
  slider.type = "range";
  slider.min = "60";
  slider.max = "150";
  slider.step = "1";
  markI18n(slider, "cam.dock.scaleAria", "aria");
  rangeWrap.append(rangeTrack, scaleTick, slider);

  const valEl = document.createElement("span");
  valEl.id = "dock-scale-value";
  valEl.className = "ctl-val tabnum";

  ctlRow.append(label, rangeWrap, valEl);
  subpane.append(btnRow, ctlRow);

  /** @param {number} nextScale */
  function commitScale(nextScale) {
    if (callbacks.onApplyScale) {
      callbacks.onApplyScale(nextScale);
    } else {
      setOverlayTransform({ scale: nextScale });
    }
    syncFromState();
  }

  function syncFromState() {
    render(getState());
  }

  function applySliderScale() {
    const nextScale = clampScalePct(Number(slider.value));
    const nextStep = Math.round(nextScale * 10);
    if (nextStep !== lastScaleStep) {
      const dir = nextStep > lastScaleStep ? 1 : -1;
      lastScaleStep = nextStep;
      AudioFX.playDetent((nextScale - 0.6) / 0.9, dir);
      Haptics.tick();
    }
    commitScale(nextScale);
  }

  slider.addEventListener("input", applySliderScale);
  slider.addEventListener("change", applySliderScale);

  flipBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    const cur = Boolean(getState().overlayTransform?.flipX);
    setOverlayTransform({ flipX: !cur });
    syncFromState();
  });

  anchorBtn.addEventListener("click", () => {
    if (anchorBtn.hidden) return;
    const next = Boolean(callbacks.onToggleSpotAnchor?.());
    syncSpotAnchor(next);
  });

  resetBtn.addEventListener("click", () => {
    if (resetBtn.disabled) return;
    lastScaleStep = 10;
    AudioFX.softDismiss();
    Haptics.tick();
    resetOverlayTransform();
    callbacks.onResetTransform?.();
    syncFromState();
  });

  /** @param {boolean} active */
  function syncSpotAnchor(active) {
    const on = Boolean(active);
    anchorBtn.classList.toggle("is-active", on);
    anchorBtn.setAttribute("aria-pressed", String(on));
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const t = state.overlayTransform || { offsetX: 0, offsetY: 0, scale: 1, flipX: false };
    const pct = Math.round(t.scale * 100);
    slider.value = String(pct);
    valEl.textContent = `${pct}%`;
    rangeFill.style.width = `${Math.max(0, Math.min(100, ((pct - 60) / 90) * 100))}%`;
    rangeWrap.classList.toggle("is-at-100", pct === 100);
    lastScaleStep = Math.round(t.scale * 10);

    const canAnchor = Boolean(
      state.activeReference &&
      !state.runtime.cameraError &&
      supportsSpotAnchor(state.activeReference)
    );
    anchorBtn.hidden = !canAnchor;
    btnRow.classList.toggle("has-anchor-chip", canAnchor);
    syncSpotAnchor(canAnchor && Boolean(callbacks.isSpotAnchorActive?.()));

    flipBtn.classList.toggle("is-active", Boolean(t.flipX));
    flipBtn.setAttribute("aria-pressed", String(Boolean(t.flipX)));
    resetBtn.disabled = !isOverlayTransformModified(t);
  }

  return { el: subpane, render, syncSpotAnchor };
}
