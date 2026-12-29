import { normalizeUiLang, t } from "../../core/i18n.js";
import { getLocalizedPoseName } from "../../core/i18nCatalogEn.js";
import {
  getFramingLabel,
  getSeriesOrderNumber,
  resolvePoseFraming
} from "../../core/poseCatalogLogic.js";
import {
  isSilhouetteTrackingMode,
  isSkeletonTrackingMode,
  resolvePoseTrackingBadge
} from "../../core/trackingModeLogic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createUiIcon } from "../uiIcons.js";
import {
  clearFavHeartBurst,
  removeDomNode,
  triggerCardRimSweep,
  triggerFavHeartBurst
} from "./posesCardFx.js";

/**
 * @typedef {Object} PoseCardHandlers
 * @property {boolean} seriesMode
 * @property {readonly string[]} seriesIds
 * @property {string | null} selectedPoseId
 * @property {import("../../core/types.js").HubFilter} hubFilter
 * @property {import("../../core/types.js").UiLang} [lang]
 * @property {Map<string, number>} [sweepTimers]
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onToggleFavorite
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onPrimaryClick
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onOpenOptions
 */

/** @param {string} name @param {boolean} favorite @param {unknown} lang */
const favAria = (name, favorite, lang) =>
  t(favorite ? "poses.favRemove" : "poses.favAdd", lang, { name });

/** @param {string} name @param {boolean} seriesMode @param {number | null} orderNum @param {boolean} isPicked @param {boolean} isActivePose @param {unknown} lang */
const stageAria = (name, seriesMode, orderNum, isPicked, isActivePose, lang) =>
  seriesMode
    ? isPicked
      ? t("poses.packRemoveOrder", lang, { name, n: orderNum ?? 0 })
      : t("poses.packAddPose", lang, { name })
    : isActivePose
      ? t("poses.deselectPose", lang, { name })
      : t("poses.selectPose", lang, { name });

/** @param {import("../../core/types.js").PoseReference} pose @param {import("../../core/types.js").HubFilter} hubFilter @param {import("../../core/types.js").UiLang} lang */
function formatPoseSub(pose, hubFilter, lang) {
  const framingLabel =
    lang === "EN"
      ? getFramingLabel(resolvePoseFraming(pose), "EN")
      : pose.framingLabel || getFramingLabel(resolvePoseFraming(pose), lang);
  if (hubFilter === "mine") return framingLabel;
  return pose.isCustom ? `${framingLabel}, ${t("common.custom", lang)}` : framingLabel;
}

/** @param {HTMLButtonElement} btn @param {HTMLElement} card */
function bindPrimaryTap(btn, card) {
  btn.addEventListener("click", () => {
    const curPose = /** @type {any} */ (card)._poseRef;
    const curHandlers = /** @type {PoseCardHandlers} */ (/** @type {any} */ (card)._handlersRef);
    triggerCardRimSweep(card, curPose.id, curHandlers.sweepTimers);
    curHandlers.onPrimaryClick(curPose);
  });
}

/** @param {HTMLElement} card @param {import("../../core/types.js").UiLang} lang @returns {HTMLButtonElement} */
function buildMoreOptionsBtn(card, lang) {
  const pose = /** @type {any} */ (card)._poseRef;
  const name = getLocalizedPoseName(pose, lang) || pose.name;
  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "pose-more-btn";
  moreBtn.setAttribute("aria-label", t("poses.optionsAria", lang, { name }));
  moreBtn.title = t("poses.options", lang);
  moreBtn.appendChild(createUiIcon("moreVertical", 16));
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const curPose = /** @type {any} */ (card)._poseRef;
    const curHandlers = /** @type {PoseCardHandlers} */ (/** @type {any} */ (card)._handlersRef);
    curHandlers.onOpenOptions(curPose);
  });
  return moreBtn;
}

/**
 * Синхронизирует бейдж серии или активности на превью карточки.
 * @param {HTMLElement} stage
 * @param {boolean} seriesMode
 * @param {number | null} orderNum
 * @param {boolean} isPicked
 * @param {boolean} isActivePose
 * @param {import("../../core/types.js").UiLang} lang
 */
function syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose, lang) {
  const curSeries = stage.querySelector(".series-badge");
  const curActive = stage.querySelector(".pose-active-badge");

  if (seriesMode) {
    removeDomNode(curActive);
    const badge = curSeries || document.createElement("span");
    badge.className = `series-badge tabnum${isPicked ? " is-picked" : ""}`;
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = orderNum !== null ? String(orderNum) : "";
    if (!curSeries) stage.insertBefore(badge, stage.firstChild);
    return;
  }

  removeDomNode(curSeries);
  if (isActivePose) {
    const activeBadge = curActive || document.createElement("span");
    activeBadge.className = "pose-active-badge";
    activeBadge.setAttribute("aria-hidden", "true");
    activeBadge.textContent = t("poses.active", lang);
    if (!curActive) stage.insertBefore(activeBadge, stage.firstChild);
  } else {
    removeDomNode(curActive);
  }
}

