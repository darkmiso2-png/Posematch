/**
 * Шторка приёма фото из PWA Web Share Target (`shareTarget`, `[0.15]`, 1..4 фото).
 * Без сырых имён файлов и МБ; гарантированно отзывает все `blob:` URL через `ctx.registerCleanup`.
 */
import { normalizeUiLang, t } from "../core/i18n.js";
import { resolveShareTargetErrorCopy } from "../core/shareTargetLogic.js";
import { AudioFX } from "../services/audioFx.js";
import { Haptics } from "../services/hapticsService.js";
import { createImportAlertCard } from "./importAlertCard.js";
import { buildPoseSheetHead } from "./poseQrSheetView.js";

/**
 * @typedef {Object} ShareTargetSheetDeps
 * @property {(files: Array<File | Blob>) => Promise<void> | void} onConfirmFiles
 * @property {() => void} onOpenUploadSheet
 */

/**
 * @param {string} url
 * @param {Set<string>} ownedUrls
 */
function safeRevokeUrl(url, ownedUrls) {
  if (!url || !ownedUrls.has(url)) return;
  ownedUrls.delete(url);
  try {
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  } catch {
    // игнорируем ошибки отзыва в моках
  }
}

/**
 * Рендерит содержимое шторки Web Share Target (`1..4` фото, пустое состояние и ошибки).
 * @param {HTMLElement} panel
 * @param {Record<string, unknown>} payload
 * @param {import("./bottomSheetViews.js").SheetRenderContext} ctx
 * @param {ShareTargetSheetDeps} deps
 */
