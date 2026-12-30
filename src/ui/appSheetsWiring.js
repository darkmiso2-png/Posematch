import { t } from "../core/i18n.js";
import { formatExportToastText, serializePosesCollection } from "../core/poseTransferLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { copyTextSafe } from "../services/clipboardService.js";
import { Haptics } from "../services/hapticsService.js";
import { getShareBaseUrl } from "../services/nativeEntryService.js";
import {
  addCustomUserPack,
  addIdeaPack,
  addIdeaSetPose,
  clearIdeaSet,
  deleteCustomPose,
  getState,
  importPosesCollection,
  importSharedPose,
  navigateTo,
  openCalibrationDraft,
  removeIdeaSetPose,
  removeUserPack,
  renameCustomPose,
  saveImportedPoseBatch,
  setActiveReference,
  setHubFavOnly,
  setHubFilter,
  startPoseQueue,
  toggleIdeaSetPose,
  updateSettings
} from "../state/store.js";
import { createBottomSheetController } from "./bottomSheet.js";
import { createIdeasSheetHandlers } from "./ideasSheetHandlers.js";
import { registerIdeasSheetViews } from "./ideasSheetViews.js";
import { createImportFlowController } from "./importFlowController.js";
import {
  handleStartupIdeaPoseOpen,
  handleStartupQrPoseImport,
  registerPoseQrSheetView
} from "./poseQrSheetView.js";
import { registerPosesSheetViews } from "./posesSheetViews.js";
import { registerShareTargetSheetView } from "./shareTargetSheetView.js";

/**
 * Монтирует единый `BottomSheet`, контроллер импорта (`[0.12]`/`[0.15]`) и все шторки приложения.
 * Вынесено из `src/main.js` для удержания бюджета строк и чистоты точки входа.
 * @param {{
 *   sheetEl: HTMLElement | null,
 *   preCropEl: HTMLElement | null,
 *   mistLoader: import("../core/types.js").MistLoaderController | null,
 *   onBeforeOpenSheet: () => void,
 *   onToast: (text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void
 * }} deps
 */
