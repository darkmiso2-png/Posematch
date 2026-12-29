/**
 * Хелперы SVG/PNG-рендеринга и Web Share API для QR-позы (`poseQrSheetView.js`).
 */
import { t } from "../core/i18n.js";
import { copyTextSafe } from "../services/clipboardService.js";

const SVG_NS = "http://www.w3.org/2000/svg";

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

/**
 * Делится QR-позой через Web Share API (PNG-файл -> URL) с тихим `AbortError` и fallback в буфер.
 * @param {{
 *   shareUrl: string,
 *   title: string,
 *   text: string,
 *   navigatorObj?: { share?: (d: ShareData) => Promise<void>, canShare?: (d?: ShareData) => boolean } | null,
 *   copyText?: (value: string) => Promise<boolean>,
 *   renderPngBlob?: () => Promise<Blob | null>,
 *   isDisposed?: () => boolean
 * }} params
 * @returns {Promise<{ ok: boolean, method: "share-file" | "share-url" | "copy" | "aborted" | "error" }>}
 */
export async function shareQrPose(params) {
  const isDisposed = params.isDisposed || (() => false);
  const copyText = params.copyText || copyTextSafe;
  const nav =
    params.navigatorObj !== undefined
      ? params.navigatorObj
      : typeof navigator !== "undefined"
        ? navigator
        : null;

  if (isDisposed()) return { ok: false, method: "aborted" };

  if (nav && typeof nav.share === "function") {
    if (typeof params.renderPngBlob === "function" && typeof File === "function") {
      try {
        const blob = await params.renderPngBlob();
        if (isDisposed()) return { ok: false, method: "aborted" };
        if (blob) {
          const file = new File([blob], "pozy-pose-qr.png", { type: "image/png" });
          const canFiles =
            typeof nav.canShare === "function" ? Boolean(nav.canShare({ files: [file] })) : false;
          if (canFiles) {
            await nav.share({
              files: [file],
              title: params.title,
              text: params.text,
              url: params.shareUrl
            });
            return isDisposed()
              ? { ok: false, method: "aborted" }
              : { ok: true, method: "share-file" };
          }
        }
      } catch (err) {
        if (/** @type {{ name?: string } | null} */ (err)?.name === "AbortError") {
          return { ok: false, method: "aborted" };
        }
        if (isDisposed()) return { ok: false, method: "aborted" };
      }
    }
    if (isDisposed()) return { ok: false, method: "aborted" };
    try {
      await nav.share({ title: params.title, text: params.text, url: params.shareUrl });
      return isDisposed() ? { ok: false, method: "aborted" } : { ok: true, method: "share-url" };
    } catch (err) {
      if (/** @type {{ name?: string } | null} */ (err)?.name === "AbortError") {
        return { ok: false, method: "aborted" };
      }
    }
  }

  if (isDisposed()) return { ok: false, method: "aborted" };
  const copied = await copyText(params.shareUrl);
  if (isDisposed()) return { ok: false, method: "aborted" };
  return copied ? { ok: true, method: "copy" } : { ok: false, method: "error" };
}
