/**
 * Шаг 1 (`01 Знакомство`, `[WELCOME-V13-COMPACT]`): объединённый веер из 3 фото,
 * кликабельная карточка с живым Пози (`sm`, 0 вложенных `<button>`) и один Pearl CTA.
 */
import { t } from "../core/i18n.js";
import {
  WELCOME_FAN_COVERS as FAN,
  getWelcomeHelloQuotes,
  getWelcomeStepCopy
} from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createSquircleMascot } from "./squircleMascot.js";
import { W } from "./welcomeFinishView.js";

const FAN_CARDS = /** @type {const} */ ([
  ["left", FAN[1]],
  ["right", FAN[2]],
  ["center", FAN[0]]
]);

/**
 * @param {{
 *   go: (id: import("../core/welcomeLogic.js").WelcomeAnyStepId, dir: -1 | 1) => void,
 *   lang?: import("../core/types.js").UiLang
 * }} deps
 */
export function createWelcomeIntroViews({ go, lang = "RU" }) {
  const { h, hb, hi } = W;
  const HELLO = getWelcomeHelloQuotes(lang);
  const C = getWelcomeStepCopy(lang);
  let quoteIdx = 0;

  const cards = FAN_CARDS.map(([slot, src]) => {
    const img = hi(".wb-cover-img", src, "", "object-position:50% 18%");
    return h(`div.wb-s1-card.wb-s1-card--${slot}`, { "data-slot": slot }, img);
  });
  const fanEl = h("div#wb-hero-fan.wb-s1-fan", { a: 1 }, ...cards);

  const mascot = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: true,
    fixedExpression: "wink"
  });
  const greetEl = h("span#wb-speech-greeting.wb-s1-pozy-title", HELLO[0].title);
  const subEl = h("span#wb-speech-sub.wb-s1-pozy-sub", HELLO[0].sub);
  const onPozyTap = () => {
    quoteIdx = (quoteIdx + 1) % HELLO.length;
    greetEl.textContent = HELLO[quoteIdx].title;
    subEl.textContent = HELLO[quoteIdx].sub;
    mascot.update({ fixedExpression: quoteIdx === 1 ? "happy" : "wink" });
    mascot.pulse();
    AudioFX.playKalimbaNote(true);
    Haptics.tick();
  };
  const pozyRow = hb(
    "#wb-speech-bubble.wb-s1-pozy-row.glass.opal!WK",
    onPozyTap,
    { title: t("wb.ch.quoteAria", lang) },
    h("span.wb-s1-pozy-host", mascot.el),
    h("span.wb-s1-pozy-copy!C", greetEl, subEl)
  );

  const visual = h("div.wb-s1-visual!RCFX", fanEl, pozyRow);
  const ctaBtn = hb(
    "#wb-s1-next.btn-pearl.wb-cta-pearl",
    () => go("v13-welcome-step2", 1),
    C.s1Cta
  );
  const footer = h(
    "div.wb-s1-footer!C",
    h("span.wb-s1-kicker", C.s1Kicker),
    h("h1.wb-title.wb-s1-title", C.s1Title),
    h("p.wb-subtitle.wb-s1-sub", C.s1Sub),
    ctaBtn
  );

  const step1Panel = h(
    "section#panel-step1.wb-step-panel.wb-step1-panel!CB",
    { "data-panel": "v13-welcome-step1", l: t("wb.ch.s1Aria", lang) },
    visual,
    footer
  );

  function activateStep1() {
    quoteIdx = 0;
    greetEl.textContent = HELLO[0].title;
    subEl.textContent = HELLO[0].sub;
    mascot.update({ fixedExpression: "wink" });
  }

  function pauseTransient() {}

  function destroy() {
    mascot.destroy();
  }

  return { step1Panel, activateStep1, pauseTransient, destroy };
}
