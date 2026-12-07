import { clampScalePct, isOverlayTransformModified } from "../../core/overlayTransformLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, resetOverlayTransform, setOverlayTransform } from "../../state/store.js";

/**
 * Подвкладка дока «Вид → Подгонка»: Масштаб (0.6×–1.5×), Отразить и Сброс (0 тостов).
 * @param {{
 *   onApplyScale?: (nextScale: number) => void,
 *   onResetTransform?: () => void
 * }} [callbacks]
 */
export function createCameraAdjustDock(callbacks = {}) {
  let lastScaleStep = Math.round((getState().overlayTransform?.scale ?? 1) * 10);

  const subpane = document.createElement("div");
  subpane.id = "ov-subpane-adjust";
  subpane.className = "ov-subpane";

  const ctlRow = document.createElement("div");
  ctlRow.className = "ctl-row";

  const head = document.createElement("div");
  head.className = "dock-slider-head";
  const label = document.createElement("span");
  label.className = "dock-slider-label";
  label.textContent = "Масштаб";
  const valEl = document.createElement("span");
  valEl.id = "dock-scale-value";
  valEl.className = "ctl-val tabnum";
  head.append(label, valEl);

  const trackRow = document.createElement("div");
  trackRow.className = "ctl-slider-track";

  const minusBtn = document.createElement("button");
  minusBtn.type = "button";
  minusBtn.id = "btn-scale-minus";
  minusBtn.className = "step-btn";
  minusBtn.setAttribute("aria-label", "Уменьшить масштаб");
  minusBtn.textContent = "−";

  const rangeWrap = document.createElement("div");
  rangeWrap.className = "set-range-wrap";
  const rangeTrack = document.createElement("div");
  rangeTrack.className = "set-range-track";
  const rangeFill = document.createElement("div");
  rangeFill.className = "set-range-fill";
  rangeTrack.appendChild(rangeFill);

  const slider = document.createElement("input");
  slider.id = "dock-scale-slider";
  slider.className = "set-range-input";
  slider.type = "range";
  slider.min = "60";
  slider.max = "150";
  slider.step = "1";
  slider.setAttribute("aria-label", "Масштаб силуэта");
  rangeWrap.append(rangeTrack, slider);

  const plusBtn = document.createElement("button");
  plusBtn.type = "button";
  plusBtn.id = "btn-scale-plus";
  plusBtn.className = "step-btn";
  plusBtn.setAttribute("aria-label", "Увеличить масштаб");
  plusBtn.textContent = "+";

  trackRow.append(minusBtn, rangeWrap, plusBtn);
  ctlRow.append(head, trackRow);

  const btnRow = document.createElement("div");
  btnRow.className = "adj-btn-row";

  const flipBtn = document.createElement("button");
  flipBtn.type = "button";
  flipBtn.id = "btn-adjust-flip";
  flipBtn.className = "adj-chip";
  flipBtn.setAttribute("aria-pressed", "false");
  flipBtn.textContent = "Отразить";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.id = "btn-adjust-reset";
  resetBtn.className = "adj-chip";
  resetBtn.disabled = true;
  resetBtn.textContent = "Сброс";

  btnRow.append(flipBtn, resetBtn);
  subpane.append(ctlRow, btnRow);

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

  minusBtn.addEventListener("click", () => {
    const cur = getState().overlayTransform?.scale ?? 1;
    const nextScale = clampScalePct(cur * 100 - 10);
    lastScaleStep = Math.round(nextScale * 10);
    AudioFX.playDetent((nextScale - 0.6) / 0.9, -1);
    Haptics.tick();
    commitScale(nextScale);
  });

  plusBtn.addEventListener("click", () => {
    const cur = getState().overlayTransform?.scale ?? 1;
    const nextScale = clampScalePct(cur * 100 + 10);
    lastScaleStep = Math.round(nextScale * 10);
    AudioFX.playDetent((nextScale - 0.6) / 0.9, 1);
    Haptics.tick();
    commitScale(nextScale);
  });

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

  resetBtn.addEventListener("click", () => {
    if (resetBtn.disabled) return;
    lastScaleStep = 10;
    AudioFX.toggleSwitch(false);
    Haptics.tick();
    resetOverlayTransform();
    callbacks.onResetTransform?.();
    syncFromState();
  });

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    const t = state.overlayTransform || { offsetX: 0, offsetY: 0, scale: 1, flipX: false };
    const pct = Math.round(t.scale * 100);
    slider.value = String(pct);
    valEl.textContent = `${t.scale.toFixed(1)}×`;
    rangeFill.style.width = `${Math.max(0, Math.min(100, ((pct - 60) / 90) * 100))}%`;
    lastScaleStep = Math.round(t.scale * 10);

    flipBtn.classList.toggle("is-active", Boolean(t.flipX));
    flipBtn.setAttribute("aria-pressed", String(Boolean(t.flipX)));
    resetBtn.disabled = !isOverlayTransformModified(t);
  }

  return { el: subpane, render };
}
