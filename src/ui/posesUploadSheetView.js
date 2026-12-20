import { FRAMING_LABELS } from "../core/constants.js";
import { MIST_COPY, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { createDefaultSkeleton } from "../core/poseMath.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { validatePhotoUploadEntry } from "../core/preCropLogic.js";
import { extractImageFilesFromClipboard } from "../core/shareTargetLogic.js";
import { ALLOWED_PHOTO_ACCEPT } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { loadImageFile } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { createImportAlertCard, createShareNodesIcon } from "./importAlertCard.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";
import { createUiIcon } from "./uiIcons.js";

const [TITLE_IDLE, SUB_IDLE] = ["Выбрать фото из галереи", "Подойдёт любое фото с фигурой"];
const [TITLE_DRAG, SUB_DRAG] = ["Отпусти фото, чтобы продолжить", "Сразу откроется обрезка"];

/** @param {unknown} target */
function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean }} */ (target);
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || Boolean(el.isContentEditable);
}

/**
 * Шторка «Новая поза из фото» (`[0.15]`): выбор из галереи, тихий `paste` на ПК, сноска «Поделиться»,
 * карточки ошибок и переход в Pre-Crop (с fallback на прямой анализ без `deps.openPreCrop`).
 * @param {HTMLElement} panel
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./posesSheetViews.js").PosesSheetDeps} deps
 * @param {Record<string, unknown>} [payload]
 */
