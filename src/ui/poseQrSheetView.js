import { normalizeUiLang, t } from "../core/i18n.js";
import { getLocalizedFramingLabel, getLocalizedPoseName } from "../core/i18nCatalogEn.js";
import { findIdeaPoseLocation } from "../core/ideaPacksData.js";
import { findPoseById, resolvePoseFraming } from "../core/poseCatalogLogic.js";
import { buildIdeaPoseShareUrl, buildPoseShareUrl } from "../core/poseQrCodec.js";
import { generateQrMatrix } from "../core/qrMatrixGenerator.js";
import { isSkeletonTrackingMode } from "../core/trackingModeLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { playErrorThud } from "../services/audioFxV13.js";
import { copyTextSafe } from "../services/clipboardService.js";
import { Haptics } from "../services/hapticsService.js";
import { createQrSvgElement, shareQrPose } from "./poseQrShareHelper.js";
import { createUiIcon } from "./uiIcons.js";

export { shareQrPose } from "./poseQrShareHelper.js";
export { handleStartupIdeaPoseOpen, handleStartupQrPoseImport } from "./poseQrStartupHelpers.js";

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
 * Рендерит матрицу QR в PNG `Blob` на временном `<canvas>` с гарантированным сбросом `0×0` в `finally`.
 * @param {ReturnType<typeof generateQrMatrix>} qr
 * @returns {Promise<Blob | null>}
 */
async function renderQrPngBlob(qr) {
  if (typeof document === "undefined") return null;
  const total = qr.size + qr.quietZone * 2;
  const scale = Math.max(6, Math.floor(480 / Math.max(1, total)));
  const px = total * scale;
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  try {
    const g = canvas.getContext("2d");
    if (!g || typeof canvas.toBlob !== "function") return null;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, px, px);
    g.fillStyle = "#0b0d12";
    for (let r = 0; r < qr.size; r += 1) {
      for (let c = 0; c < qr.size; c += 1) {
        if (qr.modules[r][c]) {
          g.fillRect((c + qr.quietZone) * scale, (r + qr.quietZone) * scale, scale, scale);
        }
      }
    }
    return await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob || null), "image/png")
    );
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * @typedef {Object} PoseQrSheetDeps
 * @property {() => import("../core/types.js").AppState} getState
 * @property {() => string} [getShareBaseUrl]
 * @property {(text: string, opts?: { tone?: "default" | "error", star?: boolean }) => void} [onToast]
 */

/**
 * Регистрирует шторку «QR-поза» (`poseQr`) в BottomSheet:
 * поддерживает как пользовательские/встроенные скелеты (`#pose=v1...`),
 * так и все 115 поз каталога «Идеи» (`source: "ideas"`, прямая ссылка `#idea=<poseId>`).
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {PoseQrSheetDeps} deps
 */
