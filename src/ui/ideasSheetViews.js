import { FRAMING_LABELS } from "../core/constants.js";
import { IDEA_PACKS } from "../core/ideaPacksData.js";
import { getAddedIdeaPackIds } from "../core/ideasScreenLogic.js";
import { pluralPoses } from "../core/poseCatalogLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createIdeaCoverMedia } from "./screens/ideasMediaHelper.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * @param {string} badgeText
 * @param {string} titleText
 * @param {string} closeAria
 * @param {() => void} onClose
 * @param {boolean} [isAddedBadge]
 * @param {boolean} [isMyCustomBadge]
 * @param {string} [authorText]
 */
function buildPackSheetHead(
  badgeText,
  titleText,
  closeAria,
  onClose,
  isAddedBadge = false,
  isMyCustomBadge = false,
  authorText = ""
) {
  const head = document.createElement("div");
  head.className = "pack-sheet-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "pack-sheet-title-wrap";
  const badges = document.createElement("div");
  badges.className = "pack-sheet-badges";

  if (isMyCustomBadge) {
    const myBadge = document.createElement("span");
    myBadge.className = "user-pack-my-badge";
    myBadge.textContent = "Моя";
    badges.appendChild(myBadge);
  } else if (authorText) {
    const author = document.createElement("span");
    author.className = "pack-sheet-author";
    author.textContent = authorText;
    badges.appendChild(author);
  }

  const statusBadge = document.createElement("span");
  statusBadge.className = `pack-sheet-price tabnum${isAddedBadge ? " pack-sheet-price--added" : ""}`;
  if (isAddedBadge) statusBadge.appendChild(createUiIcon("check", 11, 2.4));
  const badgeLabel = document.createElement("span");
  badgeLabel.textContent = badgeText;
  statusBadge.appendChild(badgeLabel);
  badges.appendChild(statusBadge);

  const title = document.createElement("h3");
  title.className = "pack-sheet-title";
  title.textContent = titleText;
  titleWrap.append(badges, title);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pose-opt-close";
  closeBtn.setAttribute("aria-label", closeAria);
  closeBtn.appendChild(createUiIcon("x", 15));
  closeBtn.addEventListener("click", onClose);

  head.append(titleWrap, closeBtn);
  return { head, statusBadge };
}

/**
 * Создаёт карточку превью 4:3 для списка поз внутри шторки подборки.
 * @param {import("../core/types.js").PoseReference} pose
 * @param {number} idx
 * @param {(() => void) | null} [onTap]
 * @returns {HTMLElement}
 */
function buildPreviewCard(pose, idx, onTap = null) {
  const card = document.createElement(onTap ? "button" : "div");
  if (onTap) {
    /** @type {HTMLButtonElement} */ (card).type = "button";
    card.className = "pack-preview-card is-tappable";
    card.setAttribute("aria-label", `Снимать с позы №${idx + 1} «${pose.name}»`);
    card.addEventListener("click", onTap);
  } else {
    card.className = "pack-preview-card";
  }
  card.setAttribute("role", "listitem");

  const stage = document.createElement("div");
  stage.className = `pack-preview-stage${pose.photoUrl ? " has-photo" : ""}`;
  if (pose.bg) stage.style.background = pose.bg;

  if (onTap) {
    const idxBadge = document.createElement("span");
    idxBadge.className = "user-pack-pose-idx tabnum";
    idxBadge.setAttribute("aria-hidden", "true");
    idxBadge.textContent = String(idx + 1);
    stage.appendChild(idxBadge);
  }

  stage.appendChild(
    createIdeaCoverMedia({
      src: pose.photoUrl,
      alt: pose.name,
      framing: pose.framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      eager: true
    })
  );

  const meta = document.createElement("div");
  meta.className = "pack-preview-meta";
  const b = document.createElement("b");
  b.textContent = pose.name;
  const span = document.createElement("span");
  span.textContent = pose.framingLabel || (pose.framing ? FRAMING_LABELS[pose.framing] : "");
  meta.append(b, span);

  card.append(stage, meta);
  return card;
}

