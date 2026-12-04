import { IDEA_PACKS } from "../../core/ideaPacksData.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createSquircleMascot } from "../squircleMascot.js";

/**
 * Временный экран-заглушка раздела «Идеи» для этапа 0.18a (полная вёрстка — в 0.18b).
 * @param {HTMLElement} root
 * @param {{ onGoToPoses: () => void }} actions
 * @returns {{ render: (state: import("../../core/types.js").AppState) => void, cleanup: () => void }}
 */
export function createIdeasScreenStub(root, actions) {
  /** @type {ReturnType<typeof createSquircleMascot> | null} */
  let mascot = null;

  const scrollBody = document.createElement("div");
  scrollBody.className = "poses-scroll-body is-empty-mine";

  const headerBlock = document.createElement("div");
  headerBlock.className = "hub-header-block";

  const head = document.createElement("div");
  head.className = "hub-head";

  const titleEl = document.createElement("h1");
  titleEl.className = "hub-title";
  titleEl.textContent = "Идеи";

  head.appendChild(titleEl);

  const subtitle = document.createElement("p");
  subtitle.className = "hub-subtitle";
  subtitle.textContent = "Подборки и ракурсы для съёмки";

  headerBlock.append(head, subtitle);

  const box = document.createElement("div");
  box.className = "empty-box glass opal";

  const mascotSlot = document.createElement("div");
  mascotSlot.className = "empty-mascot-slot";

  const boxTitle = document.createElement("strong");
  boxTitle.textContent = "Подборки скоро здесь";

  const boxSub = document.createElement("span");
  boxSub.className = "tabnum";

  const goBtn = document.createElement("button");
  goBtn.type = "button";
  goBtn.id = "ideas-stub-go-poses";
  goBtn.className = "btn-pearl";
  goBtn.textContent = "К позам";
  goBtn.addEventListener("click", actions.onGoToPoses);

  box.append(mascotSlot, boxTitle, boxSub, goBtn);
  scrollBody.append(headerBlock, box);
  root.replaceChildren(scrollBody);

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    if (!mascot) {
      mascot = createSquircleMascot({ size: "sm", active: true });
      mascotSlot.replaceChildren(mascot.el);
    }
    const totalPoses = IDEA_PACKS.reduce((sum, pack) => sum + pack.poseCount, 0);
    const savedCount = state.myPacks.length;
    subtitle.textContent = `В каталоге ${IDEA_PACKS.length} подборок · ${pluralPoses(totalPoses)}`;
    boxSub.textContent =
      savedCount > 0
        ? `Уже в «Моих подборках»: ${savedCount}. Полная витрина появится на следующем шаге.`
        : "Каталог подборок и хранилище готовы. Полная витрина появится на следующем шаге.";
  }

  function cleanup() {
    if (mascot) {
      mascot.destroy();
      mascot = null;
    }
    mascotSlot.replaceChildren();
  }

  return { render, cleanup };
}