function renderShareTargetSheet(panel, payload, ctx, deps) {
  const lang = normalizeUiLang(ctx.uiLang);
  const rawFiles = Array.isArray(payload?.files)
    ? /** @type {Array<File | Blob>} */ (payload.files.filter(Boolean))
    : [];
  const rawErr =
    typeof payload?.errorCode === "string"
      ? /** @type {import("../core/shareTargetLogic.js").ShareTargetErrorCode} */ (
          payload.errorCode
        )
      : null;

  /** @type {Set<string>} */
  const ownedUrls = new Set();
  /** @type {Array<{ file: File | Blob, url: string }>} */
  let items = rawFiles.map((file) => {
    let url = "";
    try {
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        url = URL.createObjectURL(file);
        if (url) ownedUrls.add(url);
      }
    } catch {
      url = "";
    }
    return { file, url };
  });

  let activeIdx = 0;
  let errorCode = items.length === 0 ? rawErr || "empty" : null;

  const revokeAll = () => {
    for (const u of [...ownedUrls]) safeRevokeUrl(u, ownedUrls);
  };
  ctx.registerCleanup?.(revokeAll);

  const head = buildPoseSheetHead(
    t("share.title", lang),
    t("share.sub", lang),
    () => ctx.close(true),
    t("share.closeAria", lang)
  );

  const body = document.createElement("div");
  body.className = "share-sheet-body";

  function renderBody() {
    body.replaceChildren();

    if (items.length === 0) {
      const copy = resolveShareTargetErrorCopy(errorCode || "empty", lang);
      const alertCard = createImportAlertCard({
        tone: copy.tone,
        title: copy.title,
        desc: copy.desc
      });
      const actions = document.createElement("div");
      actions.className = "share-sheet-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "act-btn";
      cancelBtn.id = "share-btn-cancel";
      cancelBtn.textContent = t(copy.tone === "danger" ? "common.close" : "common.cancel", lang);
      cancelBtn.addEventListener("click", () => ctx.close(true));

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn-pearl";
      retryBtn.id = "share-btn-retry";
      retryBtn.textContent = t("share.pickPhoto", lang);
      retryBtn.addEventListener("click", () => {
        AudioFX.playTick(1.04);
        Haptics.tick();
        deps.onOpenUploadSheet();
      });

      actions.append(cancelBtn, retryBtn);
      body.append(alertCard, actions);
      return;
    }

    if (activeIdx >= items.length) activeIdx = Math.max(0, items.length - 1);
    const active = items[activeIdx];
    const count = items.length;

    const card = document.createElement("div");
    card.className = "share-preview-card";
    const img = document.createElement("img");
    img.className = "share-preview-img";
    img.src = active.url;
    img.alt = t("share.receivedAlt", lang);
    card.appendChild(img);

    if (count > 1) {
      const badgeRow = document.createElement("div");
      badgeRow.className = "share-badge-row";
      const counter = document.createElement("span");
      counter.className = "share-pill tabnum";
      counter.textContent = t("share.stepOf", lang, { i: activeIdx + 1, total: count });
      badgeRow.appendChild(counter);
      card.appendChild(badgeRow);
    }
    body.appendChild(card);

    if (count > 1) {
      const strip = document.createElement("div");
      strip.className = "share-thumb-strip";
      strip.id = "share-thumb-strip";

      items.forEach((it, idx) => {
        const thumb = document.createElement("div");
        thumb.className = `share-thumb-item${idx === activeIdx ? " is-active" : ""}`;
        thumb.dataset.thumb = String(idx);

        const selectBtn = document.createElement("button");
        selectBtn.type = "button";
        selectBtn.className = "share-thumb-select";
        selectBtn.setAttribute("aria-label", t("share.photoN", lang, { n: idx + 1 }));
        selectBtn.setAttribute("aria-pressed", String(idx === activeIdx));

        const tImg = document.createElement("img");
        tImg.src = it.url;
        tImg.alt = "";
        selectBtn.appendChild(tImg);
        selectBtn.addEventListener("click", () => {
          if (idx === activeIdx) return;
          activeIdx = idx;
          AudioFX.playTick(1.06);
          Haptics.tick();
          renderBody();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "share-thumb-del";
        delBtn.dataset.del = String(idx);
        delBtn.setAttribute("aria-label", t("share.removeN", lang, { n: idx + 1 }));
        delBtn.textContent = "×";
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          safeRevokeUrl(it.url, ownedUrls);
          items = items.filter((_, i) => i !== idx);
          AudioFX.softDismiss();
          Haptics.tick();
          if (items.length === 0) errorCode = "empty";
          renderBody();
        });

        thumb.append(selectBtn, delBtn);
        strip.appendChild(thumb);
      });
      body.appendChild(strip);
    }

    const actions = document.createElement("div");
    actions.className = "share-sheet-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "act-btn";
    cancelBtn.id = "share-btn-cancel";
    cancelBtn.textContent = t("common.cancel", lang);
    cancelBtn.addEventListener("click", () => ctx.close(true));

    const goBtn = document.createElement("button");
    goBtn.type = "button";
    goBtn.className = "btn-pearl tabnum";
    goBtn.id = "share-btn-go";
    goBtn.textContent = count > 1 ? t("share.openN", lang, { n: count }) : t("share.toCrop", lang);
    goBtn.addEventListener("click", () => {
      const selectedFiles = items.map((it) => it.file);
      AudioFX.playTick(1.04);
      Haptics.tap();
      ctx.close(false);
      void deps.onConfirmFiles(selectedFiles);
    });

    actions.append(cancelBtn, goBtn);
    body.appendChild(actions);
  }

  renderBody();
  panel.append(head, body);
}

/**
 * Регистрирует шторку `shareTarget` в едином `BottomSheet`.
 * @param {{ registerView: (kind: string, renderer: import("./bottomSheet.js").SheetViewRenderer) => void }} bottomSheet
 * @param {ShareTargetSheetDeps} deps
 */
export function registerShareTargetSheetView(bottomSheet, deps) {
  bottomSheet.registerView("shareTarget", (panel, payload, ctx) =>
    renderShareTargetSheet(panel, payload, ctx, deps)
  );
}
