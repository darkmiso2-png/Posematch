/** DOM-рендерер Wave B слота над доком: `.cam-burst-pill`, `.cam-series-row`, `.cam-playlist-pill`, `.cam-anchor-btn`. */
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * @typedef {import("../cameraBurstPlaylistFlow.js").BurstPillStatus} BurstPillStatus
 * @typedef {import("../cameraBurstPlaylistFlow.js").PlaylistBannerState} PlaylistBannerState
 * @typedef {import("../../core/playlistSessionLogic.js").PlaylistUiSnapshot} PlaylistUiSnapshot
 * @typedef {{
 *   wrap: HTMLElement,
 *   onStep: (dir: 1 | -1) => void,
 *   onToggleAnchor?: () => void,
 *   onOpenGallery?: () => void,
 *   onPlaylistInfo?: (snapshot: PlaylistUiSnapshot) => void
 * }} CameraPlaylistDomOptions
 */

/** @param {string} cls @param {string} [text] @param {boolean} [ariaHidden] */
function makeSpan(cls, text = "", ariaHidden = false) {
  const el = document.createElement("span");
  el.className = cls;
  if (text) el.textContent = text;
  if (ariaHidden) el.setAttribute("aria-hidden", "true");
  return el;
}

/** @param {string} id @param {string} cls @param {string} ariaLabel @param {() => void} onClick */
function makeBtn(id, cls, ariaLabel, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = id;
  btn.className = cls;
  btn.setAttribute("aria-label", ariaLabel);
  btn.addEventListener("click", onClick);
  return btn;
}

/**
 * Управляет DOM капсулы плейлиста (`[3.1]`), кнопки метки (`[AI-24]`) и плашки серии (`[2.2]`).
 * Переиспользует единый мини-сквиркл Pozy с `.update()` и останавливает его анимацию в `.cleanup()`.
 * @param {CameraPlaylistDomOptions} options
 */
