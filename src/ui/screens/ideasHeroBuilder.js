import { normalizeUiLang, t } from "../../core/i18n.js";
import {
  getLocalizedHeroBadge,
  getLocalizedPackFramingSummary,
  getLocalizedPackTeaser,
  getLocalizedPackTitle
} from "../../core/i18nCatalogEn.js";
import {
  IDEA_CONDITIONS,
  getConditionLabel,
  pickCardConditionBadge
} from "../../core/ideasConditions.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createConditionIcon } from "../ideasConditionIcons.js";
import { createPoseRefMedia } from "../poseRefMedia.js";
import { isIdeaImageLoaded, markIdeaImageLoaded, removeDomNode } from "./ideasMediaHelper.js";

/**
 * Создаёт мгновенный силуэт-фолбэк для правой 3:4 пластины Hero.
 * @param {readonly import("../../core/types.js").JointPoint[] | undefined} landmarks
 * @returns {HTMLSpanElement}
 */
function buildHeroFallback(landmarks) {
  const wrap = document.createElement("span");
  wrap.className = "idea-cover-fallback ideas-hero-fallback";
  wrap.setAttribute("aria-hidden", "true");
  wrap.appendChild(createPoseRefMedia({ src: "", alt: "", landmarks }));
  return wrap;
}

/**
 * Строит асимметричную редакционную Hero-карточку («Выбор Pozy»)
 * в стиле Obsidian Opal Liquid Glass с чистым 3:4 фото справа (0 текста поверх кадра).
 * @param {import("../../core/ideasTypes.js").IdeaPack} heroPack
 * @param {boolean} isAdded
 * @param {{
 *   lang?: unknown,
 *   onOpenPack: (packId: string) => void,
 *   onQuickAddPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => { ok?: boolean } | void,
 *   onShootPack: (pack: import("../../core/ideasTypes.js").IdeaPack) => void
 * }} handlers
 * @returns {HTMLElement}
 */
