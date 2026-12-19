import { FRAMING_LABELS } from "../core/constants.js";
import { MIST_COPY, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { createDefaultSkeleton } from "../core/poseMath.js";
import { ALLOWED_PHOTO_ACCEPT, validateUploadPhotoMime } from "../core/trackingModeLogic.js";
import { loadImageFile } from "../services/cameraService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Рендерит содержимое шторки «Новая поза из фото» (загрузка изображения с устройства и анализ позы).
 * @param {HTMLElement} panel
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./posesSheetViews.js").PosesSheetDeps} deps
 */
export function renderUploadPhotoSheet(panel, ctx, deps) {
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
    accept: ALLOWED_PHOTO_ACCEPT,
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
    const mimeCheck = validateUploadPhotoMime(file);
    if (!mimeCheck.ok) {
      showErr(mimeCheck.error);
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
      // Авто-имя «Моя поза N» по сохранённым позам, никогда не подставляем сырое file.name
      deps.openCalibrationDraft({
        id: `upload-${Date.now()}`,
        name: resolveUploadedPoseName("", s.savedCalibrations),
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
        trackingMode: detected ? "skeleton" : "silhouette",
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