export function registerPoseQrSheetView(bottomSheet, deps) {
  bottomSheet.registerView("poseQr", (panel, payload, ctx) => {
    const poseId = typeof payload?.poseId === "string" ? payload.poseId : "";
    const isIdeaSource = payload?.source === "ideas";
    const state = deps.getState();
    const lang = normalizeUiLang(ctx.uiLang || state.settings.lang);

    const ideaLocated = isIdeaSource ? findIdeaPoseLocation(poseId) : null;
    const pose = isIdeaSource
      ? ideaLocated?.pose || null
      : state.currentScreen === "calibration" && state.draftCalibration?.id === poseId
        ? state.draftCalibration
        : findPoseById(poseId, state);

    if (!pose) {
      ctx.close(false);
      return;
    }
    if (!isIdeaSource && !isSkeletonTrackingMode(pose)) {
      playErrorThud(true);
      Haptics.tick();
      ctx.close(false);
      deps.onToast?.(t("qr.err.skeletonOnly", lang), { tone: "error" });
      return;
    }

    const baseUrl =
      deps.getShareBaseUrl?.() ||
      (typeof window !== "undefined" && window.location?.href
        ? window.location.href
        : "https://pozy.app/");

    /** @type {string} */
    let shareUrl;
    /** @type {ReturnType<typeof generateQrMatrix>} */
    let qrMatrix;
    /** @type {SVGSVGElement} */
    let qrSvg;
    try {
      shareUrl = isIdeaSource
        ? buildIdeaPoseShareUrl(pose.id, baseUrl, lang)
        : buildPoseShareUrl(pose, baseUrl, { mirrored: Boolean(state.settings.mirrorRef), lang });
      qrMatrix = generateQrMatrix(shareUrl, { ecLevel: "L" });
      qrSvg = createQrSvgElement(qrMatrix, lang);
    } catch {
      playErrorThud(true);
      Haptics.tick();
      ctx.close(false);
      deps.onToast?.(t("qr.createErr", lang), { tone: "error" });
      return;
    }

    let disposed = false;
    let isSharing = false;
    ctx.registerCleanup?.(() => {
      disposed = true;
    });

    const framing = resolvePoseFraming(pose);
    const framingLabel =
      lang === "EN"
        ? getLocalizedFramingLabel(framing, "EN")
        : pose.framingLabel || getLocalizedFramingLabel(framing, lang);
    const poseName = getLocalizedPoseName(pose, lang) || pose.name;
    const head = buildPoseSheetHead(
      poseName,
      t(isIdeaSource ? "qr.metaIdea" : "qr.metaQr", lang, { framing: framingLabel }),
      () => ctx.close(true),
      t("qr.closeAria", lang)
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
    note.textContent = t(isIdeaSource ? "qr.hintIdea" : "qr.hintSkel", lang);

    const errEl = document.createElement("p");
    errEl.className = "pose-sheet-error";
    errEl.setAttribute("role", "alert");
    errEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "pose-qr-actions";

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "btn-pearl pose-qr-share-btn";
    shareBtn.append(
      createUiIcon("share", 15, 2),
      Object.assign(document.createElement("span"), { textContent: t("common.share", lang) })
    );
    shareBtn.addEventListener("click", () => {
      if (isSharing || disposed) return;
      isSharing = true;
      errEl.hidden = true;
      errEl.textContent = "";
      void shareQrPose({
        shareUrl,
        title: poseName,
        text: t(isIdeaSource ? "qr.shareTitle" : "qr.shareText", lang, { name: poseName }),
        renderPngBlob: () => renderQrPngBlob(qrMatrix),
        isDisposed: () => disposed
      })
        .then((res) => {
          if (disposed) return;
          if (res.method === "aborted") return;
          if (res.ok) {
            AudioFX.opticalDroplet(true);
            Haptics.tick();
            ctx.close(false);
            if (res.method === "copy") deps.onToast?.(t("qr.linkCopied", lang), { star: true });
          } else {
            errEl.textContent = t("qr.shareErr", lang);
            errEl.hidden = false;
            playErrorThud(true);
            Haptics.tick();
          }
        })
        .finally(() => {
          isSharing = false;
        });
    });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "act-btn pose-qr-copy-btn";
    copyBtn.append(
      createUiIcon("link", 15, 2),
      Object.assign(document.createElement("span"), { textContent: t("qr.copyLink", lang) })
    );
    copyBtn.addEventListener("click", () => {
      if (disposed) return;
      errEl.hidden = true;
      errEl.textContent = "";
      void copyTextSafe(shareUrl).then((ok) => {
        if (disposed) return;
        if (ok) {
          AudioFX.opticalDroplet(true);
          Haptics.tick();
          ctx.close(false);
          deps.onToast?.(t("qr.linkCopied", lang), { star: true });
        } else {
          errEl.textContent = t("qr.copyErr", lang);
          errEl.hidden = false;
          playErrorThud(true);
          Haptics.tick();
        }
      });
    });

    actions.append(shareBtn, copyBtn);
    body.append(card, note, errEl, actions);
    panel.append(head, divider, body);
  });
}