export function createCameraPlaylistDom(options) {
  const { wrap, onStep, onToggleAnchor, onOpenGallery, onPlaylistInfo } = options;

  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });
  const mascotChip = makeSpan("pozy-squircle--chip", "", true);
  mascotChip.appendChild(mascot.el);

  /** @param {import("../squircleMascot.js").PozyExpression} expr */
  function prepareMascot(expr) {
    mascot.update({ fixedExpression: expr, active: false });
    return mascotChip;
  }

  /** @param {BurstPillStatus} status */
  function renderBurstPill(status) {
    const total = Math.max(1, Math.trunc(status.total || 3));
    const completed = Math.max(0, Math.min(total, Math.trunc(status.completed || 0)));
    const pill = document.createElement("div");
    pill.setAttribute("role", "status");

    if (status.phase === "all_failed") {
      pill.className = "cam-burst-pill cam-pozy-pill glass opal is-warn";
      pill.append(
        prepareMascot("puzzled"),
        makeSpan("cam-burst-label", "Кадры вышли смазанными, давай ещё раз")
      );
      return void wrap.replaceChildren(pill);
    }
    if (status.phase === "result") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cam-burst-pill cam-pozy-pill glass opal";
      btn.setAttribute("aria-label", `Открыть лучший кадр серии из ${total} в галерее`);
      btn.append(
        prepareMascot("happy"),
        makeSpan("cam-burst-label", `Выбрал лучший кадр из ${total}`)
      );
      btn.addEventListener("click", (e) => {
        e.stopPropagation?.();
        AudioFX.tabClick();
        Haptics.tick();
        onOpenGallery?.();
      });
      return void wrap.replaceChildren(btn);
    }

    const isScoring = status.phase === "scoring";
    pill.className = "cam-burst-pill cam-pozy-pill clear-glass";
    const dots = makeSpan("cam-burst-dots", "", true);
    const filled = isScoring ? total : completed;
    for (let i = 1; i <= total; i += 1) {
      dots.appendChild(makeSpan(`cam-burst-dot${i <= filled ? " is-filled" : ""}`));
    }
    const label = isScoring
      ? "Выбираю самый чёткий кадр..."
      : `Снимаю серию: ${completed} из ${total}`;
    pill.append(prepareMascot("idle"), dots, makeSpan("cam-burst-label tabnum", label));
    wrap.replaceChildren(pill);
  }

  /** @param {PlaylistBannerState} banner */
  function renderPlaylistBanner(banner) {
    const row = document.createElement("div");
    row.className = "cam-series-row";
    const pill = document.createElement("div");
    pill.className = "cam-pozy-pill cam-playlist-banner glass opal";
    pill.setAttribute("role", "status");
    pill.append(prepareMascot("happy"), makeSpan("cam-playlist-banner-text", banner.text));
    if (banner.phase === "completed") {
      const btn = makeBtn("cam-pl-gallery", "cam-pozy-pill-cta", "В галерею", () =>
        onOpenGallery?.()
      );
      btn.textContent = "В галерею";
      pill.appendChild(btn);
    }
    row.appendChild(pill);
    wrap.replaceChildren(row);
  }

  /** @param {PlaylistUiSnapshot} snapshot @param {boolean} anchorActive */
  function renderPlaylistRow(snapshot, anchorActive) {
    const row = document.createElement("div");
    row.className = "cam-series-row";

    const pill = document.createElement("div");
    pill.className = "cam-playlist-pill clear-glass";
    pill.setAttribute("role", "group");
    pill.setAttribute("aria-label", `Поза ${snapshot.labelText}`);

    const prevBtn = makeBtn("cam-pl-prev", "queue-pill-side", "Предыдущая поза", () => onStep(-1));
    prevBtn.textContent = "‹";
    prevBtn.disabled = !snapshot.canPrev;

    const mid = document.createElement("button");
    mid.type = "button";
    mid.className = "cam-playlist-mid";
    mid.setAttribute("aria-label", `Подсказка по позе ${snapshot.labelText}`);
    mid.addEventListener("click", (e) => {
      e.stopPropagation?.();
      onPlaylistInfo?.(snapshot);
    });

    const stepsEl = document.createElement("div");
    stepsEl.className = "cam-playlist-steps";
    stepsEl.setAttribute("aria-hidden", "true");
    for (let i = 0; i < snapshot.total; i += 1) {
      const mod = i < snapshot.index ? " is-done" : i === snapshot.index ? " is-cur" : "";
      stepsEl.appendChild(makeSpan(`cam-playlist-seg${mod}`));
    }

    const labelEl = document.createElement("div");
    labelEl.className = "cam-playlist-label";
    labelEl.appendChild(makeSpan("cam-playlist-count tabnum", snapshot.countText));
    if (snapshot.poseName) labelEl.appendChild(makeSpan("cam-playlist-name", snapshot.poseName));
    mid.append(stepsEl, labelEl);

    const nextBtn = makeBtn("cam-pl-next", "queue-pill-side", "Следующая поза", () => onStep(1));
    nextBtn.textContent = "›";
    nextBtn.disabled = !snapshot.canNext;

    pill.append(prevBtn, mid, nextBtn);
    row.appendChild(pill);

    if (snapshot.supportsSpotAnchor) {
      const anchorBtn = makeBtn(
        "cam-anchor-toggle",
        `cam-anchor-btn clear-glass${anchorActive ? " is-active" : ""}`,
        "Метка «Стой здесь»",
        () => onToggleAnchor?.()
      );
      anchorBtn.setAttribute("title", "Метка «Стой здесь»");
      anchorBtn.setAttribute("aria-pressed", String(Boolean(anchorActive)));
      anchorBtn.appendChild(createUiIcon("mapPin", 17, 1.9));
      row.appendChild(anchorBtn);
    }

    wrap.replaceChildren(row);
  }

  return {
    renderBurstPill,
    renderPlaylistBanner,
    renderPlaylistRow,
    clear: () => wrap.replaceChildren(),
    cleanup() {
      mascot.update({ active: false });
      wrap.replaceChildren();
    }
  };
}