export function buildHeroCard(heroPack, isAdded, handlers) {
  const lang = normalizeUiLang(handlers.lang);
  const packTitle = getLocalizedPackTitle(heroPack, lang);
  const coverUrl = heroPack.coverPhotoUrl || heroPack.poses[0]?.photoUrl || "";
  const article = document.createElement("article");
  article.className = `ideas-hero opal${coverUrl ? " has-photo" : ""}`;
  article.setAttribute("role", "button");
  article.tabIndex = 0;
  article.setAttribute("aria-label", t("ideas.openPack", lang, { title: packTitle }));

  const openHero = () => handlers.onOpenPack(heroPack.id);
  /** @param {EventTarget | null} target */
  const isHeroActionTarget = (target) => {
    const el = /** @type {Element | null} */ (target);
    return Boolean(el?.closest?.(".ideas-hero-actions") || el?.closest?.(".ideas-hero-cta"));
  };
  article.addEventListener("click", (e) => {
    if (isHeroActionTarget(e.target)) return;
    openHero();
  });
  article.addEventListener("keydown", (e) => {
    if (isHeroActionTarget(e.target)) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openHero();
    }
  });

  const copy = document.createElement("div");
  copy.className = "ideas-hero-copy";

  const badges = document.createElement("div");
  badges.className = "ideas-hero-badges";

  const kicker = document.createElement("span");
  kicker.className = "ideas-hero-kicker";
  kicker.textContent = getLocalizedHeroBadge(heroPack, lang) || t("ideas.heroBadge", lang);
  badges.appendChild(kicker);

  const title = document.createElement("h2");
  title.className = "ideas-hero-title";
  title.textContent = packTitle;

  const meta = document.createElement("p");
  meta.className = "ideas-hero-meta tabnum";
  const countSpan = document.createElement("span");
  countSpan.textContent = pluralPoses(heroPack.poseCount, lang);
  meta.appendChild(countSpan);

  const badgeId = pickCardConditionBadge(heroPack.conditions || [], { insideHomeShelf: false });
  const condMeta = badgeId ? IDEA_CONDITIONS[badgeId] : null;
  if (condMeta) {
    const condInline = document.createElement("span");
    condInline.className = "ideas-hero-cond";
    const condText = document.createElement("span");
    condText.textContent = getConditionLabel(badgeId, lang, true);
    condInline.append(createConditionIcon(condMeta.icon, 12), condText);
    meta.appendChild(condInline);
  } else if (heroPack.framingSummary) {
    const framingInline = document.createElement("span");
    framingInline.className = "ideas-hero-cond";
    framingInline.textContent = getLocalizedPackFramingSummary(heroPack, lang);
    meta.appendChild(framingInline);
  }

  const teaserText = getLocalizedPackTeaser(heroPack, lang);
  /** @type {HTMLParagraphElement | null} */
  let teaser = null;
  if (teaserText) {
    teaser = document.createElement("p");
    teaser.className = "ideas-hero-teaser";
    teaser.textContent = teaserText;
  }

  let added = isAdded;
  const actionsWrap = document.createElement("div");
  actionsWrap.className = "ideas-hero-actions";

  const shootCta = document.createElement("button");
  shootCta.type = "button";
  shootCta.className = "ideas-hero-shoot-cta";
  shootCta.textContent = t("ideas.shoot", lang);
  shootCta.setAttribute("aria-label", t("ideas.shootPackAria", lang, { title: packTitle }));
  shootCta.addEventListener("pointerdown", (e) => e.stopPropagation());
  shootCta.addEventListener("keydown", (e) => e.stopPropagation());
  shootCta.addEventListener("click", (e) => {
    e.stopPropagation();
    handlers.onShootPack(heroPack);
  });

  const cta = document.createElement("button");
  cta.type = "button";
  const ctaLabel = document.createElement("span");
  cta.appendChild(ctaLabel);
  const syncCta = () => {
    cta.className = `ideas-hero-cta${added ? " is-added" : ""}`;
    cta.setAttribute("aria-pressed", String(added));
    ctaLabel.textContent = t(added ? "ideas.inPosesCheck" : "ideas.addPosesPlus", lang);
  };
  syncCta();

  cta.addEventListener("pointerdown", (e) => e.stopPropagation());
  cta.addEventListener("keydown", (e) => e.stopPropagation());
  cta.addEventListener("click", (e) => {
    e.stopPropagation();
    if (added) {
      handlers.onShootPack(heroPack);
      return;
    }
    const res = handlers.onQuickAddPack(heroPack);
    if (res && res.ok === false) return;
    added = true;
    syncCta();
  });

  actionsWrap.append(shootCta, cta);
  if (teaser) {
    copy.append(badges, title, meta, teaser, actionsWrap);
  } else {
    copy.append(badges, title, meta, actionsWrap);
  }

  const media = document.createElement("div");
  media.className = "ideas-hero-media";

  if (coverUrl) {
    const img = document.createElement("img");
    img.className = "ideas-hero-photo";
    img.src = coverUrl;
    img.alt = packTitle;
    img.loading = "eager";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    const pos = heroPack.photoPosition || heroPack.poses[0]?.photoPosition || "50% 20%";
    img.style.objectPosition = pos;

    const alreadyLoaded = isIdeaImageLoaded(coverUrl) || (img.complete && img.naturalWidth > 0);
    /** @type {HTMLSpanElement | null} */
    let fallbackWrap = null;
    if (alreadyLoaded) {
      markIdeaImageLoaded(coverUrl);
      img.classList.add("is-loaded");
    } else {
      fallbackWrap = buildHeroFallback(heroPack.poses[0]?.landmarks);
      media.appendChild(fallbackWrap);
      img.classList.add("is-loading");
      img.addEventListener("load", () => {
        markIdeaImageLoaded(coverUrl);
        img.classList.remove("is-loading");
        img.classList.add("is-loaded");
        removeDomNode(fallbackWrap);
        fallbackWrap = null;
      });
    }
    img.addEventListener("error", () => {
      article.classList.remove("has-photo");
      removeDomNode(img);
      if (!fallbackWrap) {
        fallbackWrap = buildHeroFallback(heroPack.poses[0]?.landmarks);
        media.appendChild(fallbackWrap);
      }
    });
    media.appendChild(img);
  } else {
    media.appendChild(buildHeroFallback(heroPack.poses[0]?.landmarks));
  }

  article.append(copy, media);
  return article;
}
