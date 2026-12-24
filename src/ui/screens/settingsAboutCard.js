import { APP_VERSION } from "../../core/diagnosticsLogic.js";
import { playKalimbaNote } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { POZY_EXPRESSIONS, POZY_SETTINGS_SUBTITLES } from "./settingsViewHelpers.js";

/**
 * Карточка «О приложении» — Pozy v1.3 («Здесь живёт Пози.») со сквирклом Pozy.
 * Выделено из `settingsExtraSections.js` в рамках `pre-extract` под `[WELCOME-V13]`.
 * @param {{ onTap?: () => boolean | void }} [opts]
 */
export function createAboutPozyCard(opts = {}) {
  let emotionIdx = 0;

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
  title.textContent = APP_VERSION;
  const badge = document.createElement("span");
  badge.className = "pozy-settings-badge";
  badge.textContent = "Здесь живёт Пози.";
  top.append(title, badge);

  const sub = document.createElement("div");
  sub.className = "pozy-settings-sub";
  copy.append(top, sub);
  card.append(squircle.el, copy);

  function syncCard() {
    const subtitle = POZY_SETTINGS_SUBTITLES[emotionIdx];
    sub.textContent = subtitle;
    card.classList.toggle("is-awake", emotionIdx !== 0);
    card.setAttribute("aria-label", `${APP_VERSION} — ${subtitle}`);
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

  return {
    el: card,
    /** @param {boolean} active */
    setActive(active) {
      squircle.update({ active });
    },
    destroy() {
      squircle.destroy();
    }
  };
}
