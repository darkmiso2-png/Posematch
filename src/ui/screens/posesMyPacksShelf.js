import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { createPoseRefMedia } from "../poseRefMedia.js";

/**
 * Рендерит полку «Мои подборки» вверху экрана «Позы», если `myPacks.length > 0`
 * (в режиме фильтра «Все», без «Избранного» и вне режима сборки серии).
 * @param {HTMLElement} host
 * @param {{
 *   visible: boolean,
 *   myPacks: readonly import("../../core/ideasTypes.js").UserPack[],
 *   onOpenMyPack: (packId: string) => void
 * }} params
 */
export function renderMyPacksShelf(host, params) {
  const { visible, myPacks, onOpenMyPack } = params;
  if (!visible || myPacks.length === 0) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }

  host.hidden = false;
  const section = document.createElement("div");
  section.className = "my-packs-section";
  section.setAttribute("aria-label", "Мои подборки");

  const head = document.createElement("div");
  head.className = "my-packs-head";

  const title = document.createElement("h2");
  title.className = "my-packs-title";
  title.textContent = "Мои подборки";

  const count = document.createElement("span");
  count.className = "my-packs-count tabnum";
  count.textContent = String(myPacks.length);

  head.append(title, count);

  const row = document.createElement("div");
  row.className = "my-packs-row";
  row.setAttribute("role", "list");

  for (const pack of myPacks) {
    const coverPose = pack.poses[0];
    const coverUrl = pack.coverPhotoUrl || coverPose?.photoUrl || "";

    const stack = document.createElement("div");
    stack.className = "my-pack-stack";
    stack.setAttribute("role", "listitem");

    const card = document.createElement("button");
    card.type = "button";
    card.className = "my-pack-card glass opal";
    card.dataset.packId = pack.id;
    card.setAttribute(
      "aria-label",
      `Открыть подборку «${pack.title}» (${pluralPoses(pack.poses.length)})`
    );
    card.addEventListener("click", () => onOpenMyPack(pack.id));

    const stage = document.createElement("div");
    stage.className = `my-pack-stage${coverUrl ? " has-photo" : ""}`;
    stage.style.background = pack.accentBg;

    if (pack.source === "custom") {
      const badge = document.createElement("span");
      badge.className = "my-pack-badge";
      badge.textContent = "Моя";
      stage.appendChild(badge);
    }

    stage.appendChild(
      createPoseRefMedia({
        src: coverUrl,
        alt: pack.title,
        framing: coverPose?.framing,
        photoPosition: pack.photoPosition || coverPose?.photoPosition,
        landmarks: coverPose?.landmarks
      })
    );

    const meta = document.createElement("div");
    meta.className = "my-pack-meta";
    const packTitle = document.createElement("span");
    packTitle.className = "my-pack-title";
    packTitle.textContent = pack.title;
    const packSub = document.createElement("span");
    packSub.className = "my-pack-sub tabnum";
    packSub.textContent = pluralPoses(pack.poses.length);
    meta.append(packTitle, packSub);

    card.append(stage, meta);
    stack.appendChild(card);
    row.appendChild(stack);
  }

  section.append(head, row);
  host.replaceChildren(section);
}
