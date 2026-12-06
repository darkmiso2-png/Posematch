import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";

/**
 * @typedef {Object} SeriesDockRenderParams
 * @property {boolean} seriesMode
 * @property {readonly string[]} seriesIds
 * @property {readonly import("../../core/types.js").PoseReference[]} allPoses
 * @property {boolean} [savingPack]
 * @property {string} [packDraft]
 * @property {string} [saveError]
 * @property {boolean} [scrollChipsToEnd]
 * @property {(poseId: string) => void} onToggleSeriesPose
 * @property {() => void} onCancelSeries
 * @property {() => void} onStartSeries
 * @property {() => void} [onOpenSavePack]
 * @property {() => void} [onCancelSavePack]
 * @property {(draft: string) => void} [onPackDraftChange]
 * @property {(title: string) => void} [onSubmitSavePack]
 */

/**
 * Создаёт встроенную форму сохранения серии в «Мои подборки».
 * @param {SeriesDockRenderParams} params
 * @returns {HTMLFormElement}
 */
function buildSeriesSaveForm(params) {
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

/**
 * Рендерит содержимое нижней плавающей плашки сборщика серии.
 * @param {HTMLElement} dockWrap
 * @param {SeriesDockRenderParams} params
 */
function renderSeriesDock(dockWrap, params) {
  const {
    seriesMode,
    seriesIds,
    allPoses,
    savingPack = false,
    scrollChipsToEnd = false,
    onToggleSeriesPose,
    onCancelSeries,
    onStartSeries,
    onOpenSavePack
  } = params;

  dockWrap.classList.toggle("is-hidden", !seriesMode);
  dockWrap.setAttribute("aria-hidden", String(!seriesMode));

  const dock = document.createElement("div");
  dock.className = "series-dock glass glass--strong opal";

  if (savingPack && seriesMode && seriesIds.length > 0) {
    dock.appendChild(buildSeriesSaveForm(params));
    dockWrap.replaceChildren(dock);
    return;
  }

  const top = document.createElement("div");
  top.className = "series-dock-top";

  const chips = document.createElement("div");
  chips.className = "series-chips";
  chips.setAttribute("role", "list");
  chips.setAttribute("aria-label", "Выбранные позы в серии");

  if (seriesIds.length === 0) {
    const hint = document.createElement("span");
    hint.className = "series-hint-empty";
    hint.textContent = "Выбирай позы по порядку (1, 2, 3…)";
    chips.appendChild(hint);
  } else {
    seriesIds.forEach((id, idx) => {
      const pose = allPoses.find((p) => p.id === id);
      if (!pose) return;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "series-chip";
      chip.setAttribute("aria-label", `Убрать №${idx + 1} «${pose.name}» из серии`);
      const num = document.createElement("span");
      num.className = "series-chip-num tabnum";
      num.textContent = String(idx + 1);
      const name = document.createElement("span");
      name.textContent = pose.name;
      chip.append(num, name);
      chip.addEventListener("click", () => onToggleSeriesPose(id));
      chips.appendChild(chip);
    });
  }

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "series-cancel-btn";
  cancelBtn.textContent = "Отмена";
  cancelBtn.addEventListener("click", onCancelSeries);

  top.append(chips, cancelBtn);

  const actions = document.createElement("div");
  actions.className = "series-dock-actions";

  const savePackBtn = document.createElement("button");
  savePackBtn.type = "button";
  savePackBtn.className = "series-save-btn";
  savePackBtn.disabled = seriesIds.length === 0;
  savePackBtn.appendChild(createUiIcon("layers", 14, 1.9));
  const saveLabel = document.createElement("span");
  saveLabel.textContent = "В подборки";
  savePackBtn.appendChild(saveLabel);
  savePackBtn.addEventListener("click", () => {
    if (seriesIds.length === 0) return;
    onOpenSavePack?.();
  });

  const ctaBtn = document.createElement("button");
  ctaBtn.type = "button";
  ctaBtn.className = "btn-pearl series-cta-btn tabnum";
  ctaBtn.disabled = seriesIds.length === 0;
  ctaBtn.textContent = `Снимать (${seriesIds.length}) →`;
  ctaBtn.addEventListener("click", onStartSeries);

  actions.append(savePackBtn, ctaBtn);
  dock.append(top, actions);
  dockWrap.replaceChildren(dock);

  if (scrollChipsToEnd) {
    chips.scrollLeft = chips.scrollWidth || 0;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        chips.scrollLeft = chips.scrollWidth || 0;
      });
    }
  }
}

