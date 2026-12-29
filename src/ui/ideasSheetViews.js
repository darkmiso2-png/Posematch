import { normalizeUiLang, t } from "../core/i18n.js";
import {
  getLocalizedFramingLabel,
  getLocalizedPackFramingSummary,
  getLocalizedPackTitle,
  getLocalizedPoseName
} from "../core/i18nCatalogEn.js";
import { pluralPoses } from "../core/poseCatalogLogic.js";
import { renderIdeaPackSheet } from "./ideasPackSheetView.js";
import { renderIdeaPoseDetailSheet } from "./ideasPoseDetailView.js";
import { renderIdeaSurpriseSheet } from "./ideasSurpriseSheetView.js";
import { resolvePosePhotoSrc } from "./poseRefMedia.js";
import { createIdeaCoverMedia } from "./screens/ideasMediaHelper.js";
import { createUiIcon } from "./uiIcons.js";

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
 * @param {import("../core/types.js").UiLang} [lang]
 */
function buildPackSheetHead(
  badgeText,
  titleText,
  closeAria,
  onClose,
  isAddedBadge = false,
  isMyCustomBadge = false,
  authorText = "",
  lang = "RU"
) {
  const head = mk("div", "pack-sheet-head");
  const titleWrap = mk("div", "pack-sheet-title-wrap");
  const badges = mk("div", "pack-sheet-badges");

  if (isMyCustomBadge) badges.appendChild(mk("span", "user-pack-my-badge", t("common.mine", lang)));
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
 * Создаёт карточку превью 4:3 для списка поз внутри шторки пользовательской подборки `userPack`.
 * @param {import("../core/types.js").PoseReference} pose
 * @param {number} idx
 * @param {(() => void) | null} [onTap]
 * @param {import("../core/types.js").UiLang} [lang]
 * @returns {HTMLElement}
 */
function buildPreviewCard(pose, idx, onTap = null, lang = "RU") {
  const poseName = getLocalizedPoseName(pose, lang) || pose.name;
  const card = mk(
    onTap ? "button" : "div",
    onTap ? "pack-preview-card is-tappable" : "pack-preview-card"
  );
  if (onTap) {
    card.setAttribute("aria-label", t("ideas.shootFromPose", lang, { n: idx + 1, name: poseName }));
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
      alt: poseName,
      framing: pose.framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      eager: true
    })
  );

  const meta = mk("div", "pack-preview-meta");
  const framingText =
    lang === "EN" && pose.framing
      ? getLocalizedFramingLabel(pose.framing, "EN")
      : pose.framingLabel || (pose.framing ? getLocalizedFramingLabel(pose.framing, lang) : "");
  meta.append(mk("b", "", poseName), mk("span", "", framingText));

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
 * @property {(poseId: string) => { ok: boolean, added: boolean, ids: string[] }} [onAddIdeaSetPose]
 * @property {(poseId: string) => { ok: boolean, removed: boolean, ids: string[] }} [onRemoveIdeaSetPose]
 * @property {(poseId: string) => { ok: boolean, inSet: boolean, ids: string[] }} [onToggleIdeaSetPose]
 * @property {(pose: import("../core/types.js").PoseReference) => void | { ok: boolean, error?: string }} [onShootSinglePose]
 * @property {(poseIds: readonly string[]) => void | { ok: boolean, error?: string }} [onShootIdeaSet]
 * @property {(poseIds: readonly string[]) => { ok: boolean, pack?: import("../core/ideasTypes.js").UserPack, error?: string }} [onSaveIdeaSet]
 * @property {(pose: import("../core/types.js").PoseReference) => void} [onSetActiveReference]
 */

/**
 * Регистрирует нижние шторки `ideaPack`, `ideaPoseDetail`, `ideaSurprise` и `userPack` в `BottomSheet`.
 * @param {{
 *   registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void,
 *   open?: (kind: string, payload?: Record<string, unknown>) => boolean
 * }} bottomSheet
 * @param {IdeasSheetDeps} deps
 */
