import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, setCameraFaceGuideStyle, updateSettings } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import {
  FACE_STYLE_OPTIONS,
  SILHOUETTE_STYLE_OPTIONS,
  SKELETON_STYLE_OPTIONS
} from "./cameraDockHelpers.js";

/**
 * Создаёт сегментированный переключатель стиля контура в доке Камеры «Вид».
 * @param {{
 *   getLastNonZeroOpacity: () => number,
 *   setLastNonZeroOpacity: (val: number) => void
 * }} opts
 */
export function createCameraStyleTrack(opts) {
  /** @type {"" | "skeleton" | "face" | "silhouette"} */
  let renderedStyleMode = "";
  let activeStyleKey = "skeleton";

  const segTrack = document.createElement("div");
  segTrack.className = "seg-track seg-track--4 ov-style-track";
  segTrack.setAttribute("role", "radiogroup");
  markI18n(segTrack, "cam.dock.styleAria", "aria");

  const segThumb = document.createElement("span");
  segThumb.className = "seg-sliding-thumb";
  segThumb.setAttribute("aria-hidden", "true");

  /** @type {Map<string, HTMLButtonElement>} */
  const styleButtons = new Map();

  /** @param {"skeleton" | "face" | "silhouette"} mode @param {unknown} [lang] */
  function rebuild(mode, lang = "RU") {
    if (renderedStyleMode === mode) return;
    renderedStyleMode = mode;
    styleButtons.clear();
    const list =
      mode === "face"
        ? FACE_STYLE_OPTIONS
        : mode === "silhouette"
          ? SILHOUETTE_STYLE_OPTIONS
          : SKELETON_STYLE_OPTIONS;
    segTrack.className = `seg-track seg-track--${list.length} ov-style-track`;
    segTrack.style.setProperty("--seg-count", String(list.length));
    segTrack.replaceChildren(segThumb);

    for (const opt of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-item";
      if (mode === "face" && opt.key !== "photo") {
        btn.setAttribute("data-face-guide-style", opt.key);
      } else {
        btn.setAttribute("data-overlay-style", opt.key);
      }
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      markI18n(btn, opt.i18nKey, "text", lang);
      btn.addEventListener("click", () => {
        AudioFX.tabClick();
        Haptics.tick();
        const curOpacity = getState().settings.overlayOpacity;
        if (opt.key === activeStyleKey) {
          if (curOpacity > 0) {
            opts.setLastNonZeroOpacity(curOpacity);
            updateSettings({ overlayOpacity: 0 });
          } else {
            updateSettings({ overlayOpacity: opts.getLastNonZeroOpacity() });
          }
          return;
        }
        const restorePatch =
          curOpacity <= 0 ? { overlayOpacity: opts.getLastNonZeroOpacity() } : {};
        if (mode === "face") {
          if (opt.key === "oval" || opt.key === "axes") {
            setCameraFaceGuideStyle(opt.key);
            updateSettings({ overlayStyle: "skeleton", ...restorePatch });
          } else {
            updateSettings({ overlayStyle: "photo", ...restorePatch });
          }
          return;
        }
        updateSettings({
          overlayStyle: /** @type {import("../../core/types.js").OverlayStyle} */ (opt.key),
          ...restorePatch
        });
      });
      styleButtons.set(opt.key, btn);
      segTrack.appendChild(btn);
    }
  }

  /** @param {string} activeKey @param {boolean} isVisible */
  function syncActive(activeKey, isVisible) {
    activeStyleKey = activeKey;
    const keys = Array.from(styleButtons.keys());
    const styleIdx = Math.max(0, keys.indexOf(activeKey));
    segTrack.classList.toggle("is-overlay-hidden", !isVisible);
    segTrack.style.setProperty("--seg-index", String(styleIdx));
    for (const [key, btn] of styleButtons) {
      const active = key === activeKey && isVisible;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    }
  }

  rebuild("skeleton");

  return {
    el: segTrack,
    rebuild,
    syncActive
  };
}