export function renderUploadPhotoSheet(panel, ctx, deps, payload = {}) {
  let [processing, disposed] = [false, false];
  const head = buildPoseSheetHead(
    "Новая поза из фото",
    "Снимок остаётся только у тебя",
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
  const feedbackSlot = Object.assign(document.createElement("div"), {
    className: "upload-feedback-slot pose-sheet-error",
    hidden: true
  });
  const dropzone = Object.assign(document.createElement("button"), {
    type: "button",
    className: "upload-dropzone"
  });
  const ic = Object.assign(document.createElement("span"), { className: "upload-dropzone-ic" });
  ic.setAttribute("aria-hidden", "true");
  ic.appendChild(createUiIcon("upload", 20, 1.9));
  const dropTitle = Object.assign(document.createElement("b"), { textContent: TITLE_IDLE });
  const dropSub = Object.assign(document.createElement("span"), { textContent: SUB_IDLE });
  dropzone.append(ic, dropTitle, dropSub);

  const shareTip = Object.assign(document.createElement("p"), { className: "upload-share-tip" });
  shareTip.append(
    createShareNodesIcon(13),
    Object.assign(document.createElement("span"), {
      textContent: "Или отправь фото сюда через «Поделиться»"
    })
  );

  /** @param {import("./importAlertCard.js").ImportAlertCardOptions} opts @param {boolean} [sound] */
  const showAlert = (opts, sound = true) => {
    feedbackSlot.replaceChildren(createImportAlertCard(opts));
    feedbackSlot.hidden = false;
    if (sound) (playErrorThud(true), Haptics.tick());
  };
  const openMyPoses = deps.onOpenMyPoses || ctx.onOpenMyPoses;
  /** @param {unknown} err @param {boolean} [sound] */
  const showPhotoErr = (err, sound = true) => {
    const e = /** @type {{ code?: string, title?: string, desc?: string } | null} */ (err);
    showAlert(
      {
        tone: e?.code === "empty" ? "warn" : "danger",
        title: e?.title || "Этот файл не получится открыть",
        desc: e?.desc || "Подойдёт обычное фото из галереи (до 20 МБ)",
        actionLabel: "Выбрать другое фото",
        onAction: () => {
          if (processing) return;
          AudioFX.playTick();
          Haptics.tick();
          fileInput.click();
        }
      },
      sound
    );
  };
  const resetDrop = () => {
    processing = false;
    fileInput.value = "";
    dropzone.disabled = false;
    dropTitle.textContent = TITLE_IDLE;
    dropSub.textContent = SUB_IDLE;
  };
  /** @param {number | undefined} token */
  const isStale = (token) =>
    disposed ||
    (token !== undefined && Boolean(deps.mistLoader && !deps.mistLoader.isCurrentToken(token)));

  /** @param {File | Blob | null | undefined} file */
  async function processFile(file) {
    if (!file || processing || disposed) return;
    const check = validatePhotoUploadEntry(file);
    if (!check.ok) {
      showPhotoErr({ code: check.reason, title: check.title, desc: check.desc });
      fileInput.value = "";
      return;
    }
    feedbackSlot.hidden = true;
    feedbackSlot.replaceChildren();
    processing = true;
    dropzone.disabled = true;

    if (typeof deps.openPreCrop === "function") {
      dropTitle.textContent = "Открываю фото...";
      const token = deps.mistLoader?.start({ mode: "photo", text: "Открываю фото..." });
      try {
        const loaded = await loadImageFile(file);
        if (isStale(token)) return;
        deps.mistLoader?.hideImmediate(token);
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        ctx.close(false);
        await deps.openPreCrop(loaded);
      } catch (err) {
        deps.mistLoader?.hideImmediate(token);
        if (!disposed) showPhotoErr(err);
      } finally {
        resetDrop();
      }
      return;
    }

    dropTitle.textContent = "Анализ позы на фото...";
    const token = deps.mistLoader?.start({ mode: "photo", text: MIST_COPY.photoAnalyze });
    try {
      const { img, dataUrl, aspect } = await loadImageFile(file);
      if (isStale(token)) return;
      const detected = await detectPoseOnImage(img);
      if (isStale(token)) return;
      const s = deps.getState();
      if (!detected && s.runtime.mpStatus === "loading") {
        deps.mistLoader?.hideImmediate(token);
        showAlert({
          tone: "warn",
          title: "Нейросеть ещё загружается",
          desc: "Попробуй ещё раз через пару секунд"
        });
        return;
      }
      const landmarks = detected || createDefaultSkeleton();
      const worldLandmarks = detected ? getWorldLandmarksForPose(detected) : null;
      ctx.close(false);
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
      if (token !== undefined) {
        deps.mistLoader?.complete(token, { readyText: resolvePhotoReadyText(Boolean(detected)) });
      }
    } catch (err) {
      deps.mistLoader?.hideImmediate(token);
      if (!disposed) showPhotoErr(err);
    } finally {
      resetDrop();
    }
  }

  /** @param {Event} e */
  function handlePaste(e) {
    if (disposed || processing || isEditableTarget(e.target)) return;
    const files = extractImageFilesFromClipboard(/** @type {ClipboardEvent} */ (e).clipboardData);
    if (!files.length) return;
    e.preventDefault?.();
    void processFile(files[0]);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("paste", handlePaste);
  }
  ctx.registerCleanup?.(() => {
    disposed = true;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("paste", handlePaste);
    }
  });

  dropzone.addEventListener("click", () => {
    if (processing) return;
    AudioFX.playTick();
    Haptics.tick();
    fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void processFile(file);
    else fileInput.value = "";
  });
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (processing) return;
    dropzone.classList.add("is-dragover");
    dropTitle.textContent = TITLE_DRAG;
    dropSub.textContent = SUB_DRAG;
  });
  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-dragover");
    if (!processing) ((dropTitle.textContent = TITLE_IDLE), (dropSub.textContent = SUB_IDLE));
  });
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    dropTitle.textContent = TITLE_IDLE;
    dropSub.textContent = SUB_IDLE;
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  });

  if (payload?.initialAlert === "quota") {
    showAlert(
      {
        tone: "danger",
        title: "Мало места для новых поз",
        desc: "Удали пару старых в «Моих», чтобы освободить место",
        ...(openMyPoses
          ? { actionLabel: "Открыть «Мои»", onAction: () => (ctx.close(false), openMyPoses()) }
          : {})
      },
      false
    );
  } else if (payload?.initialAlert && typeof payload.initialAlert === "object") {
    showPhotoErr(payload.initialAlert, false);
  }

  panel.append(head, fileInput, dropzone, feedbackSlot, shareTip);
}
