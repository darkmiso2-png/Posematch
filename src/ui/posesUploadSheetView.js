import { normalizeUiLang, t } from "../core/i18n.js";
import { getMistCopy, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { validatePhotoUploadEntry } from "../core/preCropLogic.js";
import { extractImageFilesFromClipboard } from "../core/shareTargetLogic.js";
import { PHOTO_FILE_INPUT_ACCEPT } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playMentorTip } from "../services/audioFxBasket2.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { loadImageFile } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import {
  buildImportedPoseReference,
  runImportPoseCascade
} from "../services/importPoseCascadeService.js";
import { createImportAlertCard } from "./importAlertCard.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";
import { createSquircleMascot } from "./squircleMascot.js";
import { createUiIcon } from "./uiIcons.js";

/** @param {unknown} target */
function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean }} */ (target);
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || Boolean(el.isContentEditable);
}

/**
 * Шторка «Новая поза из фото» (`v1.3` Компромисс C): 1 Opal-карточка галереи, 1 живая строка Пози,
 * тихий `paste` на ПК, drag-and-drop, inline-ошибки и переход в Pre-Crop (или каскад-fallback).
 * @param {HTMLElement} panel
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {import("./posesSheetViews.js").PosesSheetDeps} deps
 * @param {Record<string, unknown>} [payload]
 */
export function renderUploadPhotoSheet(panel, ctx, deps, payload = {}) {
  const lang = normalizeUiLang(ctx.uiLang || deps.getState().settings.lang);
  const [titleIdle, subIdle] = [t("poses.upPickTitle", lang), t("poses.upPickSub", lang)];
  const [titleDrag, subDrag] = [t("poses.upDropTitle", lang), t("poses.upDropSub", lang)];
  const mentorTips = [t("poses.upPrivNote", lang), t("poses.upPrivSub", lang)];
  let [processing, disposed, tipIdx] = [false, false, 0];
  const head = buildPoseSheetHead(
    t("poses.upTitle", lang),
    "",
    () => ctx.close(true),
    t("common.close", lang)
  );
  head.classList.add("upload-sheet-head");
  const titleNode = head.querySelector("b");
  if (titleNode) {
    titleNode.className = "upload-sheet-title";
    head.querySelector(".pose-opt-info")?.replaceChildren(titleNode);
  }

  const fileInput = Object.assign(document.createElement("input"), {
    type: "file",
    accept: PHOTO_FILE_INPUT_ACCEPT,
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
  ic.appendChild(createUiIcon("gallery", 23, 1.8));
  const dropTitle = Object.assign(document.createElement("b"), { textContent: titleIdle });
  const dropSub = Object.assign(document.createElement("span"), { textContent: subIdle });
  dropzone.append(ic, dropTitle, dropSub);

  const whisperBtn = Object.assign(document.createElement("button"), {
    type: "button",
    className: "upload-pozy-whisper"
  });
  whisperBtn.setAttribute("aria-pressed", "false");
  const mascotSlot = Object.assign(document.createElement("span"), {
    className: "upload-pozy-slot"
  });
  mascotSlot.setAttribute("aria-hidden", "true");
  const mascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "happy"
  });
  mascotSlot.appendChild(mascot.el);
  const whisperText = Object.assign(document.createElement("span"), {
    className: "upload-pozy-text",
    textContent: mentorTips[0]
  });
  whisperBtn.append(mascotSlot, whisperText);
  whisperBtn.addEventListener("click", () => {
    tipIdx = (tipIdx + 1) % mentorTips.length;
    const isExplaining = tipIdx === 1;
    whisperText.textContent = mentorTips[tipIdx];
    whisperBtn.classList.toggle("is-explaining", isExplaining);
    whisperBtn.setAttribute("aria-pressed", String(isExplaining));
    mascot.update({ fixedExpression: isExplaining ? "wink" : "happy" });
    playMentorTip(true);
    Haptics.tick();
  });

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
        title: e?.title || t("photo.openFailTitle", lang),
        desc: e?.desc || t("photo.galleryHint", lang),
        actionLabel: t("poses.upPickOther", lang),
        onAction: () => {
          if (processing) return;
          AudioFX.unlock(true);
          AudioFX.playTick(1.06);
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
    dropTitle.textContent = titleIdle;
    dropSub.textContent = subIdle;
  };
  /** @param {number | undefined} token */
  const isStale = (token) =>
    disposed ||
    (token !== undefined && Boolean(deps.mistLoader && !deps.mistLoader.isCurrentToken(token)));

  /** @param {File | Blob | null | undefined} file */
  async function processFile(file) {
    if (!file || processing || disposed) return;
    const check = validatePhotoUploadEntry(file, lang);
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
      const openingText = t("poses.upOpening", lang);
      dropTitle.textContent = openingText;
      const token = deps.mistLoader?.start({ mode: "photo", text: openingText });
      try {
        const loaded = await loadImageFile(file, { lang });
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

    const analyzeText = getMistCopy("photoAnalyze", lang);
    dropTitle.textContent = analyzeText;
    const token = deps.mistLoader?.start({ mode: "photo", text: analyzeText });
    try {
      const loaded = await loadImageFile(file, { lang });
      if (isStale(token)) return;
      const cascade = await runImportPoseCascade(loaded.img, {
        aspect: loaded.aspect,
        isStale: () => isStale(token),
        isMpLoading: () => deps.getState().runtime.mpStatus === "loading"
      });
      if (isStale(token) || cascade.kind === "stale") return;
      if (cascade.kind === "mp_loading") {
        deps.mistLoader?.hideImmediate(token);
        showAlert({
          tone: "warn",
          title: t("poses.upAiWait", lang),
          desc: t("poses.upAiWaitSub", lang)
        });
        return;
      }
      const s = deps.getState();
      const ref = buildImportedPoseReference(
        loaded,
        cascade,
        s.savedCalibrations,
        `upload-${Date.now()}`
      );
      if (lang === "EN") {
        ref.name = resolveUploadedPoseName("", s.savedCalibrations, "EN");
      }
      if (cascade.kind === "no_human_detected") {
        deps.mistLoader?.hideImmediate(token);
        AudioFX.softDismiss();
        Haptics.tick();
        ctx.close(false);
        deps.openCalibrationDraft(ref);
        return;
      }
      ctx.close(false);
      deps.openCalibrationDraft(ref);
      if (token !== undefined) {
        deps.mistLoader?.complete(token, {
          readyText: resolvePhotoReadyText(true, cascade.kind, lang)
        });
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
    mascot.destroy();
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("paste", handlePaste);
    }
  });

  dropzone.addEventListener("click", () => {
    if (processing) return;
    AudioFX.unlock(true);
    AudioFX.playTick(1.06);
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
    dropTitle.textContent = titleDrag;
    dropSub.textContent = subDrag;
  });
  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-dragover");
    if (!processing) ((dropTitle.textContent = titleIdle), (dropSub.textContent = subIdle));
  });
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    dropTitle.textContent = titleIdle;
    dropSub.textContent = subIdle;
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  });

  if (payload?.initialAlert === "quota") {
    showAlert(
      {
        tone: "danger",
        title: t("imp.quotaTitle", lang),
        desc: t("imp.quotaDesc", lang),
        ...(openMyPoses
          ? {
              actionLabel: t("imp.quotaOpenMine", lang),
              onAction: () => (ctx.close(false), openMyPoses())
            }
          : {})
      },
      false
    );
  } else if (payload?.initialAlert && typeof payload.initialAlert === "object") {
    showPhotoErr(payload.initialAlert, false);
  }

  panel.append(head, fileInput, dropzone, feedbackSlot, whisperBtn);
}
