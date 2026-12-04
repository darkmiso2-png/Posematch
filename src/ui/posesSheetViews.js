import { CUSTOM_POSE_TITLE_MAX_LENGTH, FRAMING_LABELS } from "../core/constants.js";
import { MIST_COPY, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { buildNextCustomPoseTitle, resolvePoseFraming } from "../core/poseCatalogLogic.js";
import { createDefaultSkeleton } from "../core/poseMath.js";
import { AudioFX } from "../services/audioFx.js";
import { loadImageFile } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { createPoseRefMedia, resolvePosePhotoSrc } from "./poseRefMedia.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * @typedef {Object} PosesSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(ref: import("../core/types.js").PoseReference) => void} openCalibrationDraft
 * @property {(id: string, title: string) => { ok: boolean, error?: string }} renameCustomPose
 * @property {(id: string) => { ok: boolean, error?: string }} deleteCustomPose
 * @property {(poseId: string) => void} [onOpenShareQr]
 * @property {(text: string) => void} [onToast]
 * @property {import("../core/types.js").MistLoaderController | null} [mistLoader]
 */

/** @param {HTMLElement} panel @param {import("./bottomSheetViews.js").SheetRenderContext} ctx @param {PosesSheetDeps} deps */
function renderUploadPhotoSheet(panel, ctx, deps) {
  let processing = false;
  const head = buildPoseSheetHead(
    "Новая поза из фото",
    "Распознавание линий · 100% на устройстве",
    () => ctx.close(true),
    "Закрыть загрузку фото"
  );
  head.classList.add("upload-sheet-head");
  const titleNode = head.querySelector("b");
  if (titleNode) titleNode.className = "upload-sheet-title";

  const fileInput = Object.assign(document.createElement("input"), {
    type: "file",
    accept: "image/*",
    hidden: true
  });
  const errorEl = Object.assign(document.createElement("p"), {
    className: "pose-sheet-error",
    hidden: true
  });
  errorEl.setAttribute("role", "alert");

  const dropzone = Object.assign(document.createElement("button"), {
    type: "button",
    className: "upload-dropzone"
  });
  const ic = Object.assign(document.createElement("span"), { className: "upload-dropzone-ic" });
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createUiIcon("upload", 20, 1.9));
  const dropTitle = Object.assign(document.createElement("b"), {
    textContent: "Выбрать фото с устройства"
  });
  const dropSub = Object.assign(document.createElement("span"), {
    textContent: "Снимок не покидает телефон"
  });
  dropzone.append(ic, dropTitle, dropSub);

  /** @param {string} msg */
  const showErr = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  };

  /** @param {File | Blob | null | undefined} file */
  async function processFile(file) {
    if (!file || processing) return;
    if (file.type && !file.type.startsWith("image/")) {
      showErr("Выбранный файл не является изображением. Нужен JPG, PNG или WebP.");
      fileInput.value = "";
      return;
    }
    errorEl.hidden = true;
    processing = true;
    dropzone.disabled = true;
    dropTitle.textContent = "Анализ позы на фото...";
    const mistToken = deps.mistLoader?.start({ mode: "photo", text: MIST_COPY.photoAnalyze });
    try {
      const { img, dataUrl, aspect } = await loadImageFile(file);
      if (mistToken !== undefined && deps.mistLoader && !deps.mistLoader.isCurrentToken(mistToken))
        return;
      const detected = await detectPoseOnImage(img);
      if (mistToken !== undefined && deps.mistLoader && !deps.mistLoader.isCurrentToken(mistToken))
        return;
      const s = deps.getState();
      if (!detected && s.runtime.mpStatus === "loading") {
        deps.mistLoader?.hideImmediate(mistToken);
        showErr("Нейросеть ещё загружается. Попробуй через пару секунд.");
        return;
      }
      const landmarks = detected || createDefaultSkeleton();
      const worldLandmarks = detected ? getWorldLandmarksForPose(detected) : null;
      ctx.close(false);
      deps.openCalibrationDraft({
        id: `upload-${Date.now()}`,
        name: buildNextCustomPoseTitle([...s.presets, ...s.savedCalibrations]),
        source: "upload",
        category: "saved",
        framing: "full",
        framingLabel: FRAMING_LABELS.full,
        favorite: false,
        isCustom: true,
        photoUrl: dataUrl,
        imageDataUrl: dataUrl,
        aspect,
        landmarks,
        autoLandmarks: landmarks,
        ...(worldLandmarks ? { worldLandmarks } : {}),
        autoDetected: Boolean(detected),
        createdAt: Date.now()
      });
      if (mistToken !== undefined) {
        deps.mistLoader?.complete(mistToken, {
          readyText: resolvePhotoReadyText(Boolean(detected))
        });
      }
    } catch {
      deps.mistLoader?.hideImmediate(mistToken);
      showErr("Не удалось прочитать файл как изображение.");
    } finally {
      processing = false;
      fileInput.value = "";
      dropzone.disabled = false;
      dropTitle.textContent = "Выбрать фото с устройства";
    }
  }

  dropzone.addEventListener("click", () => {
    if (!processing) fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void processFile(file);
    else fileInput.value = "";
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (!processing) dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  });

  panel.append(head, fileInput, dropzone, errorEl);
}
/** @param {HTMLElement} panel @param {string} poseId @param {import("./bottomSheetViews.js").SheetRenderContext} ctx @param {PosesSheetDeps} deps */
function renderPoseOptionsSheet(panel, poseId, ctx, deps) {
  const s = deps.getState();
  const found =
    s.savedCalibrations.find((p) => p.id === poseId) || s.presets.find((p) => p.id === poseId);
  if (!found) {
    ctx.close(false);
    return;
  }
  const pose = found;
  const isCustom = pose.isCustom === true;
  const framing = resolvePoseFraming(pose);
  const head = buildPoseSheetHead(
    pose.name,
    `${pose.framingLabel || FRAMING_LABELS[framing]} · ${isCustom ? "Локально" : "Встроенная"}`,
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

    /**
     * @param {import("./uiIcons.js").UiIconName} icon
     * @param {string} title
     * @param {string} sub
     * @param {string} cls
     * @param {() => void} onClick
     */
    const addRow = (icon, title, sub, cls, onClick) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pose-opt-row${cls ? ` ${cls}` : ""}`;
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
      btn.addEventListener("click", onClick);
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
    addRow("qr", "Поделиться QR", "Только скелет — без фото", isCustom ? "" : "is-coating", () => {
      AudioFX.playTick();
      Haptics.tick();
      deps.onOpenShareQr?.(pose.id);
    });
    if (isCustom) {
      addRow("trash", "Удалить", "", "is-danger", () => {
        const res = deps.deleteCustomPose(pose.id);
        if (!res.ok) return;
        ctx.close(false);
        AudioFX.softDismiss();
        Haptics.tick();
        deps.onToast?.("Поза удалена");
      });
    }

    bodyHost.replaceChildren(list);
  }
  function showRenameForm() {
    const form = document.createElement("form");
    form.className = "pose-rename-form";

    const label = document.createElement("label");
    label.className = "pose-rename-label";
    label.htmlFor = "pose-rename-input";
    label.textContent = "Новое название позы";

    const input = document.createElement("input");
    input.id = "pose-rename-input";
    input.type = "text";
    input.className = "pose-rename-input";
    input.value = pose.name;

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
    form.append(label, input, errEl, actions);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = input.value.trim();
      /** @param {string} msg */
      const setFormErr = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = false;
      };
      if (!raw) return setFormErr("Введите название позы.");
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

/**
 * Регистрирует шторки экрана «Позы» («uploadPhoto» и «poseOptions») в BottomSheet.
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {PosesSheetDeps} deps
 */
export function registerPosesSheetViews(bottomSheet, deps) {
  bottomSheet.registerView("uploadPhoto", (panel, _payload, ctx) =>
    renderUploadPhotoSheet(panel, ctx, deps)
  );
  bottomSheet.registerView("poseOptions", (panel, payload, ctx) =>
    renderPoseOptionsSheet(
      panel,
      typeof payload?.poseId === "string" ? payload.poseId : "",
      ctx,
      deps
    )
  );
}