/**
 * Синхронизирует честный бейдж режима «Силуэт» на превью карточки позы (иконка + текст, 0 middot).
 * @param {HTMLElement} stage
 * @param {import("../../core/types.js").PoseReference} pose
 * @param {import("../../core/types.js").UiLang} lang
 */
function syncTrackBadge(stage, pose, lang) {
  const curBadge = stage.querySelector(".pose-track-badge--sil");
  if (!isSilhouetteTrackingMode(pose)) {
    removeDomNode(curBadge);
    return;
  }
  const badgeMeta = resolvePoseTrackingBadge(pose, lang);
  if (!curBadge) {
    const badge = document.createElement("span");
    badge.className = "pose-track-badge pose-track-badge--sil";
    const lbl = document.createElement("span");
    lbl.textContent = badgeMeta.shortLabel;
    badge.append(createUiIcon("timer", 11, 2.1), lbl);
    stage.appendChild(badge);
  } else {
    const lbl = curBadge.querySelector("span");
    if (lbl && lbl.textContent !== badgeMeta.shortLabel) lbl.textContent = badgeMeta.shortLabel;
  }
}

/**
 * Создаёт карточку позы для 2-колоночной сетки.
 * @param {import("../../core/types.js").PoseReference} pose
 * @param {PoseCardHandlers} handlers
 * @returns {HTMLElement}
 */
export function buildPoseCard(pose, handlers) {
  const { seriesMode, seriesIds, selectedPoseId, hubFilter } = handlers;
  const lang = normalizeUiLang(handlers.lang);
  const poseName = getLocalizedPoseName(pose, lang) || pose.name;
  const orderNum = seriesMode ? getSeriesOrderNumber(seriesIds, pose.id) : null;
  const isPicked = orderNum !== null;
  const isActivePose = !seriesMode && selectedPoseId === pose.id;
  const isHighlighted = isPicked || isActivePose;
  const framing = resolvePoseFraming(pose);
  const photoSrc = resolvePosePhotoSrc(pose);

  const card = document.createElement("article");
  card.className = `pose-card glass opal${isPicked ? " is-series-selected" : ""}${isActivePose ? " is-active-pose" : ""}`;
  card.dataset.poseId = pose.id;
  /** @type {any} */ (card)._poseRef = pose;
  /** @type {any} */ (card)._handlersRef = handlers;

  const stage = document.createElement("div");
  stage.className = `pose-stage${photoSrc ? " has-photo" : ""}`;
  if (pose.bg) stage.style.background = pose.bg;
  syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose, lang);

  const favAnchor = document.createElement("div");
  favAnchor.className = "fav-dot-anchor";
  favAnchor.hidden = seriesMode;
  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = `fav-dot${pose.favorite ? " is-fav" : ""}`;
  favBtn.tabIndex = seriesMode ? -1 : 0;
  favBtn.setAttribute("aria-label", favAria(poseName, Boolean(pose.favorite), lang));
  favBtn.setAttribute("aria-pressed", String(Boolean(pose.favorite)));
  const heartWrap = document.createElement("span");
  heartWrap.className = "fav-heart-icon";
  heartWrap.setAttribute("aria-hidden", "true");
  heartWrap.appendChild(createUiIcon("heart", 16, 1.65, pose.favorite ? "currentColor" : "none"));
  favBtn.appendChild(heartWrap);
  favBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const curPose = /** @type {any} */ (card)._poseRef;
    const curHandlers = /** @type {PoseCardHandlers} */ (/** @type {any} */ (card)._handlersRef);
    curHandlers.onToggleFavorite(curPose);
  });
  favAnchor.appendChild(favBtn);
  stage.appendChild(favAnchor);

  const stageBtn = document.createElement("button");
  stageBtn.type = "button";
  stageBtn.className = "pose-stage-btn";
  stageBtn.setAttribute(
    "aria-label",
    stageAria(poseName, seriesMode, orderNum, isPicked, isActivePose, lang)
  );
  stageBtn.setAttribute("aria-pressed", String(seriesMode ? isPicked : isActivePose));
  stageBtn.appendChild(
    createPoseRefMedia({
      src: photoSrc,
      alt: poseName,
      framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      selected: isHighlighted,
      eager: true,
      instantFallback: true
    })
  );
  bindPrimaryTap(stageBtn, card);
  stage.appendChild(stageBtn);
  syncTrackBadge(stage, pose, lang);

  const meta = document.createElement("div");
  meta.className = "pose-meta";

  const metaBtn = document.createElement("button");
  metaBtn.type = "button";
  metaBtn.className = "pose-meta-text";
  bindPrimaryTap(metaBtn, card);

  const titleEl = document.createElement("span");
  titleEl.className = "pose-title";
  titleEl.textContent = poseName;

  const subEl = document.createElement("span");
  subEl.className = "pose-sub";
  subEl.textContent = formatPoseSub(pose, hubFilter, lang);

  metaBtn.append(titleEl, subEl);
  meta.appendChild(metaBtn);

  const showMore = !seriesMode && (Boolean(pose.isCustom) || isSkeletonTrackingMode(pose));
  if (showMore) meta.appendChild(buildMoreOptionsBtn(card, lang));

  card.append(stage, meta);
  return card;
}

