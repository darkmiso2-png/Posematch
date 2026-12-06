import { createSquircleMascot } from "../squircleMascot.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * Центрированная карточка состояния «Поза не выбрана» (Lens Coating Liquid Glass).
 * @param {{
 *   onChoosePose: () => void,
 *   onUploadPhoto: () => void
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
  card.setAttribute("aria-label", "Поза не выбрана");

  const squircleWrap = document.createElement("div");
  squircleWrap.className = "cam-nopose-squircle-wrap";
  squircleWrap.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "sm",
    interactive: false,
    active: false,
    fixedExpression: "idle"
  });
  squircleWrap.appendChild(mascot.el);

  const title = document.createElement("h2");
  title.className = "cam-nopose-title";
  title.textContent = "Поза не выбрана";

  const sub = document.createElement("p");
  sub.className = "cam-nopose-sub";
  sub.textContent = "Возьми готовую из коллекции или преврати своё фото в силуэт";

  const actions = document.createElement("div");
  actions.className = "cam-nopose-actions";

  const btnChoose = document.createElement("button");
  btnChoose.type = "button";
  btnChoose.id = "btn-nopose-choose";
  btnChoose.className = "btn-pearl cam-nopose-cta";
  btnChoose.textContent = "Выбрать позу";
  btnChoose.addEventListener("click", () => callbacks.onChoosePose());

  const btnUpload = document.createElement("button");
  btnUpload.type = "button";
  btnUpload.id = "btn-nopose-upload";
  btnUpload.className = "cam-nopose-cta-secondary";
  const uploadLbl = document.createElement("span");
  uploadLbl.textContent = "Загрузить фото";
  btnUpload.append(createUiIcon("upload", 15, 2), uploadLbl);
  btnUpload.addEventListener("click", () => callbacks.onUploadPhoto());

  actions.append(btnChoose, btnUpload);
  card.append(squircleWrap, title, sub, actions);
  stage.appendChild(card);

  /**
   * @param {{ show: boolean, isRecording: boolean, isCameraScreen: boolean }} p
   */
  function sync(p) {
    const visible = Boolean(p.show);
    stage.hidden = !visible;
    stage.classList.toggle("is-hidden", !visible || p.isRecording);
    stage.setAttribute("aria-hidden", String(!visible || p.isRecording));
    mascot.update({ active: visible && !p.isRecording && p.isCameraScreen });
  }

  function cleanup() {
    mascot.update({ active: false });
  }

  return { stage, card, mascot, btnChoose, btnUpload, sync, cleanup };
}