export function createAppSheetsWiring(deps) {
  /** @type {ReturnType<typeof createBottomSheetController> | null} */
  let bottomSheet = null;
  /** @type {ReturnType<typeof createImportFlowController> | null} */
  let importFlow = null;

  bottomSheet = deps.sheetEl
    ? createBottomSheetController({
        container: deps.sheetEl,
        getUiLang: () => getState().settings.lang,
        onBeforeOpen: deps.onBeforeOpenSheet,
        onSelectUiLang: (lang) => {
          AudioFX.playTick();
          Haptics.tick();
          const res = updateSettings({ lang });
          bottomSheet?.close(false);
          if (!res.ok && res.quotaExceeded) {
            deps.onToast(res.error || t("set.saveErr", getState().settings.lang), {
              tone: "error"
            });
          }
        },
        onImportPosesJson: (rawJson) =>
          importFlow?.handleImportPosesJson(rawJson) ?? {
            ok: false,
            error: t("imp.unavail", getState().settings.lang)
          },
        onOpenMyPoses: () => importFlow?.handleOpenMyPoses()
      })
    : null;

  importFlow = createImportFlowController({
    preCropContainer: deps.preCropEl,
    getState,
    importPosesCollection,
    openCalibrationDraft,
    saveImportedPoseBatch,
    setHubFilter,
    setHubFavOnly,
    navigateTo,
    closeSheet: (explicit) => bottomSheet?.close(explicit),
    openSheet: (kind, payload) => Boolean(bottomSheet?.open(kind, payload)),
    isSheetOpen: () => Boolean(bottomSheet?.isOpen()),
    onToast: deps.onToast,
    mistLoader: deps.mistLoader
  });

  const ideasSheetHandlers = createIdeasSheetHandlers({
    getState,
    addIdeaPack,
    addCustomUserPack,
    clearIdeaSet,
    removeUserPack,
    startPoseQueue,
    setActiveReference,
    navigateTo,
    closeSheet: () => bottomSheet?.close(false),
    onToast: deps.onToast
  });

  if (bottomSheet) {
    registerPosesSheetViews(bottomSheet, {
      getState,
      openCalibrationDraft,
      renameCustomPose,
      deleteCustomPose,
      openPreCrop: importFlow.openPreCrop,
      onOpenMyPoses: importFlow.handleOpenMyPoses,
      onOpenShareQr: (poseId) => bottomSheet?.open("poseQr", { poseId }),
      onToast: (text) => deps.onToast(text),
      mistLoader: deps.mistLoader
    });
    registerShareTargetSheetView(bottomSheet, {
      onConfirmFiles: importFlow.handleShareTargetConfirm,
      onOpenUploadSheet: () => bottomSheet?.open("uploadPhoto")
    });
    registerPoseQrSheetView(bottomSheet, {
      getState,
      getShareBaseUrl,
      onToast: deps.onToast
    });
    registerIdeasSheetViews(bottomSheet, {
      getState,
      onAddIdeaPack: (pack) => ideasSheetHandlers.handleAddIdeaPack(pack, false),
      onShootIdeaPack: (pack) => ideasSheetHandlers.handleShootIdeaPack(pack),
      onShootUserPack: ideasSheetHandlers.handleShootUserPack,
      onRemoveUserPack: (packId) => ideasSheetHandlers.handleRemoveUserPack(packId),
      onAddIdeaSetPose: addIdeaSetPose,
      onRemoveIdeaSetPose: removeIdeaSetPose,
      onToggleIdeaSetPose: toggleIdeaSetPose,
      onShootSinglePose: ideasSheetHandlers.handleShootSinglePose,
      onShootIdeaSet: ideasSheetHandlers.handleShootIdeaSet,
      onSaveIdeaSet: ideasSheetHandlers.handleSaveIdeaSet,
      onSetActiveReference: setActiveReference
    });
  }

  /** @param {boolean} [fileSaved] */
  function exportPosesToClipboard(fileSaved = false) {
    const s = getState();
    const collection = [...s.presets, ...s.savedCalibrations];
    const json = serializePosesCollection(collection);
    void copyTextSafe(json).then((ok) => {
      const lang = getState().settings.lang;
      if (ok) {
        AudioFX.opticalDroplet(true);
        Haptics.tick();
        deps.onToast(formatExportToastText(collection.length, lang), { star: true });
      } else if (fileSaved) {
        AudioFX.opticalDroplet(true);
        Haptics.tick();
        deps.onToast(t("imp.savedFile", lang), { star: true });
      } else {
        playErrorThud(true);
        Haptics.tick();
        deps.onToast(t("imp.copyErr", lang), { tone: "error" });
      }
    });
  }

  /**
   * Разбирает и применяет входящий диплинк `#pose=` или `#idea=`.
   * @param {string} locationHref
   * @param {(nextUrl: string) => void} replaceUrl
   */
  function runDeepLinkImport(locationHref, replaceUrl) {
    const lang = getState().settings.lang;
    const qrRes = handleStartupQrPoseImport({
      locationHref,
      replaceUrl,
      importSharedPose,
      setMirrorRef: (mirrored) => updateSettings({ mirrorRef: mirrored }),
      onToast: deps.onToast,
      lang
    });
    if (qrRes.handled) return qrRes;
    return handleStartupIdeaPoseOpen({
      locationHref,
      replaceUrl,
      navigateToIdeas: () => navigateTo("ideas"),
      openIdeaPoseDetail: (packId, poseId) =>
        bottomSheet?.open("ideaPoseDetail", { packId, poseId, fromDeepLink: true }),
      onToast: deps.onToast,
      lang
    });
  }

  /**
   * Обрабатывает входящий нативный deep link без cross-origin `history.replaceState`.
   * @param {string} url
   */
  function handleIncomingDeepLinkUrl(url) {
    if (typeof url !== "string" || !url.trim()) return { handled: false };
    return runDeepLinkImport(url, () => {});
  }

  /**
   * Открывает шторку `shareTarget` для входящей пачки фото Android Share Intent.
   * @param {import("../services/nativeEntryService.js").NativeSharedPhotosResult | null | undefined} result
   */
  function handleNativeSharedPhotos(result) {
    if (!result || typeof result !== "object") return false;
    if (Array.isArray(result.files) && result.files.length > 0) {
      importFlow?.openNativeShareTarget(result.files, null);
      return true;
    }
    if (result.rejectedReason) {
      importFlow?.openNativeShareTarget([], result.rejectedReason);
      return true;
    }
    return false;
  }

  function runStartupImports() {
    runDeepLinkImport(window.location.href, (nextUrl) =>
      window.history.replaceState(null, "", nextUrl)
    );
    void importFlow?.handleStartupShareTarget({
      locationHref: window.location.href,
      replaceUrl: (nextUrl) => window.history.replaceState(null, "", nextUrl)
    });
  }

  return {
    bottomSheet,
    importFlow,
    ideasSheetHandlers,
    exportPosesToClipboard,
    runStartupImports,
    handleIncomingDeepLinkUrl,
    handleNativeSharedPhotos
  };
}
