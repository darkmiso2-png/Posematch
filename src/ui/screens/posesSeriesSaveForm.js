import { pluralPoses } from "../../core/poseCatalogLogic.js";

/**
 * Создаёт встроенную форму сохранения серии в «Мои подборки».
 * Выделено из `posesSeriesDock.js` для соблюдения бюджета строк.
 * @param {import("./posesSeriesDock.js").SeriesDockRenderParams} params
 * @returns {HTMLFormElement}
 */
export function buildSeriesSaveForm(params) {
  const {
    seriesIds,
    packDraft = "",
    saveError = "",
    onCancelSavePack,
    onPackDraftChange,
    onSubmitSavePack
  } = params;

  const form = document.createElement("form");
  form.className = "series-save-form";

  const head = document.createElement("div");
  head.className = "series-save-head";

  const label = document.createElement("span");
  label.className = "series-save-label tabnum";
  label.textContent = `Сохранить в «Мои подборки» · ${pluralPoses(seriesIds.length)}`;

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "series-cancel-btn series-save-back-btn";
  backBtn.textContent = "Назад";
  backBtn.addEventListener("click", () => onCancelSavePack?.());

  head.append(label, backBtn);

  const row = document.createElement("div");
  row.className = "series-save-row";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "series-save-input";
  input.placeholder = "Название подборки...";
  input.maxLength = 28;
  input.value = packDraft;
  input.setAttribute("aria-label", "Название подборки");
  input.addEventListener("input", () => onPackDraftChange?.(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") onCancelSavePack?.();
  });

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "btn-pearl series-save-submit";
  submitBtn.disabled = seriesIds.length === 0;
  submitBtn.textContent = "Сохранить";

  row.append(input, submitBtn);
  form.append(head, row);

  if (saveError) {
    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.textContent = saveError;
    form.appendChild(errEl);
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (seriesIds.length === 0) return;
    onSubmitSavePack?.(input.value);
  });

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      input.focus?.();
      input.select?.();
    });
  }

  return form;
}
