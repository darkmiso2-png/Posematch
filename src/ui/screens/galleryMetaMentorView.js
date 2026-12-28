import {
  BREAKDOWN_HIDE_SCORE_THRESHOLD,
  getBreakdownReasonText,
  MAX_BREAKDOWN_REASONS,
  shouldShowShotBreakdown
} from "../../core/shotBreakdownLogic.js";
import { createSquircleMascot } from "../squircleMascot.js";

/** @typedef {"score" | "best" | "unrecognized"} GalleryMentorTipKind */

const MENTOR_WINK_MS = 650;

/**
 * Управляет мини-сквирклом Pozy внутри слота (подмигивание `wink -> baseExpr` + чистый `destroy()`).
 * @param {HTMLElement} slotEl
 * @param {import("../squircleMascot.js").PozyExpression} [baseExpr]
 */
export function createGalleryMiniMascot(slotEl, baseExpr = "happy") {
  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let mascot = null;
  /** @type {number | null} */
  let winkTimerId = null;

  const clearWink = () => {
    if (winkTimerId !== null) {
      window.clearTimeout(winkTimerId);
      winkTimerId = null;
    }
  };
  const ensure = () => {
    mascot ||= createSquircleMascot({
      size: "mini",
      interactive: false,
      active: false,
      fixedExpression: baseExpr
    });
    if (slotEl.children[0] !== mascot.el) slotEl.replaceChildren(mascot.el);
    return mascot;
  };
  /** @param {import("../squircleMascot.js").PozyExpression} expr */
  const show = (expr) => {
    const m = ensure();
    m.update({ fixedExpression: expr });
    clearWink();
    if (expr === "wink") {
      winkTimerId = window.setTimeout(() => {
        winkTimerId = null;
        mascot?.update({ fixedExpression: baseExpr });
      }, MENTOR_WINK_MS);
    }
    return m;
  };
  const reset = () => {
    clearWink();
    mascot?.update({ fixedExpression: baseExpr });
  };
  const destroy = () => {
    clearWink();
    mascot?.destroy();
    mascot = null;
    slotEl.replaceChildren();
  };
  return { ensure, show, reset, destroy };
}

/**
 * Монтирует пустое состояние Галереи со сквирклом Pozy (строго на «ты»)
 * и возвращает `destroy()` для гарантированной очистки таймеров при уходе с экрана.
 * @param {HTMLElement} emptyBox
 * @param {() => void} onOpenCamera
 * @returns {{ destroy: () => void }}
 */
export function mountGalleryEmptyState(emptyBox, onOpenCamera) {
  const mascot = createSquircleMascot({
    size: "sm",
    active: true,
    enableMicroEmotions: true,
    fixedExpression: "idle"
  });
  const text = document.createElement("p");
  text.className = "gal-empty-text";
  text.textContent = "Здесь появятся твои снимки";
  const sub = document.createElement("p");
  sub.className = "gal-empty-sub";
  sub.textContent =
    "Снимки хранятся в памяти этой сессии — скачай или отправь нужные кадры до перезагрузки";
  const btnCamera = document.createElement("button");
  btnCamera.id = "gal-empty-camera";
  btnCamera.className = "btn-pearl btn-pearl--pill gal-empty-btn";
  btnCamera.type = "button";
  btnCamera.textContent = "Перейти в камеру";
  btnCamera.addEventListener("click", onOpenCamera);
  emptyBox.replaceChildren(mascot.el, text, sub, btnCamera);
  return { destroy: () => mascot.destroy() };
}

/**
 * Обновляет строку метаданных кадра (название/статус, кликабельный `%`, `★ Лучший кадр серии` и детали).
 * @param {{ metaTitle: HTMLElement, metaScore: HTMLButtonElement, metaDetails: HTMLElement, metaBestInline?: HTMLButtonElement }} dom
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {string} detailsLabel
 * @param {import("../../core/galleryBurstLogic.js").ShotBurstMeta | null} [burstMeta]
 */
