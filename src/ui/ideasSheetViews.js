import { FRAMING_LABELS } from "../core/constants.js";
import { IDEA_PACKS } from "../core/ideaPacksData.js";
import { getAddedIdeaPackIds } from "../core/ideasScreenLogic.js";
import { pluralPoses } from "../core/poseCatalogLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { resolvePosePhotoSrc } from "./poseRefMedia.js";
import { createIdeaCoverMedia } from "./screens/ideasMediaHelper.js";
import { createUiIcon } from "./uiIcons.js";

const PAID_GATE_MSG =
  "Оплата авторских подборок откроется совсем скоро — пока доступны бесплатные подборки.";

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [cls]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
function mk(tag, cls = "", text = "") {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  if (tag === "button") /** @type {HTMLButtonElement} */ (el).type = "button";
  return el;
}

/** @returns {HTMLParagraphElement} */
function createSheetErrorBox() {
  const el = mk("p", "pose-sheet-error");
  el.setAttribute("role", "alert");
  el.hidden = true;
  return el;
}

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
  const head = mk("div", "pack-sheet-head");
  const titleWrap = mk("div", "pack-sheet-title-wrap");
  const badges = mk("div", "pack-sheet-badges");

  if (isMyCustomBadge) badges.appendChild(mk("span", "user-pack-my-badge", "Моя"));
  else if (authorText) badges.appendChild(mk("span", "pack-sheet-author", authorText));

  const statusBadge = mk(
    "span",
    `pack-sheet-price tabnum${isAddedBadge ? " pack-sheet-price--added" : ""}`
  );
  if (isAddedBadge) statusBadge.appendChild(createUiIcon("check", 11, 2.4));
  statusBadge.appendChild(mk("span", "", badgeText));
  badges.appendChild(statusBadge);

  titleWrap.append(badges, mk("h3", "pack-sheet-title", titleText));

  const closeBtn = mk("button", "pose-opt-close");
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
  const card = mk(
    onTap ? "button" : "div",
    onTap ? "pack-preview-card is-tappable" : "pack-preview-card"
  );
  if (onTap) {
    card.setAttribute("aria-label", `Снимать с позы №${idx + 1} «${pose.name}»`);
    card.addEventListener("click", onTap);
  }
  card.setAttribute("role", "listitem");

  const photoSrc = resolvePosePhotoSrc(pose);
  const stage = mk("div", `pack-preview-stage${photoSrc ? " has-photo" : ""}`);
  if (pose.bg) stage.style.background = pose.bg;

  if (onTap) {
    const idxBadge = mk("span", "user-pack-pose-idx tabnum", String(idx + 1));
    idxBadge.setAttribute("aria-hidden", "true");
    stage.appendChild(idxBadge);
  }

  stage.appendChild(
    createIdeaCoverMedia({
      src: photoSrc,
      alt: pose.name,
      framing: pose.framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      eager: true
    })
  );

  const meta = mk("div", "pack-preview-meta");
  const framingText = pose.framingLabel || (pose.framing ? FRAMING_LABELS[pose.framing] : "");
  meta.append(mk("b", "", pose.name), mk("span", "", framingText));

  card.append(stage, meta);
  return card;
}

