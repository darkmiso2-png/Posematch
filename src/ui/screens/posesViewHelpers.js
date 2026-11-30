import {
  getFramingLabel,
  getSeriesOrderNumber,
  pluralPoses,
  resolvePoseFraming
} from "../../core/poseCatalogLogic.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "../poseRefMedia.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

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
  const framingLabel = pose.framingLabel || getFramingLabel(framing);
  const photoSrc = resolvePosePhotoSrc(pose);

  const card = document.createElement("article");
  card.className = `pose-card glass opal${isPicked ? " is-series-selected" : ""}${isActivePose ? " is-active-pose" : ""}`;
  card.dataset.poseId = pose.id;

  const stage = document.createElement("div");
  stage.className = `pose-stage${photoSrc ? " has-photo" : ""}`;
  if (pose.bg) stage.style.background = pose.bg;

  if (seriesMode) {
    const badge = document.createElement("span");
    badge.className = `series-badge tabnum${isPicked ? " is-picked" : ""}`;
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = orderNum !== null ? String(orderNum) : "";
    stage.appendChild(badge);
  } else if (isActivePose) {
    const activeBadge = document.createElement("span");
    activeBadge.className = "pose-active-badge";
    activeBadge.setAttribute("aria-hidden", "true");
    activeBadge.textContent = "Активна";
    stage.appendChild(activeBadge);
  }

  const favAnchor = document.createElement("div");
  favAnchor.className = "fav-dot-anchor";
  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = `fav-dot${pose.favorite ? " is-fav" : ""}`;
  favBtn.setAttribute(
    "aria-label",
    pose.favorite ? `Убрать «${pose.name}» из избранного` : `Добавить «${pose.name}» в избранное`
  );
  favBtn.setAttribute("aria-pressed", String(Boolean(pose.favorite)));
  favBtn.appendChild(createUiIcon("heart", 16, 1.65, pose.favorite ? "currentColor" : "none"));
  favBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    handlers.onToggleFavorite(pose);
  });
  favAnchor.appendChild(favBtn);
  stage.appendChild(favAnchor);

  const stageBtn = document.createElement("button");
  stageBtn.type = "button";
  stageBtn.className = "pose-stage-btn";
  stageBtn.setAttribute(
    "aria-label",
    seriesMode
      ? isPicked
        ? `Убрать «${pose.name}» из серии (№${orderNum})`
        : `Добавить «${pose.name}» в серию`
      : `Выбрать позу «${pose.name}»`
  );
  stageBtn.setAttribute("aria-pressed", String(seriesMode ? isPicked : isActivePose));
  stageBtn.appendChild(
    createPoseRefMedia({
      src: photoSrc,
      alt: pose.name,
      framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      selected: isHighlighted
    })
  );
  stageBtn.addEventListener("click", () => handlers.onPrimaryClick(pose));
  stage.appendChild(stageBtn);

  const meta = document.createElement("div");
  meta.className = "pose-meta";

  const metaBtn = document.createElement("button");
  metaBtn.type = "button";
  metaBtn.className = "pose-meta-text";
  metaBtn.addEventListener("click", () => handlers.onPrimaryClick(pose));

  const titleEl = document.createElement("span");
  titleEl.className = "pose-title";
  titleEl.textContent = pose.name;

  const subEl = document.createElement("span");
  subEl.className = "pose-sub";
  subEl.textContent =
    hubFilter === "mine" ? framingLabel : pose.isCustom ? `${framingLabel} · Своя` : framingLabel;

  metaBtn.append(titleEl, subEl);
  meta.appendChild(metaBtn);

  if (!seriesMode && pose.isCustom === true) {
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "pose-more-btn";
    moreBtn.setAttribute("aria-label", `Опции позы «${pose.name}»`);
    moreBtn.title = "Опции";
    moreBtn.appendChild(createUiIcon("moreVertical", 16));
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      handlers.onOpenOptions(pose);
    });
    meta.appendChild(moreBtn);
  }

  card.append(stage, meta);
  return card;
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

/**
 * Рендерит содержимое нижней плавающей плашки сборщика серии.
 * @param {HTMLElement} dockWrap
 * @param {{
 *   seriesMode: boolean,
 *   seriesIds: readonly string[],
 *   allPoses: readonly import("../../core/types.js").PoseReference[],
 *   onToggleSeriesPose: (poseId: string) => void,
 *   onResetSeries: () => void,
 *   onStartSeries: () => void
 * }} params
 */
export function renderSeriesDock(dockWrap, params) {
  const { seriesMode, seriesIds, allPoses, onToggleSeriesPose, onResetSeries, onStartSeries } =
    params;

  dockWrap.classList.toggle("is-hidden", !seriesMode);
  dockWrap.setAttribute("aria-hidden", String(!seriesMode));

  const dock = document.createElement("div");
  dock.className = "series-dock glass glass--strong opal";

  const top = document.createElement("div");
  top.className = "series-dock-top";

  const chips = document.createElement("div");
  chips.className = "series-chips";
  chips.setAttribute("role", "list");
  chips.setAttribute("aria-label", "Выбранные позы в серии");

  if (seriesIds.length === 0) {
    const hint = document.createElement("span");
    hint.className = "series-hint-empty";
    hint.textContent = "Выбирай позы по порядку (1, 2, 3…)";
    chips.appendChild(hint);
  } else {
    seriesIds.forEach((id, idx) => {
      const pose = allPoses.find((p) => p.id === id);
      if (!pose) return;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "series-chip";
      chip.setAttribute("aria-label", `Убрать №${idx + 1} «${pose.name}» из серии`);
      const num = document.createElement("span");
      num.className = "series-chip-num tabnum";
      num.textContent = String(idx + 1);
      const name = document.createElement("span");
      name.textContent = pose.name;
      chip.append(num, name);
      chip.addEventListener("click", () => onToggleSeriesPose(id));
      chips.appendChild(chip);
    });
  }

  top.appendChild(chips);

  const actions = document.createElement("div");
  actions.className = "series-dock-actions";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "series-reset-btn";
  resetBtn.textContent = "Сбросить";
  resetBtn.addEventListener("click", onResetSeries);

  const ctaBtn = document.createElement("button");
  ctaBtn.type = "button";
  ctaBtn.className = "btn-pearl series-cta-btn tabnum";
  ctaBtn.disabled = seriesIds.length === 0;
  ctaBtn.textContent =
    seriesIds.length > 0 ? `Снимать серию (${pluralPoses(seriesIds.length)}) →` : "Снимать серию →";
  ctaBtn.addEventListener("click", onStartSeries);

  actions.append(resetBtn, ctaBtn);
  dock.append(top, actions);
  dockWrap.replaceChildren(dock);
}
