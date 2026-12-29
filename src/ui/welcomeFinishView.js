/**
 * Шаг 4 (`04 Чистый старт`, `[WELCOME-V13-COMPACT]`): Пози `lg`, щит приватности,
 * 4 чистых входа без `✦` (`#wb-entry-camera` для Камеры), режим повтора и памятка о туре в Настройках.
 * Реэкспортирует `W` для обратной совместимости.
 */
import { t } from "../core/i18n.js";
import { getWelcomeStepCopy } from "../core/welcomeContentData.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { W } from "./welcomeDomHelpers.js";

export { W };

/** @param {{ onExit: (action: import("../core/welcomeLogic.js").WelcomeExitAction) => void, lang?: import("../core/types.js").UiLang }} deps */
export function createWelcomeFinishView({ onExit, lang = "RU" }) {
  const { data, h, hb, ic, heroMascot } = W;
  const C = getWelcomeStepCopy(lang);
  /** @type {import("../core/welcomeLogic.js").WelcomeOpenMode} */
  let mode = "firstRun";

  const mascot = heroMascot("lg", () => {
    AudioFX.playKalimbaNote(true);
    Haptics.tick();
  });
  mascot.update({ fixedExpression: "wink" });

  const titleEl = h("h2#wb-s5-title.wb-s4-title", C.s4Title);
  const subEl = h("p#wb-s5-sub.wb-s4-sub", C.s4Sub);
  const privacyEl = h("span.wb-s4-privacy!IP", ic("shield", 13), h("span", C.s4Privacy));
  const hero = h(
    "div.wb-s4-hero!C",
    h("span.wb-s4-pozy-host", mascot.el),
    titleEl,
    subEl,
    privacyEl
  );

  /**
   * @param {string} id
   * @param {string} iconName
   * @param {string} title
   * @param {string} sub
   * @param {boolean} primary
   * @param {() => void} onClick
   */
  function createEntryBtn(id, iconName, title, sub, primary, onClick) {
    const icBox = h("span.wb-s4-entry-ic!G", { a: 1 }, ic(iconName, 18));
    const titleNode = h("span.wb-s4-entry-title", title);
    const subNode = h("span.wb-s4-entry-sub", sub);
    const txtBox = h("span.wb-s4-entry-txt!CF", titleNode, subNode);
    const arr = ic("next", 16, "wb-s4-entry-arr", 2.2);
    const cls = primary ? ".wb-s4-entry.wb-s4-entry--primary" : ".wb-s4-entry";
    const btn = hb(`#${id}${cls}!WSKN`, onClick, icBox, txtBox, arr);
    return { btn, icBox, titleNode, subNode };
  }

  const primaryEntry = createEntryBtn(
    "wb-s8-bubble-surprise",
    "deck",
    C.s4SurpriseTitle,
    C.s4SurpriseSub,
    true,
    () => {
      if (mode === "replay") {
        AudioFX.softDismiss(true);
        onExit("closeReplay");
      } else {
        AudioFX.opticalDroplet(true);
        onExit("surprise");
      }
    }
  );

  const ideasEntry = createEntryBtn(
    "wb-entry-ideas",
    "compass",
    C.s4IdeasTitle,
    C.s4IdeasSub,
    false,
    () => {
      AudioFX.opticalDroplet(true);
      onExit("ideas");
    }
  );

  const uploadEntry = createEntryBtn(
    "wb-entry-upload",
    "photo",
    C.s4UploadTitle,
    C.s4UploadSub,
    false,
    () => {
      AudioFX.opticalDroplet(true);
      onExit("upload");
    }
  );

  const cameraEntry = createEntryBtn(
    "wb-entry-camera",
    "camFill",
    C.s4CameraTitle,
    C.s4CameraSub,
    false,
    () => {
      AudioFX.opticalDroplet(true);
      onExit("camera");
    }
  );

  const entries = h(
    "div.wb-s4-entries!C",
    primaryEntry.btn,
    ideasEntry.btn,
    uploadEntry.btn,
    cameraEntry.btn
  );
  const tourNote = h("div.wb-s4-tour-note", C.s4TourNote);
  const panel = h(
    "section#panel-step4.wb-step-panel.wb-step4-panel!C",
    { "data-panel": "v13-welcome-step4", "data-s4-layout": "firstRun", l: t("wb.ch.s4Aria", lang) },
    hero,
    entries,
    tourNote
  );

  /** @param {import("../core/welcomeLogic.js").WelcomeOpenMode} nextMode */
  function setMode(nextMode) {
    mode = nextMode === "replay" ? "replay" : "firstRun";
    const isReplay = mode === "replay";
    data(panel, "s4Layout", isReplay ? "replay" : "firstRun");
    titleEl.textContent = isReplay ? C.s4ReplayTitle : C.s4Title;
    subEl.textContent = isReplay ? C.s4ReplaySub : C.s4Sub;
    primaryEntry.titleNode.textContent = isReplay ? C.s4ReplayPrimaryTitle : C.s4SurpriseTitle;
    primaryEntry.subNode.textContent = isReplay ? C.s4ReplayPrimarySub : C.s4SurpriseSub;
    primaryEntry.icBox.replaceChildren(ic(isReplay ? "back" : "deck", 18));
  }

  setMode("firstRun");
  return { panel, setMode, pauseTransient: () => {}, destroy: () => mascot.destroy() };
}
