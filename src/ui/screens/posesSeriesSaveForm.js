import { CUSTOM_POSE_TITLE_MAX_LENGTH } from "../../core/constants.js";
import { normalizeUiLang, t } from "../../core/i18n.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";

/**
 * @typedef {Object} SeriesSaveFormRefs
 * @property {HTMLSpanElement} label
 * @property {HTMLSpanElement} counter
 * @property {HTMLButtonElement} backBtn
 * @property {HTMLInputElement} input
 * @property {HTMLButtonElement} submitBtn
 * @property {HTMLParagraphElement} errEl
 * @property {import("./posesSeriesDock.js").SeriesDockRenderParams} params
 */

/** @type {WeakMap<HTMLFormElement, SeriesSaveFormRefs>} */
const formRefsMap = new WeakMap();

/**
 * @param {number} count
 * @param {unknown} lang
 * @returns {string}
 */
const formatSaveLabel = (count, lang) =>
  t("poses.savePackTitle", lang, { count: pluralPoses(count, lang) });

/** @param {HTMLInputElement} input */
function scheduleFocusAndSelect(input) {
  if (typeof requestAnimationFrame !== "function") return;
  requestAnimationFrame(() => {
    if (input.isConnected === false) return;
    input.focus?.();
    input.select?.();
  });
}

/**
 * Создаёт встроенную форму сохранения серии в «Мои подборки».
 * Выделено из `posesSeriesDock.js` для соблюдения бюджета строк.
 * @param {import("./posesSeriesDock.js").SeriesDockRenderParams} params
 * @returns {HTMLFormElement}
 */
export function buildSeriesSaveForm(params) {
  const { seriesIds, packDraft = "", saveError = "", selectOnMount = false } = params;
  const lang = normalizeUiLang(params.lang);

  const form = document.createElement("form");
  form.className = "series-save-form";

  const head = document.createElement("div");
  head.className = "series-save-head";

  const label = document.createElement("span");
  label.className = "series-save-label tabnum";
  label.textContent = formatSaveLabel(seriesIds.length, lang);

  const headRight = document.createElement("div");
  headRight.className = "series-save-head-right";

  const counter = document.createElement("span");
  counter.className = "series-save-counter tabnum";
  counter.textContent = `${packDraft.length} / ${CUSTOM_POSE_TITLE_MAX_LENGTH}`;

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "series-save-back-btn";
  backBtn.textContent = t("common.back", lang);
  backBtn.addEventListener("click", () => formRefsMap.get(form)?.params.onCancelSavePack?.());

  headRight.append(counter, backBtn);
  head.append(label, headRight);

  const row = document.createElement("div");
  row.className = "series-save-row";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "series-save-input";
  input.placeholder = t("poses.packNamePh", lang);
  input.maxLength = CUSTOM_POSE_TITLE_MAX_LENGTH;
  input.value = packDraft;
  input.setAttribute("aria-label", t("poses.packNameAria", lang));
  input.addEventListener("input", () => {
    counter.textContent = `${input.value.length} / ${CUSTOM_POSE_TITLE_MAX_LENGTH}`;
    formRefsMap.get(form)?.params.onPackDraftChange?.(input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") formRefsMap.get(form)?.params.onCancelSavePack?.();
  });

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "btn-pearl series-save-submit";
  submitBtn.disabled = seriesIds.length === 0;
  submitBtn.textContent = t("common.save", lang);

  const errEl = document.createElement("p");
  errEl.className = "pose-sheet-error";
  errEl.setAttribute("role", "alert");
  errEl.textContent = saveError;
  errEl.hidden = !saveError;

  row.append(input, submitBtn);
  form.append(head, row, errEl);

  formRefsMap.set(form, { label, counter, backBtn, input, submitBtn, errEl, params });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const cur = formRefsMap.get(form)?.params;
    if (!cur || cur.seriesIds.length === 0) return;
    cur.onSubmitSavePack?.(input.value);
  });

  if (selectOnMount) scheduleFocusAndSelect(input);

  return form;
}

/**
 * Обновляет смонтированную форму сохранения серии in-place без пересоздания `<input>`.
 * Сохраняет пользовательский ввод и положение каретки при сбросе ошибки или фоновом `render()`.
 * @param {HTMLFormElement} form
 * @param {import("./posesSeriesDock.js").SeriesDockRenderParams} params
 * @returns {boolean}
 */
export function updateSeriesSaveForm(form, params) {
  const refs = formRefsMap.get(form);
  if (!refs) return false;
  const lang = normalizeUiLang(params.lang);
  refs.params = params;
  refs.label.textContent = formatSaveLabel(params.seriesIds.length, lang);
  refs.backBtn.textContent = t("common.back", lang);
  refs.input.placeholder = t("poses.packNamePh", lang);
  refs.input.setAttribute("aria-label", t("poses.packNameAria", lang));
  refs.submitBtn.textContent = t("common.save", lang);
  refs.submitBtn.disabled = params.seriesIds.length === 0;
  const nextErr = params.saveError || "";
  refs.errEl.textContent = nextErr;
  refs.errEl.hidden = !nextErr;
  if (params.selectOnMount) {
    refs.input.value = params.packDraft || "";
    scheduleFocusAndSelect(refs.input);
  }
  refs.counter.textContent = `${refs.input.value.length} / ${CUSTOM_POSE_TITLE_MAX_LENGTH}`;
  return true;
}
