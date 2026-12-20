import { FRAMING_LABELS } from "../core/constants.js";
import { findPoseById, resolvePoseFraming } from "../core/poseCatalogLogic.js";
import {
  buildPoseShareUrl,
  decodePoseFromQrPayload,
  extractPosePayloadFromUrl,
  stripPoseParamFromUrl
} from "../core/poseQrCodec.js";
import { generateQrMatrix } from "../core/qrMatrixGenerator.js";
import { isSkeletonTrackingMode } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { copyTextSafe } from "../services/clipboardService.js";
import { Haptics } from "../services/hapticsService.js";
import { createUiIcon } from "./uiIcons.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Общая шапка нижних шторок экрана «Позы» (используется в posesSheetViews и poseQrSheetView).
 * @param {string} title
 * @param {string} sub
 * @param {() => void} onClose
 * @param {string} closeAriaLabel
 * @returns {HTMLElement}
 */
export function buildPoseSheetHead(title, sub, onClose, closeAriaLabel) {
  const head = document.createElement("div");
  head.className = "pose-opt-head";
  const info = document.createElement("div");
  info.className = "pose-opt-info";
  info.append(
    Object.assign(document.createElement("b"), { textContent: title }),
    Object.assign(document.createElement("span"), { textContent: sub })
  );
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pose-opt-close";
  closeBtn.setAttribute("aria-label", closeAriaLabel);
  closeBtn.appendChild(createUiIcon("x", 15));
  closeBtn.addEventListener("click", onClose);
  head.append(info, closeBtn);
  return head;
}

/**
 * Строит чёткий SVG-элемент QR-кода с тихой зоной (без innerHTML).
 * @param {string} text
 * @returns {SVGSVGElement}
 */
function createQrSvgElement(text) {
  const qr = generateQrMatrix(text, { ecLevel: "L" });
  const total = qr.size + qr.quietZone * 2;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "pose-qr-svg");
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR-код позы");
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
      if (qr.modules[r][c]) {
        pathD += `M${c + qr.quietZone} ${y}h1v1h-1z`;
      }
    }
  }

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathD);
  path.setAttribute("fill", "#0b0d12");
  svg.appendChild(path);

  return svg;
}

/**
 * @typedef {Object} PoseQrSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {() => string} [getShareBaseUrl]
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 */

/**
 * Регистрирует шторку «QR-поза» (`poseQr`) в BottomSheet.
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {PoseQrSheetDeps} deps
 */
export function registerPoseQrSheetView(bottomSheet, deps) {
  bottomSheet.registerView("poseQr", (panel, payload, ctx) => {
    const poseId = typeof payload?.poseId === "string" ? payload.poseId : "";
    const state = deps.getState();
    const pose =
      state.currentScreen === "calibration" && state.draftCalibration?.id === poseId
        ? state.draftCalibration
        : findPoseById(poseId, state);
    if (!pose) {
      ctx.close(false);
      return;
    }
    if (!isSkeletonTrackingMode(pose)) {
      playErrorThud(true);
      Haptics.tick();
      ctx.close(false);
      deps.onToast?.("QR-код доступен только для поз в режиме «Скелет».", { tone: "error" });
      return;
    }

    const baseUrl =
      deps.getShareBaseUrl?.() ||
      (typeof window !== "undefined" && window.location?.href
        ? window.location.href
        : "https://pozy.app/");

    /** @type {string} */
    let shareUrl;
    /** @type {SVGSVGElement} */
    let qrSvg;
    try {
      shareUrl = buildPoseShareUrl(pose, baseUrl, {
        mirrored: Boolean(state.settings.mirrorRef)
      });
      qrSvg = createQrSvgElement(shareUrl);
    } catch {
      playErrorThud(true);
      Haptics.tick();
      ctx.close(false);
      deps.onToast?.("Не удалось создать QR-код позы", { tone: "error" });
      return;
    }

    const framing = resolvePoseFraming(pose);
    const framingLabel = pose.framingLabel || FRAMING_LABELS[framing];
    const head = buildPoseSheetHead(
      pose.name,
      `${framingLabel}, QR-поза`,
      () => ctx.close(true),
      "Закрыть QR-код позы"
    );

    const divider = document.createElement("div");
    divider.className = "pose-opt-divider";

    const body = document.createElement("div");
    body.className = "pose-qr-body";

    const card = document.createElement("div");
    card.className = "pose-qr-card";
    card.appendChild(qrSvg);

    const note = document.createElement("p");
    note.className = "pose-qr-note";
    note.textContent = "Только скелет — без фото. Наведи камеру или отправь ссылку.";

    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.hidden = true;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn-pearl pose-qr-copy-btn";
    copyBtn.append(
      createUiIcon("link", 15, 2),
      Object.assign(document.createElement("span"), { textContent: "Скопировать ссылку" })
    );
    copyBtn.addEventListener("click", () => {
      errEl.hidden = true;
      errEl.textContent = "";
      void copyTextSafe(shareUrl).then((ok) => {
        if (ok) {
          AudioFX.opticalDroplet(true);
          Haptics.tick();
          ctx.close(false);
          deps.onToast?.("Ссылка скопирована", { star: true });
        } else {
          errEl.textContent = "Не удалось скопировать ссылку";
          errEl.hidden = false;
          playErrorThud(true);
          Haptics.tick();
        }
      });
    });

    body.append(card, note, errEl, copyBtn);
    panel.append(head, divider, body);
  });
}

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
  if (decoded.mirrored) {
    opts.setMirrorRef?.(true);
  }
  opts.onToast?.("Поза добавлена", { star: true });
  return { handled: true, ok: true, poseId: decoded.pose.id };
}
