import { APP_VERSION } from "../../core/diagnosticsLogic.js";
import { AudioFX, playKalimbaNote } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";
import { POZY_EXPRESSIONS, POZY_SETTINGS_SUBTITLES } from "./settingsViewHelpers.js";

/**
 * Карточка «О приложении» — Pozy v1.3 («Здесь живёт Пози.») со сквирклом Pozy
 * и соседней кнопкой повтора знакомства (`>= 44px`, 0 вложенных `<button>`).
 * @param {{ onTap?: () => boolean | void, onReplayWelcome?: () => void }} [opts]
 */
export function createAboutPozyCard(opts = {}) {
  let emotionIdx = 0;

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

  const replayBtn = document.createElement("button");
  replayBtn.type = "button";
  replayBtn.className = "pozy-replay-btn";
  replayBtn.dataset.action = "replay-welcome";
  replayBtn.setAttribute("data-action", "replay-welcome");

  const replayLabel = document.createElement("span");
  replayLabel.className = "pozy-replay-btn-label";
  replayLabel.textContent = "Повторить знакомство с Пози";

  const replayIc = document.createElement("span");
  replayIc.className = "pozy-replay-btn-ic";
  replayIc.setAttribute("aria-hidden", "true");
  replayIc.appendChild(createUiIcon("arrowRight", 15, 2));

  replayBtn.append(replayLabel, replayIc);
  replayBtn.addEventListener("click", () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    opts.onReplayWelcome?.();
  });

  wrap.append(card, replayBtn);

  return {
    el: wrap,
    /** @param {boolean} active */
    setActive(active) {
      squircle.update({ active });
    },
    destroy() {
      squircle.destroy();
    }
  };
}
