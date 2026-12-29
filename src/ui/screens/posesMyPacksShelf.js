import { normalizeUiLang, t } from "../../core/i18n.js";
import { getLocalizedPackTitle } from "../../core/i18nCatalogEn.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createPoseRefMedia, preloadPoseMediaImages } from "../poseRefMedia.js";
import { createUiIcon } from "../uiIcons.js";
import {
  buildMyPacksSignature,
  getMyPacksShelfCache,
  resolvePackCover,
  setMyPacksShelfCache
} from "./posesShelfHelpers.js";

/**
 * Рендерит полку «Мои подборки» вверху экрана «Позы», если `myPacks.length > 0`
 * (в режиме фильтра «Все», без «Избранного» и вне режима сборки серии).
 * Мемоизирует DOM по сигнатуре, чтобы тапы по карточкам не вызывали мерцания обложек.
 * @param {HTMLElement} host
 * @param {{
 *   visible: boolean,
 *   myPacks: readonly import("../../core/ideasTypes.js").UserPack[],
 *   lang?: unknown,
 *   onOpenMyPack: (packId: string) => void
 * }} params
 */
export function renderMyPacksShelf(host, params) {
  const { visible, myPacks, onOpenMyPack } = params;
  const lang = normalizeUiLang(params.lang);
  const cached = getMyPacksShelfCache(host);

  if (!visible || myPacks.length === 0) {
    host.hidden = true;
    if (cached?.populated || host.children.length > 0) {
      host.replaceChildren();
    }
    setMyPacksShelfCache(host, { sig: "", populated: false, onOpenMyPack });
    return;
  }

  const resolved = myPacks.map((pack) => ({ pack, ...resolvePackCover(pack) }));
  const sig = buildMyPacksSignature(visible, resolved, lang);
  if (cached && cached.populated && cached.sig === sig && host.children.length > 0) {
    cached.onOpenMyPack = onOpenMyPack;
    host.hidden = false;
    return;
  }

  preloadPoseMediaImages(resolved.map((item) => item.coverUrl).filter(Boolean));
  setMyPacksShelfCache(host, { sig, populated: true, onOpenMyPack });

  host.hidden = false;
  const section = document.createElement("div");
  section.className = "my-packs-section";
  section.setAttribute("aria-label", t("poses.myPacks", lang));

  const head = document.createElement("div");
  head.className = "my-packs-head";

  const title = document.createElement("h2");
  title.className = "my-packs-title";
  title.textContent = t("poses.myPacks", lang);

  const count = document.createElement("span");
  count.className = "my-packs-count tabnum";
  count.textContent = String(myPacks.length);

  head.append(title, count);

  const isSingle = resolved.length === 1;
  const row = document.createElement("div");
  row.className = isSingle ? "my-packs-row my-packs-row--single" : "my-packs-row";
  row.setAttribute("role", "list");

  for (const { pack, coverPose, fallbackPose, coverUrl } of resolved) {
    const packTitleText = getLocalizedPackTitle(pack, lang);
    const countLabel = pluralPoses(pack.poses.length, lang);

    const stack = document.createElement("div");
    stack.className = isSingle ? "my-pack-stack my-pack-stack--single" : "my-pack-stack";
    stack.setAttribute("role", "listitem");

    const card = document.createElement("button");
    card.type = "button";
    card.className = "my-pack-card glass opal";
    card.dataset.packId = pack.id;
    card.setAttribute(
      "aria-label",
      t("poses.openPackAria", lang, { title: packTitleText, count: countLabel })
    );
    card.addEventListener("click", () => {
      getMyPacksShelfCache(host)?.onOpenMyPack(pack.id);
    });

    const stage = document.createElement("div");
    stage.className = `my-pack-stage${coverUrl ? " has-photo" : ""}`;
    stage.style.background = pack.accentBg;

    if (pack.source === "custom") {
      const badge = document.createElement("span");
      badge.className = "my-pack-badge";
      badge.textContent = t("common.mine", lang);
      stage.appendChild(badge);
    }

    stage.appendChild(
      createPoseRefMedia({
        src: coverUrl,
        alt: packTitleText,
        framing: fallbackPose?.framing || coverPose?.framing,
        photoPosition:
          pack.photoPosition || fallbackPose?.photoPosition || coverPose?.photoPosition,
        landmarks: coverPose?.landmarks?.length ? coverPose.landmarks : fallbackPose?.landmarks,
        eager: true,
        instantFallback: true
      })
    );

    const meta = document.createElement("div");
    meta.className = "my-pack-meta";
    const packTitle = document.createElement("span");
    packTitle.className = "my-pack-title";
    packTitle.textContent = packTitleText;
    const packSub = document.createElement("span");
    packSub.className = "my-pack-sub tabnum";
    packSub.textContent = countLabel;
    meta.append(packTitle, packSub);

    card.append(stage, meta);
    if (isSingle) {
      const chevron = document.createElement("span");
      chevron.className = "my-pack-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.appendChild(createUiIcon("next", 16, 2));
      card.appendChild(chevron);
    }
    stack.appendChild(card);
    row.appendChild(stack);
  }

  section.append(head, row);
  host.replaceChildren(section);
}

/**
 * Идемпотентный контроллер краевой маски ленты `.my-packs-row` внутри `host`.
 * Корректно перепривязывается на `init -> cleanup -> re-enter` даже при cache-hit полки.
 * @param {HTMLElement} host
 * @returns {{ sync: () => void, destroy: () => void }}
 */
export function bindMyPacksRowFade(host) {
  /** @type {HTMLElement | null} */
  let boundRow = null;
  /** @type {ResizeObserver | null} */
  let ro = null;

  function applyClasses() {
    if (!boundRow) return;
    const sw = boundRow.scrollWidth || 0;
    const cw = boundRow.clientWidth || 0;
    if (cw <= 0 || sw <= cw + 2) {
      boundRow.classList.add("is-fade-none");
      boundRow.classList.remove("is-fade-left", "is-fade-both");
      return;
    }
    const maxScroll = sw - cw;
    const sl = boundRow.scrollLeft || 0;
    const atLeft = sl <= 2;
    const atRight = sl >= maxScroll - 2;
    boundRow.classList.remove("is-fade-none");
    boundRow.classList.toggle("is-fade-left", !atLeft && atRight);
    boundRow.classList.toggle("is-fade-both", !atLeft && !atRight);
  }

  function detach() {
    if (boundRow) {
      boundRow.removeEventListener("scroll", applyClasses);
      boundRow = null;
    }
    if (ro) {
      ro.disconnect();
      ro = null;
    }
  }

  function sync() {
    const row = /** @type {HTMLElement | null} */ (host.querySelector(".my-packs-row"));
    if (!row || row.classList.contains("my-packs-row--single")) {
      detach();
      return;
    }
    if (row !== boundRow) {
      detach();
      boundRow = row;
      boundRow.addEventListener("scroll", applyClasses, { passive: true });
      if (typeof ResizeObserver === "function") {
        ro = new ResizeObserver(applyClasses);
        ro.observe(boundRow);
      }
    }
    applyClasses();
  }

  return { sync, destroy: detach };
}