export function registerIdeasSheetViews(bottomSheet, deps) {
  /**
   * @param {string} kind
   * @param {Record<string, unknown>} [nextPayload]
   * @returns {boolean}
   */
  const navigateSheet = (kind, nextPayload = {}) => Boolean(bottomSheet.open?.(kind, nextPayload));

  bottomSheet.registerView("ideaPack", (panel, payload, ctx) => {
    renderIdeaPackSheet(panel, payload, ctx, deps, navigateSheet);
  });

  bottomSheet.registerView("ideaPoseDetail", (panel, payload, ctx) => {
    renderIdeaPoseDetailSheet(panel, payload, ctx, deps, navigateSheet);
  });

  bottomSheet.registerView("ideaSurprise", (panel, payload, ctx) => {
    renderIdeaSurpriseSheet(panel, payload, ctx, deps, navigateSheet);
  });

  bottomSheet.registerView("userPack", (panel, payload, ctx) => {
    const packId = typeof payload?.packId === "string" ? payload.packId : "";
    const pack = deps.getState().myPacks.find((item) => item.id === packId);
    if (!pack) {
      ctx.close(false);
      return;
    }

    const lang = normalizeUiLang(ctx.uiLang || deps.getState().settings?.lang);
    const packTitle = getLocalizedPackTitle(pack, lang);
    const summary = getLocalizedPackFramingSummary(pack, lang);
    const authorLabel =
      lang === "EN" && pack.source === "idea"
        ? t("ideas.pozyPack", lang)
        : pack.author || t("ideas.pozyPack", lang);

    panel.classList.add("sheet--v13");
    const top = mk("div", "pack-sheet-top");
    const { head } = buildPackSheetHead(
      pluralPoses(pack.poses.length, lang),
      packTitle,
      t("ideas.closeUserPack", lang),
      () => ctx.close(true),
      false,
      pack.source === "custom",
      authorLabel,
      lang
    );
    top.appendChild(head);

    const scroll = mk("div", "pack-sheet-scroll");
    const syncScroll = () => top.classList.toggle("is-scrolled", scroll.scrollTop > 4);
    scroll.addEventListener("scroll", syncScroll, { passive: true });
    ctx.registerCleanup?.(() => scroll.removeEventListener("scroll", syncScroll));

    const desc = mk("p", "pack-sheet-desc", t("ideas.userPackSub", lang, { summary }));
    const grid = mk("div", "pack-sheet-grid user-pack-grid");
    grid.setAttribute("role", "list");
    grid.setAttribute("aria-label", t("ideas.packPosesAria", lang, { title: packTitle }));
    pack.poses.forEach((pose, idx) =>
      grid.appendChild(buildPreviewCard(pose, idx, () => deps.onShootUserPack(pack, pose.id), lang))
    );
    scroll.append(desc, grid);

    const footer = mk("div", "pack-sheet-footer");
    const errBox = createSheetErrorBox();
    const shootBtn = mk(
      "button",
      "btn-pearl pack-sheet-cta user-pack-shoot-cta tabnum",
      t("ideas.shootAllPack", lang, { n: pack.poses.length })
    );
    shootBtn.addEventListener("click", () => deps.onShootUserPack(pack));

    const secRow = mk("div", "user-pack-secondary-actions");
    const removeBtn = mk(
      "button",
      "act-btn act-btn--danger user-pack-sec-btn user-pack-sec-btn--full"
    );
    removeBtn.append(createUiIcon("trash", 14), mk("span", "", t("ideas.removePack", lang)));
    removeBtn.addEventListener("click", () => {
      errBox.hidden = true;
      const res = deps.onRemoveUserPack(pack.id);
      if (res && !res.ok) {
        errBox.textContent = res.error || t("ideas.removePackErr", lang);
        errBox.hidden = false;
      }
    });
    secRow.appendChild(removeBtn);
    footer.append(errBox, shootBtn, secRow);

    if (!panel.querySelector(".sheet-handle")) {
      const handle = mk("span", "sheet-handle");
      handle.setAttribute("aria-hidden", "true");
      panel.insertBefore(handle, panel.firstChild ?? panel.children?.[0] ?? null);
    }
    panel.append(top, scroll, footer);
  });
}
