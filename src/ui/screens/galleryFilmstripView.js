import { buildGalleryStripItems } from "../../core/galleryBurstLogic.js";
import { getShotImageSrc } from "../../core/galleryLogic.js";
import { resolveGalleryShotView } from "../../core/galleryV2Logic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Рендерит горизонтальную плёнку миниатюр (56×68px) с группировкой серий `.gal-burst-group`,
 * точностью > 0% и звёздочкой лучшего кадра (`#0E1014` на `var(--coat-c2)`).
 * @param {HTMLElement} stripEl
 * @param {{
 *   shots: readonly import("../../core/types.js").CapturedShot[],
 *   activeId: string | null,
 *   presets: readonly import("../../core/types.js").PoseReference[],
 *   savedCalibrations: readonly import("../../core/types.js").PoseReference[],
 *   myPacks?: readonly import("../../core/ideasTypes.js").UserPack[],
 *   bestShotIds: ReadonlySet<string>,
 *   onSelect: (shotId: string, meta?: { isBurstSiblingSwitch: boolean }) => void
 * }} params
 */
export function renderGalleryFilmstrip(stripEl, params) {
  const {
    shots,
    activeId,
    presets,
    savedCalibrations,
    myPacks = [],
    bestShotIds,
    onSelect
  } = params;

  const activeShot = shots.find((s) => s.id === activeId) || null;
  const activeGroupId =
    typeof activeShot?.burstGroupId === "string" ? activeShot.burstGroupId.trim() : "";
  const items = buildGalleryStripItems(shots);
  const fragment = document.createDocumentFragment();
  let flatIdx = 0;

  /**
   * @param {import("../../core/types.js").CapturedShot} shot
   * @param {boolean} inBurstGroup
   */
  const createThumb = (shot, inBurstGroup) => {
    flatIdx += 1;
    const view = resolveGalleryShotView(shot, presets, savedCalibrations, myPacks);
    const isActive = activeId === shot.id;
    const isBest = bestShotIds.has(shot.id);
    const showThumbScore = Boolean(shot.referenceId && view.score > 0);
    const shotGroupId = typeof shot.burstGroupId === "string" ? shot.burstGroupId.trim() : "";
    const isSiblingSwitch = Boolean(
      inBurstGroup && !isActive && activeGroupId && activeGroupId === shotGroupId
    );

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `gal-thumb${isActive ? " is-active" : ""}`;
    btn.dataset.shotId = shot.id;
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(isActive));
    btn.setAttribute(
      "aria-label",
      `${view.title}${showThumbScore ? `, точность ${view.score}%` : ""}${isBest ? ", лучший кадр" : ""}, кадр ${flatIdx} из ${shots.length}`
    );

    const img = document.createElement("img");
    img.src = getShotImageSrc(shot);
    img.alt = view.title;
    img.loading = "lazy";
    btn.appendChild(img);

    if (isBest) {
      const bestEl = document.createElement("span");
      bestEl.className = "gal-thumb-best";
      bestEl.title = inBurstGroup ? "Лучший кадр серии" : "Лучший дубль";
      bestEl.setAttribute("aria-hidden", "true");
      bestEl.appendChild(createUiIcon("star", 9, 2, "currentColor"));
      btn.appendChild(bestEl);
    }

    if (showThumbScore) {
      const scoreEl = document.createElement("span");
      scoreEl.className = "gal-thumb-score tabnum";
      scoreEl.dataset.tier = view.tier;
      scoreEl.textContent = `${view.score}%`;
      btn.appendChild(scoreEl);
    }

    btn.addEventListener("click", () => {
      if (isSiblingSwitch) {
        AudioFX.playTick(1.06);
        Haptics.tick();
      }
      onSelect(shot.id, { isBurstSiblingSwitch: isSiblingSwitch });
    });

    return btn;
  };

  for (const item of items) {
    if (item.kind === "burstGroup") {
      const groupEl = document.createElement("div");
      groupEl.className = "gal-burst-group";
      groupEl.dataset.burstGroupId = item.groupId;
      groupEl.setAttribute("role", "group");
      groupEl.setAttribute("aria-label", `Серия из ${item.shots.length} кадров`);
      for (const sibling of item.shots) {
        groupEl.appendChild(createThumb(sibling, true));
      }
      fragment.appendChild(groupEl);
    } else {
      fragment.appendChild(createThumb(item.shot, false));
    }
  }

  stripEl.replaceChildren(fragment);
}
