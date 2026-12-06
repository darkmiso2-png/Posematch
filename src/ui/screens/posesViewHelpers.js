import {
  getFramingLabel,
  getSeriesOrderNumber,
  resolvePoseFraming
} from "../../core/poseCatalogLogic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import { clearFavHeartBurst, removeDomNode, triggerFavHeartBurst } from "./posesCardFx.js";

/**
 * @typedef {Object} PoseCardHandlers
 * @property {boolean} seriesMode
 * @property {readonly string[]} seriesIds
 * @property {string | null} selectedPoseId
 * @property {import("../../core/types.js").HubFilter} hubFilter
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onToggleFavorite
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onPrimaryClick
 * @property {(pose: import("../../core/types.js").PoseReference) => void} onOpenOptions
 */

/** @param {string} poseName @param {boolean} favorite */
const favAria = (poseName, favorite) =>
  favorite ? `Убрать «${poseName}» из избранного` : `Добавить «${poseName}» в избранное`;

/** @param {import("../../core/types.js").PoseReference} pose @param {boolean} seriesMode @param {number | null} orderNum @param {boolean} isPicked @param {boolean} isActivePose */
const stageAria = (pose, seriesMode, orderNum, isPicked, isActivePose) =>
  seriesMode
    ? isPicked
      ? `Убрать «${pose.name}» из серии (№${orderNum})`
      : `Добавить «${pose.name}» в серию`
    : isActivePose
      ? `Снять выбор позы «${pose.name}»`
      : `Выбрать позу «${pose.name}»`;

/** @param {import("../../core/types.js").PoseReference} pose @param {import("../../core/types.js").HubFilter} hubFilter */
function formatPoseSub(pose, hubFilter) {
  const framingLabel = pose.framingLabel || getFramingLabel(resolvePoseFraming(pose));
  if (hubFilter === "mine") return framingLabel;
  return pose.isCustom ? `${framingLabel} · Своя` : framingLabel;
}

/**
 * @param {HTMLElement} card
 * @returns {HTMLButtonElement}
 */