export function syncGalleryMetaRow(dom, view, detailsLabel, burstMeta = null) {
  dom.metaTitle.textContent = view.title;
  if (view.showScore) {
    dom.metaScore.hidden = false;
    dom.metaScore.disabled = false;
    dom.metaScore.textContent =
      view.canXray && view.tier !== "lock" ? `${view.score}% ›` : `${view.score}%`;
    dom.metaScore.dataset.tier = view.tier;
    dom.metaScore.dataset.xrayTier = view.tier;
    dom.metaScore.classList.remove("is-muted");
    dom.metaScore.setAttribute(
      "aria-label",
      view.canXray
        ? `Точность ${view.score}% — нажми для разбора Пози`
        : `Точность ${view.score}% — пояснение Пози`
    );
  } else if (view.isUnrecognized) {
    dom.metaScore.hidden = false;
    dom.metaScore.disabled = false;
    dom.metaScore.textContent = "0%";
    delete dom.metaScore.dataset.tier;
    delete dom.metaScore.dataset.xrayTier;
    dom.metaScore.classList.add("is-muted");
    dom.metaScore.setAttribute("aria-label", "0% — почему поза не распознана");
  } else {
    dom.metaScore.hidden = true;
    dom.metaScore.textContent = "";
    delete dom.metaScore.dataset.tier;
    delete dom.metaScore.dataset.xrayTier;
    dom.metaScore.classList.remove("is-muted");
  }

  if (burstMeta?.inGroup) {
    if (dom.metaBestInline) {
      dom.metaBestInline.hidden = !(burstMeta.isBest && !view.isUnrecognized);
      dom.metaBestInline.setAttribute("aria-label", "Лучший кадр серии — почему Пози выбрал его");
    }
    dom.metaDetails.textContent = burstMeta.labelText;
    return;
  }
  if (dom.metaBestInline) dom.metaBestInline.hidden = true;
  dom.metaDetails.textContent = burstMeta?.wasCollapsedSingle
    ? detailsLabel
      ? `${burstMeta.labelText}, ${detailsLabel}`
      : burstMeta.labelText
    : detailsLabel;
}

/**
 * Формирует тёплое 1-тап объяснение Пози на «ты» для `%`, `★ Лучший кадр серии` и `Поза не распознана`.
 * @param {GalleryMentorTipKind} kind
 * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
 * @param {import("../../core/types.js").CapturedShot | null} shot
 * @returns {{ text: string, expression: import("../squircleMascot.js").PozyExpression }}
 */
function buildGalleryMentorTipCopy(kind, view, shot) {
  if (kind === "best") {
    return {
      text:
        view.score > 0
          ? `Выбрал этот кадр: глаза открыты, лучшая резкость и ${view.score}% совпадения с позой`
          : "Выбрал этот кадр: лучшая резкость и самый чистый момент в серии",
      expression: "wink"
    };
  }
  if (kind === "unrecognized") {
    return {
      text: "Не смог разглядеть фигуру — мало света или часть тела вышла за край. Сравни с эталоном или сделай ещё дубль",
      expression: "puzzled"
    };
  }
  if (view.status === "deleted") {
    return {
      text: `Поза удалена из каталога, но точность кадра ${view.score}% сохранилась — можешь переснять свободно`,
      expression: "wink"
    };
  }
  if (view.score >= BREAKDOWN_HIDE_SCORE_THRESHOLD) {
    return {
      text: `Почти 100% (${view.score}%) — поза поймана идеально, даже править ничего не нужно`,
      expression: "wink"
    };
  }
  if (shouldShowShotBreakdown(shot)) {
    return {
      text: `Совпадение ${view.score}% — нажимай на светящиеся точки или советы внизу, покажу, что подправить`,
      expression: "wink"
    };
  }
  if (view.score >= 85) {
    return {
      text: `Отличное попадание (${view.score}%) — силуэт и пропорции почти один в один с эталоном`,
      expression: "wink"
    };
  }
  return {
    text: `Точность ${view.score}% — сравни кадр с эталоном 50/50 или попробуй сделать ещё дубль`,
    expression: "wink"
  };
}

/**
 * Синхронизирует 1-строчную Clear Glass полосу-шёпот `.gal-xray-whisper` над `Эталон | Разбор`.
 * @param {{ xrayWhisper: HTMLElement, xrayWhisperPozy: HTMLElement, xrayWhisperText: HTMLElement, xrayWhisperStep: HTMLElement, xrayWhisperStepCount: HTMLElement }} dom
 * @param {{ shot: import("../../core/types.js").CapturedShot | null, visible: boolean, focusedIdx: number, mascot?: { el: HTMLElement } | null, lang?: import("../../core/types.js").UiLang }} params
 * @returns {boolean}
 */
