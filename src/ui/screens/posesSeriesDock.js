import { normalizeUiLang, t } from "../../core/i18n.js";
import { getLocalizedPoseName } from "../../core/i18nCatalogEn.js";
import { pluralPoses } from "../../core/poseCatalogLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { playErrorThud } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import { createUiIcon } from "../uiIcons.js";
import { buildSeriesSaveForm, updateSeriesSaveForm } from "./posesSeriesSaveForm.js";

/**
 * @typedef {Object} SeriesDockRenderParams
 * @property {boolean} seriesMode
 * @property {readonly string[]} seriesIds
 * @property {readonly import("../../core/types.js").PoseReference[]} allPoses
 * @property {import("../../core/types.js").UiLang} [lang]
 * @property {boolean} [savingPack]
 * @property {boolean} [selectOnMount]
 * @property {string} [packDraft]
 * @property {string} [saveError]
 * @property {boolean} [scrollChipsToEnd]
 * @property {(poseId: string) => void} onToggleSeriesPose
 * @property {() => void} onStartSeries
 * @property {() => void} [onOpenSavePack]
 * @property {() => void} [onCancelSavePack]
 * @property {(draft: string) => void} [onPackDraftChange]
 * @property {(title: string) => void} [onSubmitSavePack]
 */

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
    onStartSeries,
    onOpenSavePack
  } = params;
  const lang = normalizeUiLang(params.lang);

  dockWrap.classList.toggle("is-hidden", !seriesMode);
  dockWrap.setAttribute("aria-hidden", String(!seriesMode));

  if (savingPack && seriesMode && seriesIds.length > 0) {
    const existingForm = /** @type {HTMLFormElement | null} */ (
      dockWrap.querySelector(".series-save-form")
    );
    if (existingForm && updateSeriesSaveForm(existingForm, params)) {
      return;
    }
    const saveDock = document.createElement("div");
    saveDock.className = "series-dock glass glass--strong opal";
    saveDock.appendChild(buildSeriesSaveForm(params));
    dockWrap.replaceChildren(saveDock);
    return;
  }

  const dock = document.createElement("div");
  dock.className = "series-dock glass glass--strong opal";

  const top = document.createElement("div");
  top.className = "series-dock-top";

  const chips = document.createElement("div");
  chips.className = "series-chips";
  chips.setAttribute("role", "list");
  chips.setAttribute("aria-label", t("poses.seriesListAria", lang));

  if (seriesIds.length === 0) {
    const hint = document.createElement("span");
    hint.className = "series-hint-empty";
    hint.textContent = t("poses.seriesEmpty", lang);
    chips.appendChild(hint);
  } else {
    seriesIds.forEach((id, idx) => {
      const pose = allPoses.find((p) => p.id === id);
      if (!pose) return;
      const poseName = getLocalizedPoseName(pose, lang) || pose.name;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "series-chip";
      chip.setAttribute(
        "aria-label",
        t("poses.seriesRemove", lang, { n: idx + 1, name: poseName })
      );
      const num = document.createElement("span");
      num.className = "series-chip-num tabnum";
      num.textContent = String(idx + 1);
      const name = document.createElement("span");
      name.textContent = poseName;
      chip.append(num, name);
      chip.addEventListener("click", () => onToggleSeriesPose(id));
      chips.appendChild(chip);
    });
  }

  top.append(chips);

  const actions = document.createElement("div");
  actions.className = "series-dock-actions";

  const savePackBtn = document.createElement("button");
  savePackBtn.type = "button";
  savePackBtn.className = "series-save-btn";
  savePackBtn.disabled = seriesIds.length === 0;
  savePackBtn.appendChild(createUiIcon("layers", 14, 1.9));
  const saveLabel = document.createElement("span");
  saveLabel.textContent = t("poses.toPacks", lang);
  savePackBtn.appendChild(saveLabel);
  savePackBtn.addEventListener("click", () => {
    if (seriesIds.length === 0) return;
    onOpenSavePack?.();
  });

  const ctaBtn = document.createElement("button");
  ctaBtn.type = "button";
  ctaBtn.className = "btn-pearl series-cta-btn tabnum";
  ctaBtn.disabled = seriesIds.length === 0;
  ctaBtn.textContent = t("poses.shootN", lang, { n: seriesIds.length });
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
 *   onToast?: (text: string, opts?: { star?: boolean, tone?: "default" | "error" }) => void
 * }} deps
 */
