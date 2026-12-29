import { CUSTOM_POSE_TITLE_MAX_LENGTH } from "../core/constants.js";
import { normalizeUiLang, t } from "../core/i18n.js";
import { getLocalizedFramingLabel, getLocalizedPoseName } from "../core/i18nCatalogEn.js";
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
  const lang = normalizeUiLang(ctx.uiLang || s.settings.lang);
  const isCustom = pose.isCustom === true;
  const framing = resolvePoseFraming(pose);
  const poseName = getLocalizedPoseName(pose, lang) || pose.name;
  const framingLabel =
    lang === "EN"
      ? getLocalizedFramingLabel(framing, "EN")
      : pose.framingLabel || getLocalizedFramingLabel(framing, lang);
  const head = buildPoseSheetHead(
    poseName,
    `${framingLabel}, ${t(isCustom ? "common.custom" : "common.builtin", lang)}`,
    () => ctx.close(true),
    t("poses.optClose", lang)
  );

  const thumb = document.createElement("div");
  thumb.className = "pose-opt-thumb";
  if (pose.bg) thumb.style.background = pose.bg;
  thumb.appendChild(
    createPoseRefMedia({
      src: resolvePosePhotoSrc(pose),
      alt: poseName,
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
      addRow(
        "skeletonNodes",
        t("screen.calibration", lang),
        t("poses.optCalibSub", lang),
        "is-coating",
        () => {
          AudioFX.playTick();
          Haptics.tick();
          ctx.close(false);
          deps.openCalibrationDraft(pose);
        }
      );
      addRow("pencil", t("poses.optRename", lang), "", "", () => {
        AudioFX.playTick();
        Haptics.tick();
        showRenameForm();
      });
    }
    const isQrDisabled = !isSkeletonTrackingMode(pose);
    addRow(
      "qr",
      t("poses.optShareQr", lang),
      t(isQrDisabled ? "poses.optQrSkelOnly" : "poses.optQrSkelSub", lang),
      !isQrDisabled && !isCustom ? "is-coating" : "",
      () => {
        AudioFX.playTick();
        Haptics.tick();
        deps.onOpenShareQr?.(pose.id);
      },
      isQrDisabled
    );
    if (isCustom) {
      addRow("trash", t("common.delete", lang), "", "is-danger", () => {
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
    title.textContent = t("poses.optDelAsk", lang, { name: poseName });

    const sub = document.createElement("p");
    sub.className = "pose-delete-confirm-sub";
    sub.textContent = t("poses.optDelWarn", lang);

    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "sheet-actions";

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "act-btn pose-delete-confirm-no";
    noBtn.textContent = t("common.cancel", lang);
    noBtn.addEventListener("click", () => {
      AudioFX.softDismiss();
      Haptics.tick();
      showMenu();
    });

    const yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.className = "act-btn act-btn--danger pose-delete-confirm-yes";
    yesBtn.textContent = t("common.delete", lang);
    yesBtn.addEventListener("click", () => {
      errEl.hidden = true;
      errEl.textContent = "";
      const res = deps.deleteCustomPose(pose.id);
      if (!res.ok) {
        errEl.textContent = res.error || t("poses.optDelErr", lang);
        errEl.hidden = false;
        playErrorThud(true);
        Haptics.tick();
        return;
      }
      ctx.close(false);
      AudioFX.softDismiss();
      Haptics.tick();
      deps.onToast?.(t("poses.optDeleted", lang));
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
    label.textContent = t("poses.optRenamePh", lang);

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
    cancelBtn.textContent = t("common.cancel", lang);
    cancelBtn.addEventListener("click", () => {
      AudioFX.softDismiss();
      Haptics.tick();
      showMenu();
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "act-btn act-btn--pearl";
    saveBtn.textContent = t("common.save", lang);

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
      if (!raw) return setFormErr(t("poses.optEnterName", lang));
      if (raw.length > CUSTOM_POSE_TITLE_MAX_LENGTH) {
        return setFormErr(t("poses.optMaxLen", lang, { max: CUSTOM_POSE_TITLE_MAX_LENGTH }));
      }
      const res = deps.renameCustomPose(pose.id, raw);
      if (!res.ok) return setFormErr(res.error || t("poses.optRenameErr", lang));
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
