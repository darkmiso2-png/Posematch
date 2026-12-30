import { APP_VERSION, NATIVE_BETA_VERSION } from "../../core/diagnosticsLogic.js";
import { normalizeUiLang, t } from "../../core/i18n.js";
import { AudioFX, playKalimbaNote } from "../../services/audioFx.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState } from "../../state/store.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import { POZY_EXPRESSIONS, POZY_SETTINGS_SUBTITLE_KEYS } from "./settingsViewHelpers.js";

/**
 * @param {string} action
 * @param {string} labelKey
 * @param {(() => void) | undefined} onClick
 */
function createAboutActionBtn(action, labelKey, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pozy-replay-btn";
  btn.dataset.action = action;
  btn.setAttribute("data-action", action);

  const label = document.createElement("span");
  label.className = "pozy-replay-btn-label";
  markI18n(label, labelKey);

  const ic = document.createElement("span");
  ic.className = "pozy-replay-btn-ic";
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createUiIcon("arrowRight", 15, 2));

  btn.append(label, ic);
  btn.addEventListener("click", () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    onClick?.();
  });
  return btn;
}

/**
 * Карточка «О приложении» — Pozy v1.3 («Здесь живёт Пози.») со сквирклом Pozy,
 * кнопкой повтора 4-шагового знакомства и кнопкой добровольного 3-шагового тура (`>= 44px`, 0 вложенных `<button>`).
 * @param {{ onTap?: () => boolean | void, onReplayWelcome?: () => void, onOpenTour?: () => void }} [opts]
 */
export function createAboutPozyCard(opts = {}) {
  const versionLabel = isNativeCapacitorRuntime() ? NATIVE_BETA_VERSION : APP_VERSION;
  let emotionIdx = 0;
  let currentLang = normalizeUiLang(getState().settings.lang);

  const wrap = document.createElement("div");
  wrap.className = "pozy-about-wrap";

  const card = document.createElement("button");
  card.type = "button";
  card.className = "pozy-settings-card glass opal";

  const squircle = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });

  const copy = document.createElement("div");
  copy.className = "pozy-settings-copy";
  const top = document.createElement("div");
  top.className = "pozy-settings-top";
  const title = document.createElement("div");
  title.className = "pozy-settings-title tabnum";
  title.textContent = versionLabel;
  const badge = document.createElement("span");
  badge.className = "pozy-settings-badge";
  markI18n(badge, "set.aboutLiving");
  top.append(title, badge);

  const sub = document.createElement("div");
  sub.className = "pozy-settings-sub";
  copy.append(top, sub);
  card.append(squircle.el, copy);

  function syncCard() {
    const subtitle = t(POZY_SETTINGS_SUBTITLE_KEYS[emotionIdx], currentLang);
    sub.textContent = subtitle;
    card.classList.toggle("is-awake", emotionIdx !== 0);
    card.setAttribute("aria-label", `${versionLabel} — ${subtitle}`);
    squircle.update({ fixedExpression: POZY_EXPRESSIONS[emotionIdx] });
  }

  card.addEventListener("click", () => {
    const toggled = opts.onTap?.() === true;
    if (!toggled) playKalimbaNote();
    Haptics.tap();
    emotionIdx = (emotionIdx + 1) % POZY_EXPRESSIONS.length;
    syncCard();
    squircle.pulse();
  });

  syncCard();

  const replayBtn = createAboutActionBtn(
    "replay-welcome",
    "set.replayWelcome",
    opts.onReplayWelcome
  );
  const tourBtn = createAboutActionBtn("open-pozy-tour", "set.openTour", opts.onOpenTour);

  wrap.append(card, replayBtn, tourBtn);

  return {
    el: wrap,
    /** @param {unknown} lang */
    setLang(lang) {
      const next = normalizeUiLang(lang);
      if (next === currentLang) return;
      currentLang = next;
      syncCard();
    },
    /** @param {boolean} active */
    setActive(active) {
      squircle.update({ active });
    },
    destroy() {
      squircle.destroy();
    }
  };
}