/**
 * @typedef {Object} IdeasSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(pack: import("../core/ideasTypes.js").IdeaPack) => { ok: boolean, added?: boolean, error?: string }} onAddIdeaPack
 * @property {(pack: import("../core/ideasTypes.js").IdeaPack) => void | { ok: boolean, error?: string, reason?: string }} onShootIdeaPack
 * @property {(pack: import("../core/ideasTypes.js").UserPack, startPoseId?: string) => void} onShootUserPack
 * @property {(packId: string) => void | { ok: boolean, error?: string }} onRemoveUserPack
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

    const desc = mk("p", "pack-sheet-desc", pack.description);
    const grid = mk("div", "pack-sheet-grid");
    grid.setAttribute("role", "list");
    grid.setAttribute("aria-label", `Позы подборки «${pack.title}»`);
    pack.poses.forEach((pose, idx) => grid.appendChild(buildPreviewCard(pose, idx, null)));

    const errBox = createSheetErrorBox();
    const gateNote = mk("p", "pack-sheet-gate-note");
    gateNote.hidden = true;
    const footerWrap = mk("div", "pack-sheet-actions");

    const renderFooter = () => {
      if (isAdded) {
        const split = mk("div", "pack-sheet-cta-split");
        const addedBtn = mk("button", "pack-sheet-added-btn");
        addedBtn.setAttribute("aria-label", "Подборка в Позах — закрыть");
        const addedIc = mk("span", "pack-sheet-added-ic");
        addedIc.setAttribute("aria-hidden", "true");
        addedIc.appendChild(createUiIcon("check", 14, 2.4));
        addedBtn.append(addedIc, mk("span", "", "В Позах"));
        addedBtn.addEventListener("click", () => ctx.close(true));

        const shootBtn = mk("button", "btn-pearl pack-sheet-cta pack-sheet-shoot-btn tabnum");
        shootBtn.append(createUiIcon("camera", 16, 2), mk("span", "", "Снимать подборку"));
        shootBtn.addEventListener("click", () => {
          errBox.hidden = true;
          gateNote.hidden = true;
          const res = deps.onShootIdeaPack(pack);
          if (!res || res.ok) return;
          const target = res.reason === "paid" ? gateNote : errBox;
          target.textContent =
            res.error || (res.reason === "paid" ? PAID_GATE_MSG : "Не удалось запустить подборку.");
          target.hidden = false;
        });

        split.append(addedBtn, shootBtn);
        footerWrap.replaceChildren(split);
        return;
      }

      if (isPaid) {
        const payBtn = mk("button", "btn-pearl pack-sheet-cta pack-sheet-pay-btn tabnum");
        payBtn.appendChild(mk("span", "", `Открыть подборку · ${pack.priceRub} ₽`));
        payBtn.addEventListener("click", () => {
          AudioFX.playTick();
          Haptics.tick();
          errBox.hidden = true;
          gateNote.textContent = PAID_GATE_MSG;
          gateNote.hidden = false;
        });
        footerWrap.replaceChildren(payBtn);
        return;
      }

      const saveBtn = mk("button", "btn-pearl pack-sheet-cta pack-sheet-save-btn tabnum");
      saveBtn.append(createUiIcon("plus", 16, 2.2), mk("span", "", "Добавить в Позы"));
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
        statusBadge.replaceChildren(createUiIcon("check", 11, 2.4), mk("span", "", "В Позах"));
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

    const desc = mk(
      "p",
      "pack-sheet-desc",
      `${pack.framingSummary} — тап по позе откроет камеру сразу с неё`
    );
    const grid = mk("div", "pack-sheet-grid user-pack-grid");
    grid.setAttribute("role", "list");
    grid.setAttribute("aria-label", `Позы подборки «${pack.title}»`);
    pack.poses.forEach((pose, idx) =>
      grid.appendChild(buildPreviewCard(pose, idx, () => deps.onShootUserPack(pack, pose.id)))
    );

    const errBox = createSheetErrorBox();
    const shootBtn = mk(
      "button",
      "btn-pearl pack-sheet-cta user-pack-shoot-cta tabnum",
      `Снимать всю подборку (${pack.poses.length}) →`
    );
    shootBtn.addEventListener("click", () => deps.onShootUserPack(pack));

    const secRow = mk("div", "user-pack-secondary-actions");
    const removeBtn = mk(
      "button",
      "act-btn act-btn--danger user-pack-sec-btn user-pack-sec-btn--full"
    );
    removeBtn.append(createUiIcon("trash", 14), mk("span", "", "Удалить из моих подборок"));
    removeBtn.addEventListener("click", () => {
      errBox.hidden = true;
      const res = deps.onRemoveUserPack(pack.id);
      if (res && !res.ok) {
        errBox.textContent = res.error || "Не удалось удалить подборку.";
        errBox.hidden = false;
      }
    });
    secRow.appendChild(removeBtn);

    if (!panel.querySelector(".sheet-handle")) {
      const handle = mk("span", "sheet-handle");
      handle.setAttribute("aria-hidden", "true");
      panel.insertBefore(handle, panel.firstChild ?? panel.children?.[0] ?? null);
    }
    panel.append(head, desc, grid, errBox, shootBtn, secRow);
  });
}
