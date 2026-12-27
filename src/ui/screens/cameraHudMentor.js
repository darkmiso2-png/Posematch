import { AudioFX } from "../../services/audioFx.js";
import { playMentorTip } from "../../services/audioFxBasket2.js";
import { Haptics } from "../../services/hapticsService.js";
import { updateSettings } from "../../state/store.js";
import { createSquircleMascot } from "../squircleMascot.js";

export const HUD_WHISPER_AUTO_HIDE_MS = 3500;

/**
 * 1-тап Пози-наставник для HUD-пилюль Камеры (`#hud-pill`, `#cam-pitch-tag`, `#cam-park-muted`,
 * `.cam-playlist-mid`): 1-строчный шёпот под шапкой с авто-скрытием 3.5с, `playMentorTip(true)`
 * и гарантированным `mascot.destroy()` в `cleanup()`.
 * @param {{
 *   hintStack: HTMLElement,
 *   hudPill: HTMLElement,
 *   parkMuted: HTMLElement,
 *   viewportBox: HTMLElement,
 *   getState: () => import("../../core/types.js").AppState,
 *   getHudSnapshot: () => { score: number, trackingState: import("../../core/types.js").CameraTrackingState },
 *   getPitchSnapshot: () => import("../../core/pitchGuidanceLogic.js").PitchGuidanceSnapshot,
 *   isDockOpen: () => boolean,
 *   onInteraction?: () => void
 * }} deps
 */
