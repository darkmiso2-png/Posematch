/**
 * Хелперы SVG/PNG-рендеринга, нативного Capacitor Share и Web Share API для QR-позы.
 */
import { t } from "../core/i18n.js";
import {
  blobToBase64,
  getCapacitorPlugin,
  isNativeCapacitorRuntime
} from "../services/capacitorRuntime.js";
import { copyTextSafe } from "../services/clipboardService.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const ABORTED = /** @type {const} */ ({ ok: false, method: "aborted" });

/**
 * Строит чёткий SVG-элемент QR-кода с тихой зоной (без innerHTML).
 * @param {ReturnType<typeof import("../core/qrMatrixGenerator.js").generateQrMatrix>} qr
 * @param {unknown} [lang]
 * @returns {SVGSVGElement}
 */
export function createQrSvgElement(qr, lang = "RU") {
  const total = qr.size + qr.quietZone * 2;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "pose-qr-svg");
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", t("qr.title", lang));
  svg.setAttribute("shape-rendering", "crispEdges");

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", String(total));
  bg.setAttribute("height", String(total));
  bg.setAttribute("fill", "#ffffff");
  svg.appendChild(bg);

  let pathD = "";
  for (let r = 0; r < qr.size; r += 1) {
    const y = r + qr.quietZone;
    for (let c = 0; c < qr.size; c += 1) {
      if (qr.modules[r][c]) pathD += `M${c + qr.quietZone} ${y}h1v1h-1z`;
    }
  }
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathD);
  path.setAttribute("fill", "#0b0d12");
  svg.appendChild(path);
  return svg;
}

/** @param {unknown} err @returns {boolean} */
function isShareAbortError(err) {
  const e = /** @type {{ name?: unknown, message?: unknown } | null} */ (err);
  return e?.name === "AbortError" || (typeof e?.message === "string" && /cancel/i.test(e.message));
}

/**
 * Нативная отправка QR-позы: `PozyNativeMedia.shareFile` (PNG) -> `Share.share` (URL-only).
 * @param {{ shareUrl: string, title: string, text: string, renderPngBlob?: () => Promise<Blob | null>, isDisposed: () => boolean }} params
 * @returns {Promise<{ ok: boolean, method: "share-file" | "share-url" | "aborted" } | null>}
 */
async function tryNativeQrShare({ shareUrl, title, text, renderPngBlob, isDisposed }) {
  const nativeMedia = getCapacitorPlugin("PozyNativeMedia");
  if (nativeMedia?.shareFile && typeof renderPngBlob === "function") {
    try {
      const blob = await renderPngBlob();
      if (isDisposed()) return ABORTED;
      const base64Data = blob ? await blobToBase64(blob) : null;
      if (isDisposed()) return ABORTED;
      if (base64Data) {
        const res = await nativeMedia.shareFile({
          base64Data,
          filename: "pozy-pose-qr.png",
          mimeType: "image/png",
          title,
          text,
          url: shareUrl
        });
        if (isDisposed() || res?.aborted) return ABORTED;
        if (res?.ok) return { ok: true, method: "share-file" };
      }
    } catch (err) {
      if (isDisposed() || isShareAbortError(err)) return ABORTED;
    }
  }
  if (isDisposed()) return ABORTED;
  const sharePlugin = getCapacitorPlugin("Share");
  if (sharePlugin?.share) {
    try {
      await sharePlugin.share({ title, text, url: shareUrl });
      return isDisposed() ? ABORTED : { ok: true, method: "share-url" };
    } catch (err) {
      if (isDisposed() || isShareAbortError(err)) return ABORTED;
    }
  }
  return null;
}

/**
 * Делится QR-позой через нативный Capacitor (`PozyNativeMedia.shareFile` -> `Share.share`)
 * или Web Share API (PNG-файл -> URL) с тихим `AbortError` и fallback в буфер.
 * @param {{ shareUrl: string, title: string, text: string, navigatorObj?: { share?: (d: ShareData) => Promise<void>, canShare?: (d?: ShareData) => boolean } | null, copyText?: (value: string) => Promise<boolean>, renderPngBlob?: () => Promise<Blob | null>, isDisposed?: () => boolean }} params
 * @returns {Promise<{ ok: boolean, method: "share-file" | "share-url" | "copy" | "aborted" | "error" }>}
 */
export async function shareQrPose(params) {
  const isDisposed = params.isDisposed || (() => false);
  const copyText = params.copyText || copyTextSafe;
  if (isDisposed()) return ABORTED;

  if (params.navigatorObj === undefined && isNativeCapacitorRuntime()) {
    const nativeRes = await tryNativeQrShare({ ...params, isDisposed });
    if (nativeRes) return nativeRes;
  } else {
    const nav =
      params.navigatorObj !== undefined
        ? params.navigatorObj
        : typeof navigator !== "undefined"
          ? navigator
          : null;
    if (nav && typeof nav.share === "function") {
      if (typeof params.renderPngBlob === "function" && typeof File === "function") {
        try {
          const blob = await params.renderPngBlob();
          if (isDisposed()) return ABORTED;
          if (blob) {
            const file = new File([blob], "pozy-pose-qr.png", { type: "image/png" });
            if (typeof nav.canShare === "function" && nav.canShare({ files: [file] })) {
              await nav.share({
                files: [file],
                title: params.title,
                text: params.text,
                url: params.shareUrl
              });
              return isDisposed() ? ABORTED : { ok: true, method: "share-file" };
            }
          }
        } catch (err) {
          if (isShareAbortError(err) || isDisposed()) return ABORTED;
        }
      }
      if (isDisposed()) return ABORTED;
      try {
        await nav.share({ title: params.title, text: params.text, url: params.shareUrl });
        return isDisposed() ? ABORTED : { ok: true, method: "share-url" };
      } catch (err) {
        if (isShareAbortError(err)) return ABORTED;
      }
    }
  }

  if (isDisposed()) return ABORTED;
  const copied = await copyText(params.shareUrl);
  if (isDisposed()) return ABORTED;
  return copied ? { ok: true, method: "copy" } : { ok: false, method: "error" };
}
