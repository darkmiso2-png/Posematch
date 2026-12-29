import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Компактная Clear Glass панель 3 действий над строкой затвора для открытого видоискателя (FT-15).
 * @param {{
 *   bottomEl?: HTMLElement,
 *   shutterRowEl?: HTMLElement | null,
 *   onOpenIdeas?: () => void,
 *   onChoosePose?: () => void,
 *   onUploadPhoto?: () => void
 * }} [options]
 */
export function mountCameraFreeShotView(options = {}) {
  const wrap = document.createElement("div");
  wrap.id = "cam-freepose-wrap";
  wrap.className = "cam-freepose-wrap cam-dimmable is-hidden";
  wrap.hidden = true;
  wrap.setAttribute("aria-hidden", "true");

  const bar = document.createElement("div");
  bar.className = "cam-freepose-bar";
  bar.setAttribute("role", "group");
  markI18n(bar, "cam.freeQuickAria", "aria");

  const btnIdeas = document.createElement("button");
  btnIdeas.type = "button";
  btnIdeas.id = "btn-cam-freepose-ideas";
  btnIdeas.className = "cam-freepose-btn cam-freepose-btn--ideas";
  const mascotSlot = document.createElement("span");
  mascotSlot.className = "cam-freepose-pozy";
  mascotSlot.setAttribute("aria-hidden", "true");
  const ideasLbl = document.createElement("span");
  markI18n(ideasLbl, "ideas.surprise");
  btnIdeas.append(mascotSlot, ideasLbl);
  btnIdeas.addEventListener("click", () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    options.onOpenIdeas?.();
  });

  const btnChoose = document.createElement("button");
  btnChoose.type = "button";
  btnChoose.id = "btn-cam-freepose-choose";
  btnChoose.className = "cam-freepose-btn";
  const chooseLbl = document.createElement("span");
  markI18n(chooseLbl, "tab.poses");
  btnChoose.append(createUiIcon("gridCatalog", 14, 2), chooseLbl);
  btnChoose.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    options.onChoosePose?.();
  });

  const btnUpload = document.createElement("button");
  btnUpload.type = "button";
  btnUpload.id = "btn-cam-freepose-upload";
  btnUpload.className = "cam-freepose-btn";
  const uploadLbl = document.createElement("span");
  markI18n(uploadLbl, "poses.fromPhoto");
  btnUpload.append(createUiIcon("upload", 14, 2), uploadLbl);
  btnUpload.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    options.onUploadPhoto?.();
  });

  bar.append(btnIdeas, btnChoose, btnUpload);
  wrap.appendChild(bar);
  if (options.bottomEl) {
    if (options.shutterRowEl && options.shutterRowEl.parentElement === options.bottomEl) {
      options.bottomEl.insertBefore(wrap, options.shutterRowEl);
    } else {
      options.bottomEl.appendChild(wrap);
    }
  }

  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let mascot = null;
  let isVisible = false;
  let isActive = true;

  function ensureMascot() {
    if (!mascot || !mascotSlot.querySelector(".pozy-squircle")) {
      mascot = createSquircleMascot({
        size: "chip",
        fixedExpression: "wink",
        interactive: false,
        active: true
      });
      mascotSlot.replaceChildren(mascot.el);
    }
    return mascot;
  }

  ensureMascot().update({ active: false });

  /** @param {boolean} show */
  function sync(show) {
    isVisible = Boolean(show);
    wrap.hidden = !isVisible;
    wrap.classList.toggle("is-hidden", !isVisible);
    wrap.setAttribute("aria-hidden", String(!isVisible));
    if (isVisible) {
      isActive = true;
      ensureMascot().update({ active: true });
    } else {
      mascot?.update({ active: false });
    }
  }

  /** @param {boolean} active */
  function setActive(active) {
    isActive = Boolean(active);
    if (isActive && isVisible) {
      ensureMascot().update({ active: true });
    } else {
      mascot?.update({ active: false });
    }
  }

  function cleanup() {
    isActive = false;
    if (mascot) {
      mascot.update({ active: false });
      mascot.destroy();
      mascot = null;
    }
    mascotSlot.replaceChildren();
  }

  return { el: wrap, btnIdeas, btnChoose, btnUpload, sync, setActive, cleanup };
}
