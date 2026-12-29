import { t } from "../core/i18n.js";
import { parseShareTargetUrl, stripShareTargetParamsFromUrl } from "../core/shareTargetLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { Haptics } from "../services/hapticsService.js";
import { consumePendingSharedPhotos } from "../services/shareTargetService.js";

/**
 * Создаёт обработчики JSON-импорта коллекции и стартового PWA Web Share Target.
 * @param {import("./importFlowController.js").ImportFlowControllerDeps} deps
 */
export function createImportJsonHandlers(deps) {
  /** @param {string} rawJson */
  function handleImportPosesJson(rawJson) {
    const lang = deps.getState().settings.lang;
    const res = deps.importPosesCollection(rawJson, lang);
    if (!res.ok) {
      if (res.quotaExceeded && !deps.isSheetOpen?.()) {
        playErrorThud(true);
        Haptics.tick();
        deps.onToast?.(t("imp.quotaToast", lang), { tone: "error" });
      }
      return res;
    }
    AudioFX.opticalDroplet(true);
    Haptics.tap();
    deps.closeSheet(false);
    deps.onToast?.(t("imp.importedN", lang, { n: res.importedCount }), { star: true });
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

  return { handleImportPosesJson, handleStartupShareTarget };
}