export function createSeriesDockController(dockWrap, deps) {
  let savingPack = false;
  let selectOnMount = false;
  let packDraft = "";
  let saveError = "";
  let prevSeriesLen = 0;
  let vvAttached = false;

  function syncVisualViewportOffset() {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const offset = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    dockWrap.style.setProperty("--vv-bottom-offset", `${offset}px`);
  }

  function attachVisualViewport() {
    if (vvAttached) {
      syncVisualViewportOffset();
      return;
    }
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    vvAttached = true;
    vv.addEventListener("resize", syncVisualViewportOffset);
    vv.addEventListener("scroll", syncVisualViewportOffset);
    syncVisualViewportOffset();
  }

  function detachVisualViewport() {
    if (vvAttached) {
      const vv = typeof window !== "undefined" ? window.visualViewport : null;
      vv?.removeEventListener("resize", syncVisualViewportOffset);
      vv?.removeEventListener("scroll", syncVisualViewportOffset);
      vvAttached = false;
    }
    dockWrap.style.setProperty("--vv-bottom-offset", "0px");
  }

  /** @param {import("../../core/types.js").AppState} s */
  const catalogOf = (s) => [...s.savedCalibrations, ...s.presets];

  function resetForm() {
    savingPack = false;
    selectOnMount = false;
    packDraft = "";
    saveError = "";
    detachVisualViewport();
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    if (!state.seriesMode || state.seriesIds.length === 0) resetForm();
    if (savingPack && state.seriesMode && state.seriesIds.length > 0) {
      attachVisualViewport();
    } else {
      detachVisualViewport();
    }
    const shouldSelectOnMount = selectOnMount;
    selectOnMount = false;
    const nextLen = state.seriesMode ? state.seriesIds.length : 0;
    const scrollChipsToEnd = state.seriesMode && nextLen > prevSeriesLen;
    prevSeriesLen = nextLen;
    renderSeriesDock(dockWrap, {
      seriesMode: state.seriesMode,
      seriesIds: state.seriesIds,
      allPoses: catalogOf(state),
      lang: normalizeUiLang(state.settings?.lang),
      savingPack,
      selectOnMount: shouldSelectOnMount,
      packDraft,
      saveError,
      scrollChipsToEnd,
      onToggleSeriesPose: (id) => {
        deps.toggleSeriesPose(id);
        const after = deps.getState().seriesIds;
        const added = after.includes(id);
        AudioFX.seriesStep(after.length, added, true);
        Haptics.tick();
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
        const lang = normalizeUiLang(s.settings?.lang);
        AudioFX.playTick();
        Haptics.tick();
        savingPack = true;
        selectOnMount = true;
        packDraft = t("packs.defaultTitle", lang, { count: pluralPoses(s.seriesIds.length, lang) });
        saveError = "";
        render(s);
      },
      onCancelSavePack: () => {
        AudioFX.softDismiss();
        Haptics.tick();
        savingPack = false;
        selectOnMount = false;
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
          playErrorThud(true);
          Haptics.tick();
          render(s);
          return;
        }
        const lang = normalizeUiLang(s.settings?.lang);
        AudioFX.opticalDroplet(true);
        Haptics.tap();
        resetForm();
        deps.clearSeriesSelection();
        deps.setHubFilter("all");
        deps.setHubFavOnly(false);
        deps.onToast?.(t("poses.savedPack", lang, { title: res.pack.title }), { star: true });
      }
    });
  }

  function cleanup() {
    resetForm();
  }

  return { render, cleanup };
}
