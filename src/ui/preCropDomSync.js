/**
 * Синхронизаторы DOM и захват pointer для darkroom-этапа Pre-Crop одной позы.
 */
import { t } from "../core/i18n.js";
import {
  computeContainedFrameSize,
  formatPreCropCtaText,
  getPreCropMentorTip
} from "../core/preCropLogic.js";
import { applyI18nTree } from "./i18nDom.js";

/** @param {import("./preCropDomBuilder.js").PreCropDom} dom @param {number} aspect */
export function syncPreCropFrames(dom, aspect) {
  const sz = computeContainedFrameSize(
    (dom.cropView.clientWidth || 360) - 24,
    (dom.cropView.clientHeight || 520) - 24,
    aspect
  );
  dom.photoFrame.style.width = `${sz.width}px`;
  dom.photoFrame.style.height = `${sz.height}px`;
}

/**
 * @param {import("./preCropDomBuilder.js").PreCropDom} dom
 * @param {{
 *   rect: import("../core/preCropLogic.js").NormCropRect,
 *   ratioId: import("../core/preCropLogic.js").PreCropRatioId,
 *   dragging: boolean,
 *   panning: boolean,
 *   tooSmall: boolean,
 *   resetDisabled: boolean,
 *   busy: boolean,
 *   errMsg: string,
 *   whisperExpanded: boolean,
 *   lang?: unknown
 * }} v
 */
export function syncPreCropCropDom(dom, v) {
  const lang = v.lang ?? "RU";
  applyI18nTree(dom.screen, lang);
  dom.photoImg.alt = t("crop.photoAlt", lang);
  dom.titleEl.textContent = t("crop.title", lang);
  dom.resetLabelEl.textContent = t("common.reset", lang);
  dom.resetBtn.disabled = v.resetDisabled;
  for (const el of [dom.rectEl, dom.handlesWrap]) {
    el.style.left = `${(v.rect.x * 100).toFixed(2)}%`;
    el.style.top = `${(v.rect.y * 100).toFixed(2)}%`;
    el.style.width = `${(v.rect.w * 100).toFixed(2)}%`;
    el.style.height = `${(v.rect.h * 100).toFixed(2)}%`;
  }
  dom.handlesWrap.classList.toggle("is-panning", v.panning);
  dom.sizePill.hidden = !v.dragging;
  if (v.dragging) {
    const ratioLbl = v.ratioId === "free" ? t("crop.free", lang) : v.ratioId;
    dom.sizePill.textContent = `${ratioLbl} (${Math.round(v.rect.w * 100)}%)`;
  }
  dom.ratioButtons.forEach((b) => {
    const active = b.dataset.ratio === v.ratioId;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-pressed", String(active));
  });
  const err = v.tooSmall ? t("crop.tooSmall", lang) : v.errMsg;
  dom.inlineErr.hidden = !err;
  if (err) dom.inlineErr.textContent = err;

  dom.pozyTextEl.textContent = getPreCropMentorTip(v.ratioId, v.tooSmall, v.whisperExpanded, lang);
  dom.pozyWhisperBtn.classList.toggle("is-explaining", v.whisperExpanded && !v.tooSmall);
  dom.pozyWhisperBtn.setAttribute("aria-pressed", String(v.whisperExpanded && !v.tooSmall));
  dom.mascot.update({
    fixedExpression: v.tooSmall ? "puzzled" : v.whisperExpanded ? "wink" : "happy"
  });

  dom.ctaBtn.disabled = v.busy || v.tooSmall;
  dom.ctaBtn.textContent = formatPreCropCtaText(v.tooSmall, lang);
}

/** @param {HTMLElement | null} el @param {number | null} pointerId @param {boolean} acquire */
export function togglePreCropPointerCapture(el, pointerId, acquire) {
  if (!el || pointerId === null) return;
  try {
    if (acquire) {
      if (typeof el.setPointerCapture === "function") el.setPointerCapture(pointerId);
    } else if (
      typeof el.releasePointerCapture === "function" &&
      (typeof el.hasPointerCapture !== "function" || el.hasPointerCapture(pointerId))
    ) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // mock fallback
  }
}
