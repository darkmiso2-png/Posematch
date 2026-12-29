import { normalizeUiLang, t } from "../core/i18n.js";
import { validateImportJsonFile, validateImportJsonText } from "../core/shareTargetLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { createImportAlertCard } from "./importAlertCard.js";
import { createUiIcon } from "./uiIcons.js";

/**
 * Шторка «Импорт поз» (JSON-код или выбор .json файла).
 * @param {HTMLElement} panel
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {(title: string, subtitle: string, closeAriaLabel: string, onClose: () => void, leadingEl?: HTMLElement | null) => HTMLElement} createSheetHeader
 */
export function renderImportPosesSheetView(panel, ctx, createSheetHeader) {
  const lang = normalizeUiLang(ctx.uiLang);
  const head = createSheetHeader(
    t("set.importPoses", lang),
    t("imp.sheetSub", lang),
    t("imp.closeAria", lang),
    () => ctx.close(true)
  );

  const form = Object.assign(document.createElement("form"), { className: "import-form" });
  const fileInput = Object.assign(document.createElement("input"), {
    type: "file",
    accept: ".json,application/json",
    hidden: true
  });
  const textarea = Object.assign(document.createElement("textarea"), {
    className: "import-textarea",
    rows: 4,
    placeholder: '{"app":"Pozy","poses":[{"id":"...","title":"...","framing":"full"}]}'
  });
  textarea.setAttribute("aria-label", t("imp.placeholder", lang));

  const errorEl = Object.assign(document.createElement("p"), {
    className: "import-error",
    hidden: true
  });
  const alertSlot = Object.assign(document.createElement("div"), {
    className: "upload-feedback-slot",
    hidden: true
  });
  const actions = Object.assign(document.createElement("div"), { className: "sheet-actions" });

  const pickBtn = Object.assign(document.createElement("button"), {
    type: "button",
    className: "act-btn"
  });
  pickBtn.append(
    createUiIcon("upload", 15, 2),
    Object.assign(document.createElement("span"), { textContent: t("imp.pickFile", lang) })
  );
  const submitBtn = Object.assign(document.createElement("button"), {
    type: "submit",
    className: "act-btn act-btn--pearl",
    textContent: t("imp.submit", lang),
    disabled: true
  });

  const clearErrors = () => {
    errorEl.hidden = true;
    errorEl.textContent = "";
    alertSlot.hidden = true;
    alertSlot.replaceChildren();
  };
  /** @param {string} msg */
  const showInlineError = (msg) => {
    clearErrors();
    errorEl.textContent = msg;
    errorEl.hidden = false;
    playErrorThud(true);
    Haptics.tick();
  };
  /** @param {import("./importAlertCard.js").ImportAlertCardOptions} opts */
  const showAlertError = (opts) => {
    clearErrors();
    alertSlot.replaceChildren(createImportAlertCard(opts));
    alertSlot.hidden = false;
    playErrorThud(true);
    Haptics.tick();
  };

  /** @param {string} rawText */
  const runImportText = (rawText) => {
    const check = validateImportJsonText(rawText, lang);
    if (!check.ok) {
      if (check.reason === "size")
        showAlertError({ tone: "danger", title: check.title, desc: check.desc });
      else showInlineError(check.error);
      return;
    }
    const rawRes = ctx.onImportPosesJson(rawText);
    const res =
      typeof rawRes === "boolean"
        ? rawRes
          ? { ok: true, importedCount: 0 }
          : { ok: false, error: "" }
        : rawRes && typeof rawRes === "object" && "ok" in rawRes
          ? rawRes
          : { ok: false, error: "" };
    if (res.ok) return clearErrors();
    if ("quotaExceeded" in res && res.quotaExceeded) {
      return showAlertError({
        tone: "danger",
        title: t("imp.quotaTitle", lang),
        desc: t("imp.quotaDesc", lang),
        ...(ctx.onOpenMyPoses
          ? {
              actionLabel: t("imp.quotaOpenMine", lang),
              onAction: () => (ctx.close(false), ctx.onOpenMyPoses?.())
            }
          : {})
      });
    }
    const reason = "reason" in res && typeof res.reason === "string" ? res.reason : "";
    const errText = "error" in res && typeof res.error === "string" ? res.error : "";
    if (
      reason === "limit" ||
      reason === "size" ||
      errText.includes("200 поз") ||
      errText.includes("5 МБ")
    ) {
      return showAlertError({
        tone: "danger",
        title: t("imp.limitTitle", lang),
        desc: t("imp.limitDesc", lang)
      });
    }
    showInlineError(errText || t("imp.readSheetErr", lang));
  };

  textarea.addEventListener("input", () => {
    clearErrors();
    submitBtn.disabled = !textarea.value.trim();
  });
  pickBtn.addEventListener("click", () => {
    AudioFX.playTick();
    Haptics.tick();
    fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    const fc = validateImportJsonFile(file, lang);
    if (!fc.ok) {
      if (fc.reason === "size") showAlertError({ tone: "danger", title: fc.title, desc: fc.desc });
      else showInlineError(fc.error);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => runImportText(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => showInlineError(t("imp.readFileErr", lang));
    reader.readAsText(file);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (textarea.value.trim()) runImportText(textarea.value);
  });

  actions.append(pickBtn, submitBtn);
  form.append(fileInput, textarea, errorEl, alertSlot, actions);
  panel.append(head, form);
}
