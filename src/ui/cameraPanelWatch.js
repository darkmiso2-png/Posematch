/**
 * Определяет, открыта ли панель морфинг-дока Камеры («Вид» или «Режим съёмки»).
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} view
 * @returns {boolean}
 */
export function isCameraPanelOpen(view) {
  const vAny = /** @type {{ isDockOpen?: () => boolean }} */ (/** @type {unknown} */ (view));
  if (typeof vAny.isDockOpen === "function") return Boolean(vAny.isDockOpen());
  const container =
    view.overlayCanvas?.parentElement?.parentElement || view.overlayCanvas?.parentElement || null;
  if (
    container &&
    typeof container.querySelector === "function" &&
    container.querySelector(
      "#morph-dock.is-expanded, .morph-dock.is-expanded, .morph-dock-wrap.is-dock-open"
    )
  ) {
    return true;
  }
  if (typeof document !== "undefined" && typeof document.querySelector === "function") {
    return Boolean(
      document.querySelector(
        ".app-shell.has-morph-open, #morph-dock.is-expanded, .morph-dock-wrap.is-dock-open"
      )
    );
  }
  return false;
}

/**
 * Подписывается на изменения состояния панелей Камеры («Вид», «Режим съёмки»).
 * @param {ReturnType<import("./screens/cameraScreen.js").createCameraScreen>} view
 * @param {() => void} onChange
 * @returns {() => void}
 */
export function watchCameraPanels(view, onChange) {
  const box = view.overlayCanvas?.parentElement;
  if (!box || typeof box.addEventListener !== "function") return () => {};
  box.addEventListener("click", onChange);
  const dockEl =
    typeof box.querySelector === "function"
      ? box.querySelector("#morph-dock") ||
        box.querySelector(".morph-dock") ||
        box.querySelector(".morph-dock-wrap")
      : null;
  const observer =
    dockEl &&
    typeof MutationObserver !== "undefined" &&
    typeof Node !== "undefined" &&
    dockEl instanceof Node
      ? new MutationObserver(onChange)
      : null;
  if (observer && dockEl) {
    observer.observe(dockEl, { attributes: true, attributeFilter: ["class"], subtree: false });
  }
  return () => {
    box.removeEventListener("click", onChange);
    observer?.disconnect();
  };
}
