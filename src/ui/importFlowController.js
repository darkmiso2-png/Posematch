/**
 * Оркестратор импорта `[0.12]` + `[0.15]`, вынесенный из `src/main.js`.
 */
import { FRAMING_LABELS } from "../core/constants.js";
import { MIST_COPY, resolvePhotoReadyText } from "../core/mistLoaderLogic.js";
import { createDefaultSkeleton } from "../core/poseMath.js";
import { resolveUploadedPoseName } from "../core/poseNamingLogic.js";
import { detectCollageGrid, isFullCropRect } from "../core/preCropLogic.js";
import { parseShareTargetUrl, stripShareTargetParamsFromUrl } from "../core/shareTargetLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { loadImageFile } from "../services/cameraService.js";
import { Haptics } from "../services/hapticsService.js";
import { cropImageToLoadedResult, sampleImageCollageProbe } from "../services/imageFileService.js";
import { detectPoseOnImage, getWorldLandmarksForPose } from "../services/mediapipeService.js";
import { consumePendingSharedPhotos } from "../services/shareTargetService.js";
import { createPreCropOverlay } from "./preCropOverlay.js";

/**
 * @typedef {Object} ImportFlowControllerDeps
 * @property {HTMLElement | null} preCropContainer
 * @property {() => import("../core/types.js").AppState} getState
 * @property {(rawJson: string) => import("../core/shareTargetLogic.js").ImportPosesJsonResult} importPosesCollection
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
 * @param {import("../services/imageFileService.js").LoadedImageResult} loaded
 * @param {import("../core/types.js").JointPoint[] | null} detected
 * @param {readonly import("../core/types.js").PoseReference[]} existing
 * @param {string} id
 * @returns {import("../core/types.js").PoseReference}
 */
function buildUploadedRef(loaded, detected, existing, id) {
  const landmarks = detected || createDefaultSkeleton();
  const worldLandmarks = detected ? getWorldLandmarksForPose(detected) : null;
  return {
    id,
    name: resolveUploadedPoseName("", existing),
    source: "upload",
    category: "saved",
    framing: "full",
    framingLabel: FRAMING_LABELS.full,
    favorite: false,
    isCustom: true,
    photoUrl: loaded.dataUrl,
    imageDataUrl: loaded.dataUrl,
    aspect: loaded.aspect,
    landmarks,
    autoLandmarks: landmarks,
    ...(worldLandmarks ? { worldLandmarks } : {}),
    autoDetected: Boolean(detected),
    trackingMode: detected ? "skeleton" : "silhouette",
    createdAt: Date.now()
  };
}

/**
 * Создаёт контроллер импорта фото, коллажей, JSON и Web Share Target.
 * @param {ImportFlowControllerDeps} deps
 */
