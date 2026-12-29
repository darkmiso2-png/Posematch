import { t } from "../../core/i18n.js";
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
    const lang = st.settings.lang;
    const { score, trackingState } = deps.getHudSnapshot();
    const safeScore = Math.max(0, Math.min(100, Math.round(score || 0)));
    const thr = st.settings.threshold;
    if (trackingState === "locked") {
      const prefix = safeScore >= 100 ? "100%" : `${safeScore}%`;
      show(t("cam.hm.locked", lang, { prefix }), {
        expression: "happy"
      });
      return;
    }
    if (st.settings.shootingRole === "friend") {
      show(t("cam.hm.friend", lang, { score: safeScore }));
      return;
    }
    if (st.settings.captureMode === "manual") {
      show(t("cam.hm.manual", lang, { score: safeScore, thr }));
      return;
    }
    show(t("cam.hm.auto", lang, { score: safeScore, thr }));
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
    const st = deps.getState();
    const lang = st.settings.lang;
    const hasTimer5 = st.settings.timer === 5;
    const text = t(hasTimer5 ? "cam.hm.silTimerOn" : "cam.hm.silTimerOff", lang);
    show(text, {
      source: "silhouette",
      actionLabel: hasTimer5 ? undefined : t("cam.hm.timer5s", lang),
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
    const lang = deps.getState().settings.lang;
    show(t("cam.hm.soundOff", lang), {
      actionLabel: t("common.enable", lang),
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
    const lang = deps.getState().settings.lang;
    if ((snap.targetPitchDeg ?? 0) < 0) {
      show(t("cam.hm.pitchLow", lang));
    } else if ((snap.targetPitchDeg ?? 0) > 0) {
      show(t("cam.hm.pitchHigh", lang));
    } else {
      show(t("cam.hm.pitchZero", lang));
    }
  }

  /** @param {{ poseName?: string }} [snapshot] */
  function showPlaylistTip(snapshot) {
    const lang = deps.getState().settings.lang;
    const name = snapshot?.poseName
      ? lang === "EN"
        ? ` “${snapshot.poseName}”`
        : ` «${snapshot.poseName}»`
      : "";
    show(t("cam.hm.playlist", lang, { name }));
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
