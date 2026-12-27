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
  title.textContent = "Нет доступа к камере";

  const msg = document.createElement("p");
  msg.id = "camera-error-msg";
  msg.className = "cam-denied-sub";
  msg.textContent = "Дай заглянуть в камеру — без неё не поймаю позу";

  const steps = document.createElement("ol");
  steps.id = "camera-error-steps";
  steps.className = "cam-denied-steps";
  steps.hidden = true;
  for (const stepText of [
    "Нажми на значок замка или «АА» в адресной строке браузера",
    "Разреши доступ к камере для Pozy и нажми «Включить камеру»"
  ]) {
    const li = document.createElement("li");
    li.textContent = stepText;
    steps.appendChild(li);
  }

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "cam-denied-actions";

  const btnRetryCam = document.createElement("button");
  btnRetryCam.id = "btn-retry-cam";
  btnRetryCam.type = "button";
  btnRetryCam.className = "btn-pearl cam-denied-cta";
  btnRetryCam.textContent = "Включить камеру";

  const btnFallbackHub = document.createElement("button");
  btnFallbackHub.id = "btn-fallback-hub";
  btnFallbackHub.type = "button";
  btnFallbackHub.className = "cam-denied-secondary";
  btnFallbackHub.textContent = "Позы";

  actionsWrap.append(btnRetryCam, btnFallbackHub);
  overlay.append(mascot.el, title, msg, steps, actionsWrap);
  return { overlay, mascot, title, msg, steps, btnRetryCam, btnFallbackHub };
}