export function createImportFlowController(deps) {
  let flowSeq = 0;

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

  /**
   * @param {number} seq
   * @param {readonly (() => Promise<import("../services/imageFileService.js").LoadedImageResult>)[]} loaders
   * @param {number | undefined} pcSeq
   * @param {boolean} [playAppearSound]
   */
  async function runBatch(seq, loaders, pcSeq, playAppearSound = false) {
    /** @type {import("../core/types.js").PoseReference[]} */
    const built = [];
    const baseTs = Date.now();
    /** @type {number | undefined} */
    let lastToken;
    try {
      for (let i = 0; i < loaders.length; i += 1) {
        lastToken = deps.mistLoader?.start({
          mode: "photo",
          text: `Ищу позу ${i + 1} из ${loaders.length}...`,
          playAppearSound: i === 0 && playAppearSound
        });
        const item = await loaders[i]();
        if (!isStepAlive(seq, lastToken, pcSeq)) return;
        const detected = await detectPoseOnImage(item.img);
        if (!isStepAlive(seq, lastToken, pcSeq)) return;
        built.push(
          buildUploadedRef(
            item,
            detected,
            [...deps.getState().savedCalibrations, ...built],
            `upload-${baseTs}-${i + 1}`
          )
        );
      }
      const saved = deps.saveImportedPoseBatch(built);
      deps.mistLoader?.hideImmediate(lastToken);
      if (!saved.ok) {
        if (pcSeq !== undefined) {
          if (saved.quotaExceeded) preCrop?.showQuotaError();
          else preCrop?.showInlineError(saved.error || "Не удалось сохранить позы");
        } else if (saved.quotaExceeded) {
          playErrorThud(false);
          Haptics.tick();
          deps.openSheet("uploadPhoto", { initialAlert: "quota" });
        } else {
          playErrorThud(false);
          Haptics.tick();
          deps.onToast?.(saved.error || "Не удалось сохранить позы", { tone: "error" });
        }
        return;
      }
      if (pcSeq !== undefined) preCrop?.close(false);
      AudioFX.opticalDroplet(true);
      Haptics.tap();
      deps.onToast?.(`Добавлено поз: ${saved.savedCount}`, { star: true });
    } catch {
      deps.mistLoader?.hideImmediate(lastToken);
      if (pcSeq !== undefined) preCrop?.showInlineError("Не удалось обработать один из кадров");
      else {
        playErrorThud(false);
        Haptics.tick();
        deps.onToast?.("Не удалось обработать выбранные фото", { tone: "error" });
      }
    }
  }

  /** @param {import("./preCropOverlay.js").PreCropConfirmPayload} payload */
  async function onPreCropConfirm(payload) {
    const seq = ++flowSeq;
    const { loaded, rects, sessionSeq } = payload;
    if (!rects.length) return;
    preCrop?.setBusy(true);
    if (rects.length > 1) {
      return runBatch(
        seq,
        rects.map(
          (r) => async () => (isFullCropRect(r) ? loaded : cropImageToLoadedResult(loaded.img, r))
        ),
        sessionSeq,
        false
      );
    }
    const token = deps.mistLoader?.start({
      mode: "photo",
      text: MIST_COPY.photoAnalyze,
      playAppearSound: false
    });
    try {
      const prepared = isFullCropRect(rects[0])
        ? loaded
        : await cropImageToLoadedResult(loaded.img, rects[0]);
      if (!isStepAlive(seq, token, sessionSeq)) return;
      const detected = await detectPoseOnImage(prepared.img);
      if (!isStepAlive(seq, token, sessionSeq)) return;
      const st = deps.getState();
      if (!detected && st.runtime.mpStatus === "loading") {
        deps.mistLoader?.hideImmediate(token);
        return preCrop?.showInlineError("Нейросеть ещё загружается — попробуй через пару секунд");
      }
      preCrop?.close(false);
      deps.openCalibrationDraft(
        buildUploadedRef(prepared, detected, st.savedCalibrations, `upload-${Date.now()}`)
      );
      if (token !== undefined) {
        deps.mistLoader?.complete(token, { readyText: resolvePhotoReadyText(Boolean(detected)) });
      }
    } catch {
      deps.mistLoader?.hideImmediate(token);
      preCrop?.showInlineError("Не удалось обработать выбранную область");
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
   * @param {{ initialMode?: "crop" | "splitter", playAppearSound?: boolean }} [options]
   */
  async function openPreCrop(fileOrLoaded, options = {}) {
    if (!preCrop) return;
    const seq = ++flowSeq;
    /** @type {import("../services/imageFileService.js").LoadedImageResult} */
    let loaded;
    if (isLoadedResult(fileOrLoaded)) {
      loaded = fileOrLoaded;
    } else {
      const token = deps.mistLoader?.start({
        mode: "photo",
        text: "Открываю фото...",
        playAppearSound: options.playAppearSound ?? false
      });
      try {
        loaded = await loadImageFile(fileOrLoaded);
        if (!isStepAlive(seq, token)) return;
        deps.mistLoader?.hideImmediate(token);
      } catch (err) {
        deps.mistLoader?.hideImmediate(token);
        const e = /** @type {{ code?: string, title?: string, desc?: string } | null} */ (err);
        playErrorThud(false);
        Haptics.tick();
        deps.openSheet("uploadPhoto", {
          initialAlert: {
            tone: e?.code === "empty" ? "warn" : "danger",
            title: e?.title || "Этот файл не получится открыть",
            desc: e?.desc || "Подойдёт обычное фото из галереи (до 20 МБ)"
          }
        });
        return;
      }
    }
    const probe = sampleImageCollageProbe(loaded.img);
    const detection = probe ? detectCollageGrid(probe.rgba, probe.width, probe.height) : null;
    preCrop.open({ loaded, detection, initialMode: options.initialMode });
  }

  /** @param {readonly (File | Blob)[]} files */
  async function handleShareTargetConfirm(files) {
    if (!Array.isArray(files) || !files.length) return;
    if (files.length === 1) return openPreCrop(files[0], { playAppearSound: false });
    await runBatch(
      ++flowSeq,
      files.map((f) => () => loadImageFile(f)),
      undefined,
      false
    );
  }

  /** @param {string} rawJson */
  function handleImportPosesJson(rawJson) {
    const res = deps.importPosesCollection(rawJson);
    if (!res.ok) {
      if (res.quotaExceeded && !deps.isSheetOpen?.()) {
        playErrorThud(true);
        Haptics.tick();
        deps.onToast?.("Мало места для новых поз — удали пару старых в «Моих»", { tone: "error" });
      }
      return res;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    deps.closeSheet(false);
    deps.onToast?.(`Импортировано поз: ${res.importedCount}`, { star: true });
    return res;
  }

  /**
   * @param {{ locationHref: string, replaceUrl: (nextUrl: string) => void, cacheStorage?: CacheStorage | null }} opts
   */
  async function handleStartupShareTarget(opts) {
    const parsed = parseShareTargetUrl(opts.locationHref);
    if (!parsed.isShareTarget) return { handled: false };
    try {
      opts.replaceUrl(stripShareTargetParamsFromUrl(opts.locationHref));
    } catch {
      // игнорируем ограничения history.replaceState
    }
    deps.navigateTo("hub");
    const consumed = await consumePendingSharedPhotos({
      cacheStorage: opts.cacheStorage,
      baseUrl: opts.locationHref
    });
    if (consumed.files.length > 0) {
      deps.openSheet("shareTarget", { files: consumed.files });
      return { handled: true, count: consumed.files.length, errorCode: null };
    }
    const errorCode = parsed.errorCode || consumed.rejectedReason || "empty";
    deps.openSheet("shareTarget", { files: [], errorCode });
    return { handled: true, count: 0, errorCode };
  }

  return {
    handleImportPosesJson,
    openPreCrop,
    handleOpenMyPoses,
    handleShareTargetConfirm,
    handleStartupShareTarget,
    isPreCropOpen: () => Boolean(preCrop?.isOpen()),
    cleanup() {
      flowSeq += 1;
      preCrop?.cleanup();
    }
  };
}