function buildMoreOptionsBtn(card) {
  const pose = /** @type {any} */ (card)._poseRef;
  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "pose-more-btn";
  moreBtn.setAttribute("aria-label", `Опции позы «${pose.name}»`);
  moreBtn.title = "Опции";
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
 */
function syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose) {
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
    if (!curActive) {
      const activeBadge = document.createElement("span");
      activeBadge.className = "pose-active-badge";
      activeBadge.setAttribute("aria-hidden", "true");
      activeBadge.textContent = "Активна";
      stage.insertBefore(activeBadge, stage.firstChild);
    }
  } else {
    removeDomNode(curActive);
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
  syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose);

  const favAnchor = document.createElement("div");
  favAnchor.className = "fav-dot-anchor";
  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = `fav-dot${pose.favorite ? " is-fav" : ""}`;
  favBtn.setAttribute("aria-label", favAria(pose.name, Boolean(pose.favorite)));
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
    stageAria(pose, seriesMode, orderNum, isPicked, isActivePose)
  );
  stageBtn.setAttribute("aria-pressed", String(seriesMode ? isPicked : isActivePose));
  stageBtn.appendChild(
    createPoseRefMedia({
      src: photoSrc,
      alt: pose.name,
      framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      selected: isHighlighted,
      eager: true,
      instantFallback: true
    })
  );
  stageBtn.addEventListener("click", () => {
    const curPose = /** @type {any} */ (card)._poseRef;
    const curHandlers = /** @type {PoseCardHandlers} */ (/** @type {any} */ (card)._handlersRef);
    curHandlers.onPrimaryClick(curPose);
  });
  stage.appendChild(stageBtn);

  const meta = document.createElement("div");
  meta.className = "pose-meta";

  const metaBtn = document.createElement("button");
  metaBtn.type = "button";
  metaBtn.className = "pose-meta-text";
  metaBtn.addEventListener("click", () => {
    const curPose = /** @type {any} */ (card)._poseRef;
    const curHandlers = /** @type {PoseCardHandlers} */ (/** @type {any} */ (card)._handlersRef);
    curHandlers.onPrimaryClick(curPose);
  });

  const titleEl = document.createElement("span");
  titleEl.className = "pose-title";
  titleEl.textContent = pose.name;

  const subEl = document.createElement("span");
  subEl.className = "pose-sub";
  subEl.textContent = formatPoseSub(pose, hubFilter);

  metaBtn.append(titleEl, subEl);
  meta.appendChild(metaBtn);

  if (!seriesMode && pose.isCustom) {
    meta.appendChild(buildMoreOptionsBtn(card));
  }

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
  /** @type {any} */ (card)._poseRef = pose;
  /** @type {any} */ (card)._handlersRef = handlers;

  const orderNum = seriesMode ? getSeriesOrderNumber(seriesIds, pose.id) : null;
  const isPicked = orderNum !== null;
  const isActivePose = !seriesMode && selectedPoseId === pose.id;

  card.classList.toggle("is-series-selected", isPicked);
  card.classList.toggle("is-active-pose", isActivePose);

  const stage = /** @type {HTMLElement | null} */ (card.querySelector(".pose-stage"));
  if (stage) syncStageBadge(stage, seriesMode, orderNum, isPicked, isActivePose);

  const favBtn = /** @type {HTMLElement | null} */ (card.querySelector(".fav-dot"));
  if (favBtn) {
    const wasFav = favBtn.classList.contains("is-fav");
    const nextFav = Boolean(pose.favorite);
    favBtn.classList.toggle("is-fav", nextFav);
    favBtn.setAttribute("aria-label", favAria(pose.name, nextFav));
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
      stageAria(pose, seriesMode, orderNum, isPicked, isActivePose)
    );
    stageBtn.setAttribute("aria-pressed", String(seriesMode ? isPicked : isActivePose));
  }

  const titleEl = card.querySelector(".pose-title");
  if (titleEl && titleEl.textContent !== pose.name) titleEl.textContent = pose.name;
  const subEl = card.querySelector(".pose-sub");
  const nextSub = formatPoseSub(pose, hubFilter);
  if (subEl && subEl.textContent !== nextSub) subEl.textContent = nextSub;

  const meta = card.querySelector(".pose-meta");
  const existingMore = meta?.querySelector(".pose-more-btn");
  const showMore = !seriesMode && Boolean(pose.isCustom);
  if (meta) {
    if (showMore && !existingMore) {
      meta.appendChild(buildMoreOptionsBtn(card));
    } else if (!showMore && existingMore) {
      removeDomNode(existingMore);
    } else if (showMore && existingMore) {
      existingMore.setAttribute("aria-label", `Опции позы «${pose.name}»`);
    }
  }
}

/**
 * Пустое состояние для «Мои (0)» со сквирклом Pozy.
 * @param {() => void} onUploadPhoto
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyMineState(onUploadPhoto) {
  const box = document.createElement("div");
  box.className = "mine-empty";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: true,
    fixedExpression: "idle"
  });

  const title = document.createElement("h2");
  title.className = "mine-empty-title";
  title.textContent = "Своих поз пока нет";

  const sub = document.createElement("p");
  sub.className = "mine-empty-sub";
  sub.textContent = "Загрузи любой кадр для вдохновения — повторим вместе";

  const cta = document.createElement("button");
  cta.type = "button";
  cta.className = "btn-pearl mine-empty-cta";
  cta.appendChild(createUiIcon("plus", 15, 2.3));
  const label = document.createElement("span");
  label.textContent = "Загрузить фото";
  cta.appendChild(label);
  cta.addEventListener("click", onUploadPhoto);

  box.append(mascot.el, title, sub, cta);
  return { el: box, destroy: () => mascot.destroy() };
}

/**
 * Пустое состояние для фильтра или «Избранного» со сквирклом Pozy.
 * @param {boolean} favOnly
 * @param {() => void} onResetFilters
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function buildEmptyFilterState(favOnly, onResetFilters) {
  const box = document.createElement("div");
  box.className = "empty-box glass";

  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: false,
    fixedExpression: "puzzled"
  });

  const text = document.createElement("span");
  text.textContent = favOnly ? "В избранном пока нет поз" : "По выбранному фильтру поз нет";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "empty-reset-btn clear-glass";
  resetBtn.textContent = "Сбросить фильтры";
  resetBtn.addEventListener("click", onResetFilters);

  box.append(mascot.el, text, resetBtn);
  return { el: box, destroy: () => mascot.destroy() };
}