/**
 * Точечно обновляет состояние существующей карточки позы без пересборки DOM-сетки.
 * @param {HTMLElement} card
 * @param {import("../../core/types.js").PoseReference} pose
 * @param {PoseCardHandlers} handlers
 * @param {Map<string, number>} [burstTimers]
 */
export function updatePoseCard(card, pose, handlers, burstTimers) {
  const { seriesMode, seriesIds, selectedPoseId, hubFilter } = handlers;
  const lang = normalizeUiLang(handlers.lang);
  const poseName = getLocalizedPoseName(pose, lang) || pose.name;
  /** @type {any} */ (card)._poseRef = pose;
  /** @type {any} */ (card)._handlersRef = handlers;

  const orderNum = seriesMode ? getSeriesOrderNumber(seriesIds, pose.id) : null;
  const isPicked = orderNum !== null;
  const isActivePose = !seriesMode && selectedPoseId === pose.id;

  card.classList.toggle("is-series-selected", isPicked);
  card.classList.toggle("is-active-pose", isActivePose);

  const stage = /** @type {HTMLElement | null} */ (card.querySelector(".pose-stage"));
  if (stage) {
    syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose, lang);
    syncTrackBadge(stage, pose, lang);
  }

  const favAnchor = /** @type {HTMLElement | null} */ (card.querySelector(".fav-dot-anchor"));
  if (favAnchor) favAnchor.hidden = seriesMode;

  const favBtn = /** @type {HTMLButtonElement | null} */ (card.querySelector(".fav-dot"));
  if (favBtn) {
    favBtn.tabIndex = seriesMode ? -1 : 0;
    const wasFav = favBtn.classList.contains("is-fav");
    const nextFav = Boolean(pose.favorite);
    favBtn.classList.toggle("is-fav", nextFav);
    favBtn.setAttribute("aria-label", favAria(poseName, nextFav, lang));
    favBtn.setAttribute("aria-pressed", String(nextFav));
    const svg = favBtn.querySelector(".fav-heart-icon svg");
    if (svg) svg.setAttribute("fill", nextFav ? "currentColor" : "none");
    if (!wasFav && nextFav) triggerFavHeartBurst(favBtn, pose.id, burstTimers);
    else if (wasFav && !nextFav) clearFavHeartBurst(favBtn, pose.id, burstTimers);
  }

  const stageBtn = card.querySelector(".pose-stage-btn");
  if (stageBtn) {
    stageBtn.setAttribute(
      "aria-label",
      stageAria(poseName, seriesMode, orderNum, isPicked, isActivePose, lang)
    );
    stageBtn.setAttribute("aria-pressed", String(seriesMode ? isPicked : isActivePose));
    const imgEl = /** @type {HTMLImageElement | null} */ (stageBtn.querySelector("img"));
    if (imgEl && imgEl.alt !== poseName) imgEl.alt = poseName;
  }

  const titleEl = card.querySelector(".pose-title");
  if (titleEl && titleEl.textContent !== poseName) titleEl.textContent = poseName;
  const subEl = card.querySelector(".pose-sub");
  const nextSub = formatPoseSub(pose, hubFilter, lang);
  if (subEl && subEl.textContent !== nextSub) subEl.textContent = nextSub;

  const meta = card.querySelector(".pose-meta");
  const existingMore = /** @type {HTMLButtonElement | null} */ (
    meta?.querySelector(".pose-more-btn") || null
  );
  const showMore = !seriesMode && (Boolean(pose.isCustom) || isSkeletonTrackingMode(pose));
  if (meta) {
    if (showMore && !existingMore) {
      meta.appendChild(buildMoreOptionsBtn(card, lang));
    } else if (!showMore && existingMore) {
      removeDomNode(existingMore);
    } else if (showMore && existingMore) {
      existingMore.setAttribute("aria-label", t("poses.optionsAria", lang, { name: poseName }));
      existingMore.title = t("poses.options", lang);
    }
  }
}