export function syncGalleryXrayWhisper(dom, params) {
  const { shot, visible, focusedIdx, mascot = null, lang = "RU" } = params;
  const reasons =
    visible && shouldShowShotBreakdown(shot)
      ? (shot?.breakdown?.reasons || []).slice(0, MAX_BREAKDOWN_REASONS)
      : [];
  if (reasons.length === 0) {
    dom.xrayWhisper.hidden = true;
    dom.xrayWhisperText.textContent = "";
    dom.xrayWhisperStep.hidden = true;
    dom.xrayWhisperStepCount.textContent = "";
    delete dom.xrayWhisper.dataset.reasonIdx;
    delete dom.xrayWhisper.dataset.reasonCount;
    return false;
  }
  const safeIdx = focusedIdx >= 0 && focusedIdx < reasons.length ? focusedIdx : 0;
  const tipText = getBreakdownReasonText(reasons[safeIdx].reasonId, lang);
  dom.xrayWhisper.hidden = false;
  dom.xrayWhisper.dataset.reasonIdx = String(safeIdx);
  dom.xrayWhisper.dataset.reasonCount = String(reasons.length);
  if (mascot?.el && dom.xrayWhisperPozy.children[0] !== mascot.el) {
    dom.xrayWhisperPozy.replaceChildren(mascot.el);
  }
  dom.xrayWhisperText.textContent = tipText;
  dom.xrayWhisperStep.hidden = reasons.length <= 1;
  dom.xrayWhisperStepCount.textContent =
    reasons.length > 1 ? `${safeIdx + 1}/${reasons.length}` : "";
  dom.xrayWhisper.setAttribute(
    "aria-label",
    reasons.length > 1
      ? `Совет Пози ${safeIdx + 1} из ${reasons.length}: ${tipText}`
      : `Совет Пози: ${tipText}`
  );
  return true;
}

/**
 * Контроллер 1-тап инлайн-подсказки Пози-наставника под мета-строкой Галереи (`#gal-mentor-tip`).
 * @param {{ mentorTip: HTMLElement, mentorTipPozy: HTMLElement, mentorTipText: HTMLElement, metaScore: HTMLElement, metaBestInline: HTMLElement, unrecognizedPill: HTMLElement }} dom
 */
export function createGalleryMentorController(dom) {
  /** @type {GalleryMentorTipKind | null} */
  let activeKind = null;
  const miniMascot = createGalleryMiniMascot(dom.mentorTipPozy, "happy");

  /** @param {GalleryMentorTipKind | null} kind */
  const syncAria = (kind) => {
    dom.metaScore.setAttribute("aria-expanded", String(kind === "score"));
    dom.metaBestInline.setAttribute("aria-expanded", String(kind === "best"));
    dom.unrecognizedPill.setAttribute("aria-expanded", String(kind === "unrecognized"));
  };

  /**
   * @param {GalleryMentorTipKind} kind
   * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
   * @param {import("../../core/types.js").CapturedShot | null} shot
   */
  function open(kind, view, shot) {
    const copy = buildGalleryMentorTipCopy(kind, view, shot);
    activeKind = kind;
    miniMascot.show(copy.expression);
    dom.mentorTipText.textContent = copy.text;
    dom.mentorTip.dataset.mentorKind = kind;
    dom.mentorTip.hidden = false;
    syncAria(kind);
  }

  function hide() {
    activeKind = null;
    miniMascot.reset();
    dom.mentorTip.hidden = true;
    dom.mentorTipText.textContent = "";
    delete dom.mentorTip.dataset.mentorKind;
    syncAria(null);
  }

  /**
   * @param {GalleryMentorTipKind} kind
   * @param {import("../../core/galleryV2Logic.js").GalleryShotView} view
   * @param {import("../../core/types.js").CapturedShot | null} shot
   */
  function toggle(kind, view, shot) {
    if (activeKind === kind && !dom.mentorTip.hidden) {
      hide();
      return false;
    }
    open(kind, view, shot);
    return true;
  }

  return {
    open,
    toggle,
    hide,
    destroy: () => {
      hide();
      miniMascot.destroy();
    },
    /** @param {GalleryMentorTipKind} [kind] */
    isOpen: (kind) => (kind ? activeKind === kind && !dom.mentorTip.hidden : activeKind !== null)
  };
}