/**
 * Создаёт контроллер дока сборки серии (управляет состоянием inline-сохранения в «Мои подборки»).
 * @param {HTMLElement} dockWrap
 * @param {{
 *   getState: () => import("../../core/types.js").AppState,
 *   toggleSeriesPose: (poseId: string) => void,
 *   clearSeriesSelection: () => void,
 *   startPoseQueue: (ids: readonly string[]) => void,
 *   navigateTo: (screen: import("../../core/types.js").ScreenId) => void,
 *   addCustomUserPack: (title: string, poses: readonly import("../../core/types.js").PoseReference[]) => { ok: true, pack: import("../../core/ideasTypes.js").UserPack } | { ok: false, error: string },
 *   setHubFilter: (filter: import("../../core/types.js").HubFilter) => void,
 *   setHubFavOnly: (favOnly: boolean) => void,
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: string }) => void
 * }} deps
 */
export function createSeriesDockController(dockWrap, deps) {
  let savingPack = false;
  let packDraft = "";
  let saveError = "";
  let prevSeriesLen = 0;

  /** @param {import("../../core/types.js").AppState} s */
  const catalogOf = (s) => [...s.savedCalibrations, ...s.presets];

  function resetForm() {
    savingPack = false;
    packDraft = "";
    saveError = "";
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    if (!state.seriesMode || state.seriesIds.length === 0) resetForm();
    const nextLen = state.seriesMode ? state.seriesIds.length : 0;
    const scrollChipsToEnd = state.seriesMode && nextLen > prevSeriesLen;
    prevSeriesLen = nextLen;
    renderSeriesDock(dockWrap, {
      seriesMode: state.seriesMode,
      seriesIds: state.seriesIds,
      allPoses: catalogOf(state),
      savingPack,
      packDraft,
      saveError,
      scrollChipsToEnd,
      onToggleSeriesPose: (id) => {
        AudioFX.playTick();
        Haptics.tick();
        deps.toggleSeriesPose(id);
      },
      onCancelSeries: () => {
        AudioFX.softDismiss();
        Haptics.tick();
        resetForm();
        deps.clearSeriesSelection();
      },
      onStartSeries: () => {
        const ids = deps.getState().seriesIds;
        if (ids.length === 0) return;
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        resetForm();
        deps.startPoseQueue(ids);
        deps.navigateTo("camera");
      },
      onOpenSavePack: () => {
        const s = deps.getState();
        if (s.seriesIds.length === 0) return;
        AudioFX.playTick();
        Haptics.tick();
        savingPack = true;
        packDraft = `Подборка · ${pluralPoses(s.seriesIds.length)}`;
        saveError = "";
        render(s);
      },
      onCancelSavePack: () => {
        AudioFX.softDismiss();
        Haptics.tick();
        savingPack = false;
        saveError = "";
        render(deps.getState());
      },
      onPackDraftChange: (draft) => {
        packDraft = draft;
        if (saveError) {
          saveError = "";
          render(deps.getState());
        }
      },
      onSubmitSavePack: (title) => {
        const s = deps.getState();
        const catalog = catalogOf(s);
        const picked = s.seriesIds
          .map((id) => catalog.find((item) => item.id === id) || null)
          .filter((item) => item !== null);
        const res = deps.addCustomUserPack(title, picked);
        if (!res.ok) {
          saveError = res.error;
          render(s);
          return;
        }
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        resetForm();
        deps.clearSeriesSelection();
        deps.setHubFilter("all");
        deps.setHubFavOnly(false);
        deps.onToast?.(`Сохранено в «Мои подборки»: «${res.pack.title}»`, { star: true });
      }
    });
  }

  return { render };
}
