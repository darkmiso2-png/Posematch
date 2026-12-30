import { t } from "../../core/i18n.js";
import { isNativeCapacitorRuntime } from "../../services/capacitorRuntime.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";

/**
 * Монтирует мягкий экран «Нет доступа к камере» со сквирклом Pozy (puzzled).
 */
export function mountCameraDeniedOverlay() {
  const overlay = document.createElement("div");
  overlay.id = "camera-fallback";
  overlay.className = "cam-denied-overlay";
  overlay.setAttribute("role", "alert");
  overlay.hidden = true;

  const mascot = createSquircleMascot({
    size: "lg",
    interactive: false,
    active: false,
    fixedExpression: "puzzled"
  });

  const title = document.createElement("h2");
  title.id = "camera-error-title";
  title.className = "cam-denied-title";
  title.textContent = t("cam.deniedTitle", "RU");

  const msg = document.createElement("p");
  msg.id = "camera-error-msg";
  msg.className = "cam-denied-sub";
  msg.textContent = t("cam.deniedSub", "RU");

  const steps = document.createElement("ol");
  steps.id = "camera-error-steps";
  steps.className = "cam-denied-steps";
  steps.hidden = true;
  const stepKeys = isNativeCapacitorRuntime()
    ? ["cam.deniedStep1Native", "cam.deniedStep2Native"]
    : ["cam.deniedStep1", "cam.deniedStep2"];
  for (const stepKey of stepKeys) {
    const li = document.createElement("li");
    markI18n(li, stepKey);
    steps.appendChild(li);
  }

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "cam-denied-actions";

  const btnRetryCam = document.createElement("button");
  btnRetryCam.id = "btn-retry-cam";
  btnRetryCam.type = "button";
  btnRetryCam.className = "btn-pearl cam-denied-cta";
  markI18n(btnRetryCam, "cam.enableBtn");

  const btnFallbackHub = document.createElement("button");
  btnFallbackHub.id = "btn-fallback-hub";
  btnFallbackHub.type = "button";
  btnFallbackHub.className = "cam-denied-secondary";
  markI18n(btnFallbackHub, "tab.poses");

  actionsWrap.append(btnRetryCam, btnFallbackHub);
  overlay.append(mascot.el, title, msg, steps, actionsWrap);
  return { overlay, mascot, title, msg, steps, btnRetryCam, btnFallbackHub };
}
