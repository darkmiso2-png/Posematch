/**
 * Шторка приёма фото из PWA Web Share Target (`shareTarget`, `[0.15]`, 1..4 фото).
 * Без сырых имён файлов и МБ; гарантированно отзывает все `blob:` URL через `ctx.registerCleanup`.
 */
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
    "Фото для новой позы",
    "Остаётся только у тебя",
    () => ctx.close(true),
    "Закрыть принятые фото"
  );

  const body = document.createElement("div");
  body.className = "share-sheet-body";

  function renderBody() {
    body.replaceChildren();

    if (items.length === 0) {
      const copy = resolveShareTargetErrorCopy(errorCode || "empty");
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
      cancelBtn.textContent = copy.tone === "danger" ? "Закрыть" : "Отмена";
      cancelBtn.addEventListener("click", () => ctx.close(true));

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn-pearl";
      retryBtn.id = "share-btn-retry";
      retryBtn.textContent = "Выбрать фото";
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
    img.alt = "Принятое фото";
    card.appendChild(img);

    if (count > 1) {
      const badgeRow = document.createElement("div");
      badgeRow.className = "share-badge-row";
      const counter = document.createElement("span");
      counter.className = "share-pill clear-glass tabnum";
      counter.textContent = `${activeIdx + 1} из ${count}`;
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
        thumb.setAttribute("role", "button");
        thumb.setAttribute("tabindex", "0");
        thumb.setAttribute("aria-label", `Фото ${idx + 1}`);

        const tImg = document.createElement("img");
        tImg.src = it.url;
        tImg.alt = "";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "share-thumb-del";
        delBtn.dataset.del = String(idx);
        delBtn.setAttribute("aria-label", `Убрать фото ${idx + 1}`);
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

        const selectThumb = () => {
          if (idx === activeIdx) return;
          activeIdx = idx;
          AudioFX.playTick(1.06);
          Haptics.tick();
          renderBody();
        };
        thumb.addEventListener("click", selectThumb);
        thumb.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            selectThumb();
          }
        });

        thumb.append(tImg, delBtn);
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
    cancelBtn.textContent = "Отмена";
    cancelBtn.addEventListener("click", () => ctx.close(true));

    const goBtn = document.createElement("button");
    goBtn.type = "button";
    goBtn.className = "btn-pearl tabnum";
    goBtn.id = "share-btn-go";
    goBtn.textContent = count > 1 ? `Открыть ${count} фото` : "Продолжить";
    goBtn.addEventListener("click", () => {
      const selectedFiles = items.map((it) => it.file);
      AudioFX.opticalDroplet(true);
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
