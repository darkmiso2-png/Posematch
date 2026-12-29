import { findIdeaPoseLocation } from "../core/ideaPacksData.js";
import {
  decodePoseFromQrPayload,
  extractIdeaPoseIdFromUrl,
  extractPosePayloadFromUrl,
  stripIdeaParamFromUrl,
  stripPoseParamFromUrl
} from "../core/poseQrCodec.js";

/**
 * Импортирует позу из URL при старте приложения и очищает параметр `#pose=...` через `replaceUrl`
 * строго ПОСЛЕ подтверждённого успеха сохранения (или при неисправимо битом payload).
 * @param {{
 *   locationHref: string,
 *   replaceUrl: (nextUrl: string) => void,
 *   importSharedPose: (pose: import("../core/types.js").PoseReference) => { ok: boolean, error?: string },
 *   setMirrorRef?: (mirrored: boolean) => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void
 * }} opts
 * @returns {{ handled: boolean, ok?: boolean, poseId?: string, error?: string }}
 */
export function handleStartupQrPoseImport(opts) {
  const rawPayload = extractPosePayloadFromUrl(opts.locationHref);
  if (rawPayload === null) return { handled: false };

  const cleanUrl = stripPoseParamFromUrl(opts.locationHref);
  const safeStripUrl = () => {
    try {
      opts.replaceUrl(cleanUrl);
    } catch {
      // игнорируем ограничения history.replaceState в изолированных окружениях
    }
  };

  const decoded = decodePoseFromQrPayload(rawPayload);
  if (!decoded.ok) {
    safeStripUrl();
    opts.onToast?.(decoded.error || "Не удалось открыть ссылку позы", { tone: "error" });
    return { handled: true, ok: false, error: decoded.error };
  }

  const saved = opts.importSharedPose(decoded.pose);
  if (!saved.ok) {
    opts.onToast?.(saved.error || "Не удалось сохранить позу", { tone: "error" });
    return { handled: true, ok: false, error: saved.error };
  }

  safeStripUrl();
  if (decoded.mirrored) opts.setMirrorRef?.(true);
  opts.onToast?.("Поза добавлена", { star: true });
  return { handled: true, ok: true, poseId: decoded.pose.id };
}

/**
 * Открывает карточку каталожной позы из входящего `#idea=<poseId>` при старте приложения
 * и очищает параметр `idea` через `replaceUrl`.
 * @param {{
 *   locationHref: string,
 *   replaceUrl: (nextUrl: string) => void,
 *   navigateToIdeas?: () => void,
 *   openIdeaPoseDetail: (packId: string, poseId: string) => void,
 *   onToast?: (text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void
 * }} opts
 * @returns {{ handled: boolean, ok?: boolean, packId?: string, poseId?: string, error?: string }}
 */
export function handleStartupIdeaPoseOpen(opts) {
  const rawId = extractIdeaPoseIdFromUrl(opts.locationHref);
  if (rawId === null) return { handled: false };

  const cleanUrl = stripIdeaParamFromUrl(opts.locationHref);
  try {
    opts.replaceUrl(cleanUrl);
  } catch {
    // игнорируем ограничения history.replaceState
  }

  const located = findIdeaPoseLocation(rawId);
  if (!located) {
    opts.onToast?.("Эту позу не удалось найти", { tone: "error" });
    return { handled: true, ok: false, error: "not_found" };
  }

  opts.navigateToIdeas?.();
  opts.openIdeaPoseDetail(located.pack.id, located.pose.id);
  return { handled: true, ok: true, packId: located.pack.id, poseId: located.pose.id };
}
