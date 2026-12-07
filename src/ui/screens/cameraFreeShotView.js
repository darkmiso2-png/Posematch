import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Компактная пилюля «+ Выбрать позу» над строкой затвора для свободной съёмки (FT-15).
 * @param {{
 *   bottomEl: HTMLElement,
 *   shutterRowEl: HTMLElement | null,
 *   onChoosePose: () => void
 * }} options
 */
export function mountCameraFreeShotView(options) {
  const wrap = document.createElement("div");
  wrap.id = "cam-freepose-wrap";
  wrap.className = "cam-freepose-wrap cam-dimmable";
  wrap.hidden = true;
  wrap.setAttribute("aria-hidden", "true");

  const btnChoose = document.createElement("button");
  btnChoose.type = "button";
  btnChoose.id = "btn-cam-freepose-choose";
  btnChoose.className = "cam-freepose-pill";
  const labelEl = document.createElement("span");
  labelEl.textContent = "Выбрать позу";
  btnChoose.append(createUiIcon("plus", 14, 2.2), labelEl);
  btnChoose.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    options.onChoosePose();
  });

  wrap.appendChild(btnChoose);
  if (options.shutterRowEl && options.shutterRowEl.parentElement === options.bottomEl) {
    options.bottomEl.insertBefore(wrap, options.shutterRowEl);
  } else {
    options.bottomEl.appendChild(wrap);
  }

  /** @param {boolean} show */
  function sync(show) {
    const visible = Boolean(show);
    wrap.hidden = !visible;
    wrap.classList.toggle("is-hidden", !visible);
    wrap.setAttribute("aria-hidden", String(!visible));
  }

  return { el: wrap, btnChoose, sync };
}
