import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Центрированная карточка состояния «Поза не выбрана» (Lens Coating Liquid Glass):
 * 1 сквиртл Пози → #1 AI CTA `✦ Подкинь идею` → #2/#3 `Выбрать позу | Из фото` → `Снимать без позы`.
 * @param {{
 *   onOpenIdeas?: () => void,
 *   onChoosePose: () => void,
 *   onUploadPhoto: () => void,
 *   onDismissNoPose?: () => void
 * }} callbacks
 */
export function mountCameraNoPoseCard(callbacks) {
  const stage = document.createElement("div");
  stage.id = "cam-nopose-stage";
  stage.className = "cam-nopose-stage";
  stage.hidden = true;
  stage.setAttribute("aria-hidden", "true");

  const card = document.createElement("div");
  card.className = "cam-nopose-card glass opal";
  card.setAttribute("role", "region");
  card.setAttribute("aria-label", "Выбери позу для кадра");

  const squircleWrap = document.createElement("div");
  squircleWrap.className = "cam-nopose-squircle-wrap";
  squircleWrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  squircleWrap.appendChild(mascot.el);

  const title = document.createElement("h2");
  title.className = "cam-nopose-title";
  title.textContent = "Выбери позу для кадра";

  const sub = document.createElement("p");
  sub.className = "cam-nopose-sub";
  sub.textContent = "Пози подберёт кадр под твой свет и место — или выбери позу сам";

  const actions = document.createElement("div");
  actions.className = "cam-nopose-actions";

  const btnIdeas = document.createElement("button");
  btnIdeas.type = "button";
  btnIdeas.id = "btn-nopose-ideas";
  btnIdeas.className = "cam-ai-idea-cta";
  const sheen = document.createElement("span");
  sheen.className = "cam-ai-sheen";
  sheen.setAttribute("aria-hidden", "true");
  const spark = createUiIcon("sparkle", 15, 1.8, "currentColor");
  spark.classList.add("cam-ai-spark");
  const ideasLbl = document.createElement("span");
  ideasLbl.className = "cam-ai-title";
  ideasLbl.textContent = "Подкинь идею";
  btnIdeas.append(sheen, spark, ideasLbl);
  btnIdeas.addEventListener("click", () => {
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    callbacks.onOpenIdeas?.();
  });

  const pair = document.createElement("div");
  pair.className = "cam-nopose-pair";

  const btnChoose = document.createElement("button");
  btnChoose.type = "button";
  btnChoose.id = "btn-nopose-choose";
  btnChoose.className = "cam-nopose-btn-mid";
  const chooseLbl = document.createElement("span");
  chooseLbl.textContent = "Выбрать позу";
  btnChoose.append(createUiIcon("gridCatalog", 14, 1.9), chooseLbl);
  btnChoose.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    callbacks.onChoosePose();
  });

  const btnUpload = document.createElement("button");
  btnUpload.type = "button";
  btnUpload.id = "btn-nopose-upload";
  btnUpload.className = "cam-nopose-btn-quiet";
  const uploadLbl = document.createElement("span");
  uploadLbl.textContent = "Из фото";
  btnUpload.append(createUiIcon("upload", 14, 1.9), uploadLbl);
  btnUpload.addEventListener("click", () => {
    AudioFX.tabClick();
    Haptics.tick();
    callbacks.onUploadPhoto();
  });

  pair.append(btnChoose, btnUpload);

  const btnDismiss = document.createElement("button");
  btnDismiss.type = "button";
  btnDismiss.id = "btn-nopose-dismiss";
  btnDismiss.className = "cam-nopose-dismiss";
  btnDismiss.textContent = "Снимать без позы";
  btnDismiss.addEventListener("click", () => {
    AudioFX.softDismiss();
    Haptics.tick();
    callbacks.onDismissNoPose?.();
  });

  actions.append(btnIdeas, pair, btnDismiss);
  card.append(squircleWrap, title, sub, actions);
  stage.appendChild(card);

  /**
   * @param {{ show: boolean, isCameraScreen: boolean }} p
   */
  function sync(p) {
    const visible = Boolean(p.show);
    stage.hidden = !visible;
    stage.classList.toggle("is-hidden", !visible);
    stage.setAttribute("aria-hidden", String(!visible));
    mascot.update({ active: visible && p.isCameraScreen });
  }

  function cleanup() {
    mascot.update({ active: false });
    mascot.destroy();
  }

  return { stage, card, mascot, btnIdeas, btnChoose, btnUpload, btnDismiss, sync, cleanup };
}
