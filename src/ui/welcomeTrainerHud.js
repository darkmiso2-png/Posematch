/**
 * Хелперы синхронизации видоискателя, HUD и полосы ментора для Шага 2 онбординга (`v13-welcome-step2`).
 */
import { AUTO_SHUTTER_HOLD_MS } from "../core/constants.js";
import { t } from "../core/i18n.js";
import { getWelcomeStepCopy } from "../core/welcomeContentData.js";
import { computeWelcomeStep5FrameTransform } from "../core/welcomeLogic.js";
import { renderStep5TrainerSvg } from "./welcomeStageHelpers.js";

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Применяет трансформацию живого фото и перерисовывает 1:1 SVG-скелет Шага 2.
 * @param {{
 *   wt: number,
 *   ht: number,
 *   matchScore: number,
 *   calData: import("./welcomeExploreViews.js").CalData,
 *   trainerStyle: "contour" | "silhouette",
 *   photoImgEl: HTMLImageElement,
 *   photoLayerEl: HTMLElement,
 *   skelSvgEl: SVGElement
 * }} opts
 */
export function applyTrainerSvgFrame(opts) {
  const tf = computeWelcomeStep5FrameTransform({
    score: opts.matchScore,
    stageW: opts.wt,
    stageH: opts.ht,
    imgW: opts.calData.w,
    imgH: opts.calData.h,
    anchorY: 0.18
  });
  opts.photoImgEl.classList.add("is-cam-framed");
  opts.photoImgEl.style.left = `${tf.ox.toFixed(1)}px`;
  opts.photoImgEl.style.top = `${tf.oy.toFixed(1)}px`;
  opts.photoImgEl.style.width = `${tf.cw.toFixed(1)}px`;
  opts.photoImgEl.style.height = `${tf.ch.toFixed(1)}px`;
  opts.photoLayerEl.style.transformOrigin = `${tf.pivX}px ${tf.pivY}px`;
  opts.photoLayerEl.style.transform =
    tf.tier === "lock"
      ? "none"
      : `translate3d(${tf.dx}px, ${tf.dy}px, 0) rotate(${tf.rollDeg}deg) scale(${tf.camScale})`;
  renderStep5TrainerSvg(opts.skelSvgEl, {
    wt: opts.wt,
    ht: opts.ht,
    tf,
    cal: opts.calData,
    styleMode: opts.trainerStyle
  });
  return tf;
}

/**
 * Лёгкое покадровое обновление дуги 0.8с удержания (без пересборки SVG и layout-замеров).
 * @param {{
 *   centerHoldArcEl: SVGElement,
 *   centerHoldLblEl: HTMLElement,
 *   centerCirc: number,
 *   holdProgress: number,
 *   lang?: import("../core/types.js").UiLang
 * }} p
 */
export function syncTrainerHoldProgress(p) {
  const progress = clamp(p.holdProgress, 0, 1);
  const offset = (p.centerCirc * (1 - progress)).toFixed(2);
  if (p.centerHoldArcEl.getAttribute("stroke-dashoffset") !== offset) {
    p.centerHoldArcEl.setAttribute("stroke-dashoffset", offset);
  }
  const holdSec = Math.max(0.1, ((1 - progress) * AUTO_SHUTTER_HOLD_MS) / 1000).toFixed(1);
  const label = t("common.secShort", p.lang || "RU", { n: holdSec });
  if (p.centerHoldLblEl.textContent !== label) {
    p.centerHoldLblEl.textContent = label;
  }
}

/**
 * Синхронизирует классы состояния, ползунок, HUD-пилюлю, кнопку CTA и ментор-полосу Шага 2.
 * @param {{
 *   active: boolean,
 *   offline: boolean,
 *   isHolding: boolean,
 *   isCaptured: boolean,
 *   matchScore: number,
 *   holdProgress: number,
 *   tf: import("../core/welcomeLogic.js").WelcomeStep5FrameTransform,
 *   hudCirc: number,
 *   centerCirc: number,
 *   stageWrapEl: HTMLElement,
 *   overlayEl: HTMLElement,
 *   dockWrap: HTMLElement,
 *   sl: ReturnType<typeof import("./welcomeStageHelpers.js").createStep2SliderDom>,
 *   vf: ReturnType<typeof import("./welcomeStageHelpers.js").createStep5ViewfinderDom>,
 *   hud: ReturnType<typeof import("./welcomeStageHelpers.js").createStep5HudDom>,
 *   retryBtn: HTMLButtonElement,
 *   ctaBtn: HTMLButtonElement,
 *   m2: ReturnType<typeof import("./welcomeFinishView.js").W.mentor>,
 *   lang?: import("../core/types.js").UiLang
 * }} o
 */
export function syncTrainerHudAndDock(o) {
  const lang = o.lang || "RU";
  const C = getWelcomeStepCopy(lang);
  const [lk, htTier] = [o.tf.tier === "lock", o.tf.tier === "hint"];
  o.stageWrapEl.classList.toggle("is-locked", o.active && lk);
  o.stageWrapEl.classList.toggle("is-hint", o.active && htTier);
  o.stageWrapEl.classList.toggle("is-holding", o.active && lk && o.isHolding);
  o.stageWrapEl.classList.toggle("is-captured", o.active && lk && o.isCaptured);

  o.sl.rangeFillEl.style.setProperty(
    "--range-pct",
    `${clamp(((o.matchScore - 35) / 61) * 100, 0, 100).toFixed(1)}%`
  );
  o.sl.sliderEl.value = String(o.matchScore);
  o.sl.sliderEl.disabled = false;
  o.sl.trainerValEl.textContent = o.hud.hudPctEl.textContent = `${o.matchScore}%`;
  o.vf.horizonBarEl.style.transform = `rotate(${o.tf.rollDeg}deg)`;
  syncTrainerHoldProgress({
    centerHoldArcEl: o.vf.centerHoldArcEl,
    centerHoldLblEl: o.vf.centerHoldLblEl,
    centerCirc: o.centerCirc,
    holdProgress: o.holdProgress,
    lang
  });
  o.hud.hudArcEl.setAttribute(
    "stroke-dashoffset",
    (o.hudCirc * (1 - o.matchScore / 100)).toFixed(2)
  );
  o.hud.hudStateEl.textContent = o.isCaptured
    ? t("cam.hud.lock", lang)
    : o.isHolding
      ? t("wb.st.hold", lang)
      : o.offline
        ? t("wb.st.offline", lang)
        : htTier
          ? t("cam.hud.hint", lang)
          : t("cam.hud.search", lang);

  o.retryBtn.style.display = o.offline ? "inline-flex" : "none";
  o.ctaBtn.textContent = o.isCaptured ? C.s2CtaLock : C.s2Cta;
  o.m2.el.classList.toggle("wb-mentor-strip--warn", o.offline);
  const [txt, expr] = o.offline
    ? [C.s2Offline, "squint"]
    : o.isCaptured
      ? [C.s2Lock, "happy"]
      : o.isHolding
        ? [C.s2Hold, "wink"]
        : htTier
          ? [C.s2Aim, "squint"]
          : [C.s2Search, "idle"];
  o.m2.textEl.textContent = txt;
  o.m2.mascot.update({ fixedExpression: /** @type {any} */ (expr) });

  if (!o.active) return;
  const [ovR, dR] = [o.overlayEl.getBoundingClientRect?.(), o.dockWrap.getBoundingClientRect?.()];
  if (ovR?.height && dR?.height) {
    o.vf.vfFrameEl.style.bottom = `${Math.max(232, Math.round(ovR.bottom - dR.top + 10))}px`;
  }
}