/**
 * @typedef {Object} IdeasSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(pack: import("../core/ideasTypes.js").IdeaPack) => { ok: boolean, added?: boolean, error?: string }} onAddIdeaPack
 * @property {(pack: import("../core/ideasTypes.js").IdeaPack) => void} onShootIdeaPack
 * @property {(pack: import("../core/ideasTypes.js").UserPack, startPoseId?: string) => void} onShootUserPack
 * @property {(packId: string) => void} onRemoveUserPack
 */

/**
 * Регистрирует нижние шторки `ideaPack` и `userPack` в едином контроллере `BottomSheet`.
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {IdeasSheetDeps} deps
 */
export function registerIdeasSheetViews(bottomSheet, deps) {
  bottomSheet.registerView("ideaPack", (panel, payload, ctx) => {
    const packId = typeof payload?.packId === "string" ? payload.packId : "";
    const pack = IDEA_PACKS.find((item) => item.id === packId);
    if (!pack) {
      ctx.close(false);
      return;
    }

    const isPaid = pack.priceRub !== null;
    let isAdded = getAddedIdeaPackIds(deps.getState().myPacks).has(pack.id);
    const initialBadge = isAdded ? "В Позах" : isPaid ? `${pack.priceRub} ₽` : "Бесплатно";

    const { head, statusBadge } = buildPackSheetHead(
      initialBadge,
      pack.title,
      "Закрыть просмотр подборки",
      () => ctx.close(true),
      isAdded,
      false,
      pack.author
    );

    const desc = document.createElement("p");
    desc.className = "pack-sheet-desc";
    desc.textContent = pack.description;

    const grid = document.createElement("div");
    grid.className = "pack-sheet-grid";
    grid.setAttribute("role", "list");
    grid.setAttribute("aria-label", `Позы подборки «${pack.title}»`);
    pack.poses.forEach((pose, idx) => grid.appendChild(buildPreviewCard(pose, idx, null)));

    const errBox = document.createElement("p");
    errBox.className = "pose-sheet-error";
    errBox.hidden = true;

    const gateNote = document.createElement("p");
    gateNote.className = "pack-sheet-gate-note";
    gateNote.hidden = true;

    const footerWrap = document.createElement("div");
    footerWrap.className = "pack-sheet-actions";

    const renderFooter = () => {
      if (isAdded) {
        const split = document.createElement("div");
        split.className = "pack-sheet-cta-split";

        const addedBtn = document.createElement("button");
        addedBtn.type = "button";
        addedBtn.className = "pack-sheet-added-btn";
        addedBtn.setAttribute("aria-label", "Подборка в Позах — закрыть");
        const addedIc = document.createElement("span");
        addedIc.className = "pack-sheet-added-ic";
        addedIc.setAttribute("aria-hidden", "true");
        addedIc.appendChild(createUiIcon("check", 14, 2.4));
        const addedLabel = document.createElement("span");
        addedLabel.textContent = "В Позах";
        addedBtn.append(addedIc, addedLabel);
        addedBtn.addEventListener("click", () => ctx.close(true));

        const shootBtn = document.createElement("button");
        shootBtn.type = "button";
        shootBtn.className = "btn-pearl pack-sheet-cta pack-sheet-shoot-btn tabnum";
        const shootSpan = document.createElement("span");
        shootSpan.textContent = "Снимать подборку";
        shootBtn.append(createUiIcon("camera", 16, 2), shootSpan);
        shootBtn.addEventListener("click", () => deps.onShootIdeaPack(pack));

        split.append(addedBtn, shootBtn);
        footerWrap.replaceChildren(split);
        return;
      }

      if (isPaid) {
        const payBtn = document.createElement("button");
        payBtn.type = "button";
        payBtn.className = "btn-pearl pack-sheet-cta pack-sheet-pay-btn tabnum";
        const paySpan = document.createElement("span");
        paySpan.textContent = `Открыть подборку · ${pack.priceRub} ₽`;
        payBtn.appendChild(paySpan);
        payBtn.addEventListener("click", () => {
          AudioFX.playTick();
          Haptics.tick();
          errBox.hidden = true;
          gateNote.textContent =
            "Оплата авторских подборок откроется совсем скоро — пока доступны бесплатные подборки.";
          gateNote.hidden = false;
        });
        footerWrap.replaceChildren(payBtn);
        return;
      }

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn-pearl pack-sheet-cta pack-sheet-save-btn tabnum";
      const saveSpan = document.createElement("span");
      saveSpan.textContent = "Добавить в Позы";
      saveBtn.append(createUiIcon("plus", 16, 2.2), saveSpan);
      saveBtn.addEventListener("click", () => {
        errBox.hidden = true;
        gateNote.hidden = true;
        const res = deps.onAddIdeaPack(pack);
        if (!res.ok) {
          errBox.textContent = res.error || "Не удалось сохранить подборку.";
          errBox.hidden = false;
          return;
        }
        isAdded = true;
        statusBadge.className = "pack-sheet-price pack-sheet-price--added tabnum";
        const badgeText = document.createElement("span");
        badgeText.textContent = "В Позах";
        statusBadge.replaceChildren(createUiIcon("check", 11, 2.4), badgeText);
        renderFooter();
      });
      footerWrap.replaceChildren(saveBtn);
    };

    renderFooter();
    panel.append(head, desc, grid, errBox, gateNote, footerWrap);
  });

  bottomSheet.registerView("userPack", (panel, payload, ctx) => {
    const packId = typeof payload?.packId === "string" ? payload.packId : "";
    const pack = deps.getState().myPacks.find((item) => item.id === packId);
    if (!pack) {
      ctx.close(false);
      return;
    }

    const { head } = buildPackSheetHead(
      pluralPoses(pack.poses.length),
      pack.title,
      "Закрыть подборку",
      () => ctx.close(true),
      false,
      pack.source === "custom",
      pack.author || "Подборка Pozy"
    );

    const desc = document.createElement("p");
    desc.className = "pack-sheet-desc";
    desc.textContent = `${pack.framingSummary} · тап по позе откроет камеру сразу с неё`;

    const grid = document.createElement("div");
    grid.className = "pack-sheet-grid user-pack-grid";
    grid.setAttribute("role", "list");
    grid.setAttribute("aria-label", `Позы подборки «${pack.title}»`);
    pack.poses.forEach((pose, idx) =>
      grid.appendChild(buildPreviewCard(pose, idx, () => deps.onShootUserPack(pack, pose.id)))
    );

    const shootBtn = document.createElement("button");
    shootBtn.type = "button";
    shootBtn.className = "btn-pearl pack-sheet-cta pack-sheet-shoot-btn tabnum";
    const shootLabel = document.createElement("span");
    shootLabel.textContent = "Снимать подборку";
    shootBtn.append(createUiIcon("camera", 16, 2), shootLabel);
    shootBtn.addEventListener("click", () => deps.onShootUserPack(pack));

    const secRow = document.createElement("div");
    secRow.className = "user-pack-secondary-actions";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "act-btn act-btn--danger user-pack-sec-btn user-pack-sec-btn--full";
    const rmLabel = document.createElement("span");
    rmLabel.textContent = "Удалить из моих подборок";
    removeBtn.append(createUiIcon("trash", 14), rmLabel);
    removeBtn.addEventListener("click", () => deps.onRemoveUserPack(pack.id));
    secRow.appendChild(removeBtn);

    if (!panel.querySelector(".sheet-handle")) {
      const handle = document.createElement("span");
      handle.className = "sheet-handle";
      handle.setAttribute("aria-hidden", "true");
      panel.insertBefore(handle, panel.firstChild ?? panel.children?.[0] ?? null);
    }
    panel.append(head, desc, grid, shootBtn, secRow);
  });
}
