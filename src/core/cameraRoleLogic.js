/**
 * DOM-free логика ролей съёмки `[ Соло | Друг ]`, подсказок для модели и подписей статуса HUD.
 */
import { t } from "./i18n.js";

/**
 * Lossless-нормализация роли съёмки: любые неизвестные значения -> `"solo"`.
 * @param {unknown} raw
 * @returns {import("./types.js").ShootingRole}
 */
export function normalizeShootingRole(raw) {
  return raw === "friend" ? "friend" : "solo";
}

/**
 * Вычисляет безопасный патч настроек при переключении `[ Соло | Друг ]`.
 * В `"friend"` автоспуск запрещён (`"auto" -> "manual"`, `"burst"` сохраняется как ручная серия).
 * При возврате `"friend" -> "solo"` в режиме `"silhouette"` строго сохраняется `"manual"`.
 * @param {{
 *   nextRole: unknown,
 *   currentCaptureMode: import("./types.js").CaptureMode,
 *   prevSoloCaptureMode?: import("./types.js").CaptureMode | null,
 *   isSilhouette?: boolean
 * }} input
 * @returns {{ shootingRole: import("./types.js").ShootingRole, captureMode: import("./types.js").CaptureMode }}
 */
export function resolveRoleSwitchPatch(input) {
  const shootingRole = normalizeShootingRole(input.nextRole);
  const current = input.currentCaptureMode;
  if (shootingRole === "friend") {
    return {
      shootingRole,
      captureMode: current === "auto" ? "manual" : current
    };
  }
  if (input.isSilhouette) {
    return {
      shootingRole,
      captureMode: current === "burst" ? "burst" : "manual"
    };
  }
  if (current === "burst") {
    return { shootingRole, captureMode: "burst" };
  }
  const restored = input.prevSoloCaptureMode;
  if (restored === "auto" || restored === "manual" || restored === "burst") {
    return { shootingRole, captureMode: restored };
  }
  return { shootingRole, captureMode: "auto" };
}

/**
 * Адаптирует текстовую подсказку Камеры под роль `"friend"`:
 * на непустых подсказках в `in_frame` / `waiting` оборачивает в `'Скажи модели: «…»'` / `'Tell model: “…”'`.
 * На `locked`, `free` и системном `"Снимок сохранён!"` не оборачивает.
 * @param {string} hint
 * @param {import("./types.js").ShootingRole | unknown} role
 * @param {import("./types.js").CameraTrackingState | unknown} trackingState
 * @param {unknown} [lang]
 * @returns {string}
 */
export function formatRoleCameraHint(hint, role, trackingState, lang = "RU") {
  const clean = typeof hint === "string" ? hint.trim() : "";
  if (!clean) return "";
  if (normalizeShootingRole(role) !== "friend") return clean;
  if (trackingState === "locked" || trackingState === "free") return clean;
  if (
    clean === "Снимок сохранён!" ||
    clean === "Shot saved!" ||
    clean.startsWith("Скажи модели:") ||
    clean.startsWith("Tell model:")
  ) {
    return clean;
  }
  if (
    trackingState === "waiting" &&
    (clean === "Встань в кадр" || clean === "Step into the frame")
  ) {
    return t("cam.hud.askModelEnter", lang);
  }
  return t("cam.hud.tellModel", lang, { hint: clean });
}

/**
 * Короткая подпись статуса для Clear Glass HUD-кольца `#hud-pill`.
 * @param {import("./cameraHudLogic.js").HudVisualTier | unknown} tier
 * @param {unknown} [lang]
 * @returns {string}
 */
export function resolveHudStatusLabel(tier, lang = "RU") {
  if (tier === "lock") return t("cam.hud.lock", lang);
  if (tier === "hint") return t("cam.hud.hint", lang);
  if (tier === "search") return t("cam.hud.search", lang);
  return "";
}
