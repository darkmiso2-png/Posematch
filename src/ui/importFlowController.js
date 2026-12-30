/**
 * Оркестратор импорта фото (Pre-Crop одной позы, JSON и PWA Web Share Target).
 */
import { normalizeUiLang, t } from "../core/i18n.js";
import { getMistCopy, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { isFullCropRect } from "../core/preCropLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { loadImageFile } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import { cropImageToLoadedResult } from "../services/imageFileService.js";
import {
  buildImportedPoseReference,
  runImportPoseCascade
} from "../services/importPoseCascadeService.js";
import { createImportJsonHandlers } from "./importJsonHandler.js";
import { createPreCropOverlay } from "./preCropOverlay.js";

/**
 * @typedef {Object} ImportFlowControllerDeps
 * @property {HTMLElement | null} preCropContainer
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(rawJson: string, lang?: unknown) => import("../core/shareTargetLogic.js").ImportPosesJsonResult} importPosesCollection
 * @property {(ref: import("../core/types.js").PoseReference) => void} openCalibrationDraft
 * @property {(poses: readonly import("../core/types.js").PoseReference[]) => { ok: true, savedCount: number, poses: import("../core/types.js").PoseReference[] } | { ok: false, error: string, quotaExceeded?: boolean }} saveImportedPoseBatch
 * @property {(filter: import("../core/types.js").HubFilter) => void} setHubFilter
 * @property {(favOnly: boolean) => void} setHubFavOnly
 * @property {(screen: import("../core/types.js").ScreenId) => void} navigateTo
 * @property {(explicit?: boolean) => void} closeSheet
 * @property {(kind: string, payload?: Record<string, unknown>) => boolean} openSheet
 * @property {() => boolean} [isSheetOpen]
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 * @property {import("../core/types.js").MistLoaderController | null} [mistLoader]
 * @property {(visible: boolean) => void} [onPreCropVisibilityChange]
 */

/** @param {unknown} v @returns {v is import("../services/imageFileService.js").LoadedImageResult} */
const isLoadedResult = (v) =>
  Boolean(v && typeof v === "object" && "img" in v && "dataUrl" in v && "aspect" in v);

/**
 * Создаёт контроллер импорта фото (Pre-Crop + честный каскад), JSON и Web Share Target.
 * @param {ImportFlowControllerDeps} deps
 */
export function createImportFlowController(deps) {
  let flowSeq = 0;
  const getLang = () => normalizeUiLang(deps.getState().settings.lang);
  const { handleImportPosesJson, handleStartupShareTarget } = createImportJsonHandlers(deps);

  const handleOpenMyPoses = () => {
    preCrop?.close(false);
    deps.closeSheet(false);
    deps.setHubFavOnly(false);
    deps.setHubFilter("mine");
    deps.navigateTo("hub");
  };

  /** @param {number} seq @param {number | undefined} token @param {number} [pcSeq] */
  const isStepAlive = (seq, token, pcSeq) => {
    if (seq !== flowSeq) return false;
    if (token !== undefined && deps.mistLoader && !deps.mistLoader.isCurrentToken(token))
      return false;
    if (pcSeq !== undefined && preCrop && preCrop.getSessionSeq() !== pcSeq) return false;
    return true;
  };

  /** @param {number} seq @param {boolean} [clearPreCropBusy] */
  const cancelFlow =
    (seq, clearPreCropBusy = false) =>
    () => {
      if (seq !== flowSeq) return;
      flowSeq += 1;
      if (clearPreCropBusy) preCrop?.setBusy(false);
    };

  /**
   * Пакетный импорт `2..4` файлов из PWA Web Share Target через честный каскад `Pose -> Face`.
   * @param {number} seq
   * @param {readonly (() => Promise<import("../services/imageFileService.js").LoadedImageResult>)[]} loaders
   * @param {boolean} [playAppearSound]
   */
  async function runBatch(seq, loaders, playAppearSound = false) {
    /** @type {import("../core/types.js").PoseReference[]} */
    const built = [];
    let skippedNoHuman = 0;
    const baseTs = Date.now();
    /** @type {number | undefined} */
    let lastToken;
    try {
      for (let i = 0; i < loaders.length; i += 1) {
        const curLang = getLang();
        lastToken = deps.mistLoader?.start({
          mode: "photo",
          text: t("imp.searchingN", curLang, { i: i + 1, total: loaders.length }),
          playAppearSound: i === 0 && playAppearSound,
          onCancel: cancelFlow(seq)
        });
        const item = await loaders[i]();
        if (!isStepAlive(seq, lastToken)) return;
        const cascade = await runImportPoseCascade(item.img, {
          aspect: item.aspect,
          isStale: () => !isStepAlive(seq, lastToken),
          isMpLoading: () => deps.getState().runtime.mpStatus === "loading"
        });
        if (!isStepAlive(seq, lastToken) || cascade.kind === "stale") return;
        if (cascade.kind === "mp_loading") {
          deps.mistLoader?.hideImmediate(lastToken);
          playErrorThud(false);
          Haptics.tick();
          deps.onToast?.(t("imp.aiLoading", getLang()), { tone: "error" });
          return;
        }
        if (cascade.kind === "no_human_detected") {
          skippedNoHuman += 1;
          continue;
        }
        const existingList = [...deps.getState().savedCalibrations, ...built];
        const builtRef = buildImportedPoseReference(
          item,
          cascade,
          existingList,
          `upload-${baseTs}-${i + 1}`
        );
        if (getLang() === "EN") {
          builtRef.name = resolveUploadedPoseName("", existingList, "EN");
        }
        built.push(builtRef);
      }

      deps.mistLoader?.hideImmediate(lastToken);
      const lang = getLang();
      if (built.length === 0) {
        playErrorThud(false);
        Haptics.tick();
        deps.onToast?.(t("imp.noHumanBatch", lang), { tone: "error" });
        return;
      }

      const saved = deps.saveImportedPoseBatch(built);
      if (!saved.ok) {
        playErrorThud(false);
        Haptics.tick();
        if (saved.quotaExceeded) {
          deps.openSheet("uploadPhoto", { initialAlert: "quota" });
        } else {
          deps.onToast?.(saved.error || t("imp.saveBatchErr", lang), { tone: "error" });
        }
        return;
      }
      AudioFX.opticalDroplet(true);
      Haptics.tap();
      const skipNote = skippedNoHuman > 0 ? t("imp.skippedN", lang, { n: skippedNoHuman }) : "";
      deps.onToast?.(t("imp.addedBatch", lang, { n: saved.savedCount, skip: skipNote }), {
        star: true
      });
    } catch {
      if (!isStepAlive(seq, lastToken)) return;
      deps.mistLoader?.hideImmediate(lastToken);
      playErrorThud(false);
      Haptics.tick();
      deps.onToast?.(t("imp.processBatchErr", getLang()), { tone: "error" });
    }
  }

  /** @param {import("./preCropOverlay.js").PreCropConfirmPayload} payload */
  async function onPreCropConfirm(payload) {
    const seq = ++flowSeq;
    const { loaded, rect, sessionSeq } = payload;
    if (!rect) return;
    const lang = getLang();
    preCrop?.setBusy(true);
    const token = deps.mistLoader?.start({
      mode: "photo",
      text: getMistCopy("photoAnalyze", lang),
      playAppearSound: false,
      onCancel: cancelFlow(seq, true)
    });
    try {
      const prepared = isFullCropRect(rect)
        ? loaded
        : await cropImageToLoadedResult(loaded.img, rect, { lang });
      if (!isStepAlive(seq, token, sessionSeq)) return;
      const cascade = await runImportPoseCascade(prepared.img, {
        aspect: prepared.aspect,
        isStale: () => !isStepAlive(seq, token, sessionSeq),
        isMpLoading: () => deps.getState().runtime.mpStatus === "loading"
      });
      if (!isStepAlive(seq, token, sessionSeq) || cascade.kind === "stale") return;
      if (cascade.kind === "mp_loading") {
        deps.mistLoader?.hideImmediate(token);
        return preCrop?.showInlineError(t("imp.aiLoading", getLang()));
      }
      const st = deps.getState();
      const ref = buildImportedPoseReference(
        prepared,
        cascade,
        st.savedCalibrations,
        `upload-${Date.now()}`
      );
      if (getLang() === "EN") {
        ref.name = resolveUploadedPoseName("", st.savedCalibrations, "EN");
      }
      preCrop?.close(false);
      if (cascade.kind === "no_human_detected") {
        deps.mistLoader?.hideImmediate(token);
        AudioFX.softDismiss();
        Haptics.tick();
        deps.openCalibrationDraft(ref);
        return;
      }
      deps.openCalibrationDraft(ref);
      if (token !== undefined) {
        deps.mistLoader?.complete(token, {
          readyText: resolvePhotoReadyText(true, cascade.kind, getLang())
        });
      }
    } catch {
      if (!isStepAlive(seq, token, sessionSeq)) return;
      deps.mistLoader?.hideImmediate(token);
      preCrop?.showInlineError(t("imp.processCropErr", getLang()));
    }
  }

  const preCrop = deps.preCropContainer
    ? createPreCropOverlay(deps.preCropContainer, {
        onConfirm: onPreCropConfirm,
        onBack: () => deps.openSheet("uploadPhoto"),
        onOpenMyPoses: handleOpenMyPoses,
        onVisibilityChange: deps.onPreCropVisibilityChange
      })
    : null;

  /**
   * @param {File | Blob | import("../services/imageFileService.js").LoadedImageResult} fileOrLoaded
   * @param {{ playAppearSound?: boolean }} [options]
   */
  async function openPreCrop(fileOrLoaded, options = {}) {
    if (!preCrop) return;
    const seq = ++flowSeq;
    /** @type {import("../services/imageFileService.js").LoadedImageResult} */
    let loaded;
    if (isLoadedResult(fileOrLoaded)) {
      loaded = fileOrLoaded;
    } else {
      const lang = getLang();
      const token = deps.mistLoader?.start({
        mode: "photo",
        text: t("poses.upOpening", lang),
        playAppearSound: options.playAppearSound ?? false,
        onCancel: cancelFlow(seq)
      });
      try {
        loaded = await loadImageFile(fileOrLoaded, { lang });
        if (!isStepAlive(seq, token)) return;
        deps.mistLoader?.hideImmediate(token);
      } catch (err) {
        if (!isStepAlive(seq, token)) return;
        deps.mistLoader?.hideImmediate(token);
        const curLang = getLang();
        const e = /** @type {{ code?: string, title?: string, desc?: string } | null} */ (err);
        playErrorThud(false);
        Haptics.tick();
        deps.openSheet("uploadPhoto", {
          initialAlert: {
            tone: e?.code === "empty" ? "warn" : "danger",
            title: e?.title || t("photo.openFailTitle", curLang),
            desc: e?.desc || t("photo.galleryHint", curLang)
          }
        });
        return;
      }
    }
    preCrop.open({ loaded });
  }

  /** @param {readonly (File | Blob)[]} files */
  async function handleShareTargetConfirm(files) {
    if (!Array.isArray(files) || !files.length) return;
    if (files.length === 1) return openPreCrop(files[0], { playAppearSound: false });
    await runBatch(
      ++flowSeq,
      files.map((f) => () => loadImageFile(f, { lang: getLang() })),
      false
    );
  }

  /**
   * Открывает шторку `shareTarget` для входящей пачки Android Share Intent.
   * @param {readonly (File | Blob)[]} files
   * @param {import("../core/shareTargetLogic.js").ShareTargetErrorCode | null} [errorCode]
   */
  function openNativeShareTarget(files, errorCode = null) {
    if (preCrop?.isOpen()) preCrop.close(false);
    const safeFiles = Array.isArray(files) ? files.filter(Boolean) : [];
    deps.navigateTo("hub");
    deps.openSheet("shareTarget", {
      files: safeFiles,
      ...(errorCode ? { errorCode } : {})
    });
  }

  return {
    handleImportPosesJson,
    openPreCrop,
    closePreCrop: (explicit = false) => preCrop?.close(explicit),
    handleOpenMyPoses,
    handleShareTargetConfirm,
    handleStartupShareTarget,
    openNativeShareTarget,
    isPreCropOpen: () => Boolean(preCrop?.isOpen()),
    cleanup() {
      flowSeq += 1;
      preCrop?.cleanup();
    }
  };
}
