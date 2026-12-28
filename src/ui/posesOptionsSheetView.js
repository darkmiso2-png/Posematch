import { CUSTOM_POSE_TITLE_MAX_LENGTH, FRAMING_LABELS } from "../core/constants.js";
import { findPoseById, resolvePoseFraming } from "../core/poseCatalogLogic.js";
import { isSkeletonTrackingMode } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "./poseRefMedia.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Рендерит содержимое шторки опций `⋮` для выбранной позы (калибровка, переименование, QR, удаление).
 * @param {HTMLElement} panel
 * @param {string} poseId
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./posesSheetViews.js").PosesSheetDeps} deps
 */
export function renderPoseOptionsSheet(panel, poseId, ctx, deps) {
  const s = deps.getState();
  const found = findPoseById(poseId, s);
  if (!found) {
    ctx.close(false);
    return;
  }
  const pose = found;
  const isCustom = pose.isCustom === true;
  const framing = resolvePoseFraming(pose);
  const head = buildPoseSheetHead(
    pose.name,
    `${pose.framingLabel || FRAMING_LABELS[framing]}, ${isCustom ? "Своя" : "Встроенная"}`,
    () => ctx.close(true),
    "Закрыть опции"
  );

  const thumb = document.createElement("div");
  thumb.className = "pose-opt-thumb";
  if (pose.bg) thumb.style.background = pose.bg;
  thumb.appendChild(
    createPoseRefMedia({
      src: resolvePosePhotoSrc(pose),
      alt: pose.name,
      framing,
      photoPosition: pose.photoPosition,
      landmarks: pose.landmarks,
      scrim: false,
      eager: true
    })
  );
  head.insertBefore(thumb, head.firstChild);

  const divider = document.createElement("div");
  divider.className = "pose-opt-divider";

  const bodyHost = document.createElement("div");
  bodyHost.className = "pose-opt-body";

  function showMenu() {
    const list = document.createElement("div");
    list.className = "pose-opt-list";
    const menuErrEl = document.createElement("p");
    menuErrEl.className = "pose-sheet-error";
    menuErrEl.setAttribute("role", "alert");
    menuErrEl.hidden = true;

    /**
     * @param {import("./uiIcons.js").UiIconName} icon
     * @param {string} title
     * @param {string} sub
     * @param {string} cls
     * @param {() => void} onClick
     * @param {boolean} [disabled]
     */
    const addRow = (icon, title, sub, cls, onClick, disabled = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pose-opt-row${cls ? ` ${cls}` : ""}`;
      btn.disabled = disabled;
      if (disabled) btn.setAttribute("aria-disabled", "true");
      const ic = document.createElement("span");
      ic.className = `pose-opt-ic${cls ? ` ${cls}` : ""}`;
      ic.appendChild(createUiIcon(icon, icon === "skeletonNodes" ? 18 : 16));
      const copy = document.createElement("span");
      copy.className = "pose-opt-copy";
      copy.appendChild(Object.assign(document.createElement("b"), { textContent: title }));
      if (sub)
        copy.appendChild(Object.assign(document.createElement("span"), { textContent: sub }));
      btn.append(ic, copy);
      if (cls === "is-coating") {
        const chev = document.createElement("span");
        chev.className = "pose-opt-chev";
        chev.appendChild(createUiIcon("next", 16));
        btn.appendChild(chev);
      }
      btn.addEventListener("click", () => {
        if (!btn.disabled) onClick();
      });
      list.appendChild(btn);
    };

    if (isCustom) {
      addRow("skeletonNodes", "Калибровка", "Кадрирование и линии позы", "is-coating", () => {
        AudioFX.playTick();
        Haptics.tick();
        ctx.close(false);
        deps.openCalibrationDraft(pose);
      });
      addRow("pencil", "Переименовать", "", "", () => {
        AudioFX.playTick();
        Haptics.tick();
        showRenameForm();
      });
    }
    const isQrDisabled = !isSkeletonTrackingMode(pose);
    addRow(
      "qr",
      "Поделиться QR",
      isQrDisabled ? "Только для режима «Скелет»" : "Только скелет — без фото",
      !isQrDisabled && !isCustom ? "is-coating" : "",
      () => {
        AudioFX.playTick();
        Haptics.tick();
        deps.onOpenShareQr?.(pose.id);
      },
      isQrDisabled
    );
    if (isCustom) {
      addRow("trash", "Удалить", "", "is-danger", () => {
        AudioFX.playTick();
        Haptics.tick();
        showDeleteConfirm();
      });
    }

    bodyHost.replaceChildren(list, menuErrEl);
  }

  function showDeleteConfirm() {
    const box = document.createElement("div");
    box.className = "pose-delete-confirm";

    const title = document.createElement("p");
    title.className = "pose-delete-confirm-title";
    title.textContent = `Удалить позу «${pose.name}»?`;

    const sub = document.createElement("p");
    sub.className = "pose-delete-confirm-sub";
    sub.textContent = "Она исчезнет из «Моих поз». Это действие нельзя отменить.";

    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "sheet-actions";

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "act-btn pose-delete-confirm-no";
    noBtn.textContent = "Отмена";
    noBtn.addEventListener("click", () => {
      AudioFX.softDismiss();
      Haptics.tick();
      showMenu();
    });

    const yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.className = "act-btn act-btn--danger pose-delete-confirm-yes";
    yesBtn.textContent = "Удалить";
    yesBtn.addEventListener("click", () => {
      errEl.hidden = true;
      errEl.textContent = "";
      const res = deps.deleteCustomPose(pose.id);
      if (!res.ok) {
        errEl.textContent = res.error || "Не удалось удалить позу.";
        errEl.hidden = false;
        playErrorThud(true);
        Haptics.tick();
        return;
      }
      ctx.close(false);
      AudioFX.softDismiss();
      Haptics.tick();
      deps.onToast?.("Поза удалена");
    });

    actions.append(noBtn, yesBtn);
    box.append(title, sub, errEl, actions);
    bodyHost.replaceChildren(box);
  }

  function showRenameForm() {
    const form = document.createElement("form");
    form.className = "pose-rename-form";

    const headRow = document.createElement("div");
    headRow.className = "pose-rename-head";

    const label = document.createElement("label");
    label.className = "pose-rename-label";
    label.htmlFor = "pose-rename-input";
    label.textContent = "Новое название позы";

    const counter = document.createElement("span");
    counter.className = "pose-rename-counter tabnum";
    counter.textContent = `${pose.name.length} / ${CUSTOM_POSE_TITLE_MAX_LENGTH}`;

    headRow.append(label, counter);

    const input = document.createElement("input");
    input.id = "pose-rename-input";
    input.type = "text";
    input.className = "pose-rename-input";
    input.value = pose.name;
    input.addEventListener("input", () => {
      const len = input.value.length;
      counter.textContent = `${len} / ${CUSTOM_POSE_TITLE_MAX_LENGTH}`;
      counter.classList.toggle("is-over", len > CUSTOM_POSE_TITLE_MAX_LENGTH);
    });

    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "sheet-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "act-btn";
    cancelBtn.textContent = "Отмена";
    cancelBtn.addEventListener("click", () => {
      AudioFX.softDismiss();
      Haptics.tick();
      showMenu();
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "act-btn act-btn--pearl";
    saveBtn.textContent = "Сохранить";

    actions.append(cancelBtn, saveBtn);
    form.append(headRow, input, errEl, actions);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = input.value.trim();
      /** @param {string} msg */
      const setFormErr = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = false;
        playErrorThud(true);
        Haptics.tick();
      };
      if (!raw) return setFormErr("Введи название позы.");
      if (raw.length > CUSTOM_POSE_TITLE_MAX_LENGTH) {
        return setFormErr(`Название не длиннее ${CUSTOM_POSE_TITLE_MAX_LENGTH} символов.`);
      }
      const res = deps.renameCustomPose(pose.id, raw);
      if (!res.ok) return setFormErr(res.error || "Не удалось переименовать позу.");
      AudioFX.playTick();
      Haptics.tick();
      ctx.close(false);
    });

    bodyHost.replaceChildren(form);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => input.focus());
    }
  }

  showMenu();
  panel.append(head, divider, bodyHost);
}