export function createCameraHudMentor(deps) {
  const { hintStack, hudPill, parkMuted, viewportBox } = deps;

  const whisperEl = document.createElement("div");
  whisperEl.id = "cam-hud-whisper";
  whisperEl.className = "cam-hud-whisper";
  whisperEl.setAttribute("role", "status");
  whisperEl.setAttribute("aria-live", "polite");
  whisperEl.hidden = true;

  const chipWrap = document.createElement("span");
  chipWrap.className = "pozy-squircle--chip";
  chipWrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "wink"
  });
  chipWrap.appendChild(mascot.el);

  const textEl = document.createElement("span");
  textEl.className = "cam-hud-whisper-text";

  const ctaBtn = document.createElement("button");
  ctaBtn.type = "button";
  ctaBtn.id = "cam-hud-whisper-cta";
  ctaBtn.className = "cam-hud-whisper-cta";
  ctaBtn.hidden = true;

  whisperEl.append(chipWrap, textEl, ctaBtn);
  hintStack.appendChild(whisperEl);

  /** @type {ReturnType<typeof setTimeout> | null} */
  let hideTimerId = null;
  /** @type {(() => void) | null} */
  let activeAction = null;
  let attached = false;
  /** @type {HTMLElement | null} */
  let boundPitchTag = null;
  /** @type {HTMLElement | null} */
  let boundSilhouettePill = null;
  let silhouetteWhisperOpen = false;

  function clearHideTimer() {
    if (hideTimerId !== null) {
      clearTimeout(hideTimerId);
      hideTimerId = null;
    }
  }

  function hide() {
    clearHideTimer();
    activeAction = null;
    silhouetteWhisperOpen = false;
    boundSilhouettePill?.setAttribute?.("aria-pressed", "false");
    whisperEl.hidden = true;
    ctaBtn.hidden = true;
    ctaBtn.textContent = "";
    textEl.textContent = "";
  }

  /**
   * Показывает 1-строчный тёплый шёпот Пози с авто-скрытием через `3.5с`.
   * @param {string} text
   * @param {{
   *   actionLabel?: string,
   *   onAction?: () => void,
   *   expression?: import("../squircleMascot.js").PozyExpression,
   *   source?: "silhouette"
   * }} [opts]
   */
  function show(text, opts = {}) {
    if (!text || deps.isDockOpen()) return;
    clearHideTimer();
    silhouetteWhisperOpen = opts.source === "silhouette";
    boundSilhouettePill?.setAttribute?.("aria-pressed", String(silhouetteWhisperOpen));
    mascot.update({ fixedExpression: opts.expression || "wink", active: false });
    textEl.textContent = text;
    if (opts.actionLabel && typeof opts.onAction === "function") {
      activeAction = opts.onAction;
      ctaBtn.textContent = opts.actionLabel;
      ctaBtn.hidden = false;
    } else {
      activeAction = null;
      ctaBtn.textContent = "";
      ctaBtn.hidden = true;
    }
    whisperEl.hidden = false;
    deps.onInteraction?.();
    playMentorTip(true);
    Haptics.tick();
    hideTimerId = setTimeout(() => {
      hideTimerId = null;
      hide();
    }, HUD_WHISPER_AUTO_HIDE_MS);
  }

  /** @param {Event} [e] */
  function handleHudPillClick(e) {
    e?.stopPropagation?.();
    if (hudPill.hidden || hudPill.classList.contains("is-hidden") || deps.isDockOpen()) return;
    const st = deps.getState();
    const { score, trackingState } = deps.getHudSnapshot();
    const safeScore = Math.max(0, Math.min(100, Math.round(score || 0)));
    const thr = st.settings.threshold;
    if (trackingState === "locked") {
      const prefix = safeScore >= 100 ? "100%" : `${safeScore}%`;
      show(`${prefix} — поза поймана! Изумрудный сигнал горит только при точном совпадении.`, {
        expression: "happy"
      });
      return;
    }
    if (st.settings.shootingRole === "friend") {
      show(
        `Сейчас ${safeScore}% совпадения. В режиме «Друг» автоспуск выключен — жми затвор сам, когда модель готова.`
      );
      return;
    }
    if (st.settings.captureMode === "manual") {
      show(`Сейчас ${safeScore}% совпадения. В режиме «Авто» кадр снимется сам на пороге ${thr}%.`);
      return;
    }
    show(
      `Сейчас ${safeScore}% совпадения. Белая риска на кольце — порог ${thr}%, на нём кадр снимется сам.`
    );
  }

  /** @param {Event} [e] */
  function handleSilhouettePillClick(e) {
    e?.stopPropagation?.();
    if (!boundSilhouettePill || boundSilhouettePill.hidden || deps.isDockOpen()) return;
    if (silhouetteWhisperOpen && !whisperEl.hidden) {
      AudioFX.softDismiss();
      Haptics.tick();
      hide();
      return;
    }
    const hasTimer5 = deps.getState().settings.timer === 5;
    const text = hasTimer5
      ? "Таймер 5с уже включён! Для этой позы я накладываю контур без голоса и автозатвора — жми затвор и встань в силуэт."
      : "Для этой позы я накладываю контур без голоса и автозатвора — включи таймер 5с и встань в силуэт.";
    show(text, {
      source: "silhouette",
      actionLabel: hasTimer5 ? undefined : "Таймер 5с",
      onAction: hasTimer5
        ? undefined
        : () => {
            AudioFX.toggleSwitch(true);
            Haptics.tick();
            updateSettings({ timer: 5 });
            hide();
          }
    });
  }

  /** @param {Event} [e] */
  function handleParkMutedClick(e) {
    e?.stopPropagation?.();
    if (!parkMuted.classList.contains("is-show") || deps.isDockOpen()) return;
    show("Сигналы наведения подсказывают звуком, когда поза близко — удобно сниматься одному.", {
      actionLabel: "Включить",
      onAction: () => {
        AudioFX.toggleSwitch(true);
        Haptics.tick();
        updateSettings({ parktronic: true });
        hide();
      }
    });
  }

  /** @param {Event} [e] */
  function handlePitchTagClick(e) {
    e?.stopPropagation?.();
    if (deps.isDockOpen() || boundPitchTag?.classList.contains("is-faded")) return;
    const snap = deps.getPitchSnapshot();
    if (!snap.active) return;
    if ((snap.targetPitchDeg ?? 0) < 0) {
      show("Наклони телефон чуть вверх — ноги в кадре будут длиннее, попади точкой в рамку.");
    } else if ((snap.targetPitchDeg ?? 0) > 0) {
      show("Держи телефон чуть сверху вниз — овал лица мягче и акцент на глаза, попади в рамку.");
    } else {
      show("Уровень глаз 0° — держи телефон ровно для естественных пропорций без искажений.");
    }
  }

  /** @param {{ poseName?: string }} [snapshot] */
  function showPlaylistTip(snapshot) {
    const name = snapshot?.poseName ? ` «${snapshot.poseName}»` : "";
    show(`Поза${name}: свайпай влево или вправо по экрану, чтобы листать подборку.`);
  }

  /** @param {Event} e */
  function handleWhisperClick(e) {
    e.stopPropagation?.();
    if (e.target === ctaBtn) return;
    AudioFX.softDismiss();
    Haptics.tick();
    hide();
  }

  /** @param {Event} e */
  function handleCtaClick(e) {
    e.stopPropagation?.();
    activeAction?.();
  }

  function attach() {
    if (!attached) {
      attached = true;
      hudPill.addEventListener("click", handleHudPillClick);
      parkMuted.addEventListener("click", handleParkMutedClick);
      whisperEl.addEventListener("click", handleWhisperClick);
      ctaBtn.addEventListener("click", handleCtaClick);
    }
    const pitchTag = /** @type {HTMLElement | null} */ (
      viewportBox.querySelector?.("#cam-pitch-tag") || null
    );
    if (pitchTag && pitchTag !== boundPitchTag) {
      boundPitchTag?.removeEventListener("click", handlePitchTagClick);
      boundPitchTag = pitchTag;
      boundPitchTag.addEventListener("click", handlePitchTagClick);
    }
    const silPill = /** @type {HTMLElement | null} */ (
      hintStack.querySelector?.("#cam-silhouette-pill") || null
    );
    if (silPill && silPill !== boundSilhouettePill) {
      boundSilhouettePill?.removeEventListener("click", handleSilhouettePillClick);
      boundSilhouettePill = silPill;
      boundSilhouettePill.addEventListener("click", handleSilhouettePillClick);
    }
  }

  function detach() {
    if (attached) {
      attached = false;
      hudPill.removeEventListener("click", handleHudPillClick);
      parkMuted.removeEventListener("click", handleParkMutedClick);
      whisperEl.removeEventListener("click", handleWhisperClick);
      ctaBtn.removeEventListener("click", handleCtaClick);
    }
    if (boundPitchTag) {
      boundPitchTag.removeEventListener("click", handlePitchTagClick);
      boundPitchTag = null;
    }
    if (boundSilhouettePill) {
      boundSilhouettePill.removeEventListener("click", handleSilhouettePillClick);
      boundSilhouettePill = null;
    }
  }

  attach();

  return {
    el: whisperEl,
    ctaBtn,
    attach,
    show,
    hide,
    showPlaylistTip,
    isVisible: () => !whisperEl.hidden,
    cleanup() {
      hide();
      detach();
      mascot.update({ active: false });
      mascot.destroy();
    }
  };
}
