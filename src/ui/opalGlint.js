import { isNativeCapacitorRuntime } from "../services/capacitorRuntime.js";

const GLINT_MIN_WRITE_INTERVAL_MS = 50;

/**
 * Живой угол оптического блика (--opal-angle) для Lens Coating Liquid Glass:
 * реагирует на движение указателя, наклон устройства (DeviceOrientationEvent) и мягко дрейфует.
 * При prefers-reduced-motion: reduce или в нативном Android WebView фиксируется на 135deg
 * без 120 Гц пересчёта стилей всего DOM-дерева.
 * @param {HTMLElement | null} targetEl
 * @returns {() => void}
 */
export function installOpalGlint(targetEl) {
  if (!targetEl || typeof window === "undefined") {
    return () => {};
  }

  const prefersReduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced || isNativeCapacitorRuntime()) {
    targetEl.style.setProperty("--opal-angle", "135deg");
    return () => {};
  }

  let pointerOffset = 0;
  let tiltOffset = 0;
  let currentAngle = 135;
  let lastWritten = 135;
  let lastWriteMs = 0;
  let rafId = 0;
  let stopped = false;

  /** @param {PointerEvent} e */
  const handlePointerMove = (e) => {
    const rect = targetEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(-1.4, Math.min(1.4, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1.4, Math.min(1.4, ((e.clientY - rect.top) / rect.height) * 2 - 1));
    pointerOffset = nx * 28 + ny * 18;
  };

  /** @param {DeviceOrientationEvent} e */
  const handleDeviceOrientation = (e) => {
    if (typeof e.gamma !== "number" && typeof e.beta !== "number") return;
    const g = Math.max(-45, Math.min(45, e.gamma ?? 0));
    const b = Math.max(-45, Math.min(45, (e.beta ?? 45) - 45));
    tiltOffset = g * 0.9 + b * 0.55;
  };

  /** @param {number} now */
  const tick = (now) => {
    rafId = 0;
    if (stopped) return;
    if (typeof document !== "undefined" && document.hidden) return;
    const idleWave = Math.sin(now * 0.00072) * 8.5 + Math.cos(now * 0.00041) * 4.0;
    const targetAngle = 135 + pointerOffset + tiltOffset + idleWave;
    currentAngle += (targetAngle - currentAngle) * 0.085;
    if (
      Math.abs(currentAngle - lastWritten) >= 0.15 &&
      now - lastWriteMs >= GLINT_MIN_WRITE_INTERVAL_MS
    ) {
      lastWritten = currentAngle;
      lastWriteMs = now;
      targetEl.style.setProperty("--opal-angle", `${currentAngle.toFixed(1)}deg`);
    }
    rafId = window.requestAnimationFrame(tick);
  };

  const handleVisibilityChange = () => {
    if (stopped || typeof document === "undefined") return;
    if (document.hidden) {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  if ("DeviceOrientationEvent" in window) {
    window.addEventListener("deviceorientation", handleDeviceOrientation, { passive: true });
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  rafId = window.requestAnimationFrame(tick);

  return () => {
    stopped = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener("pointermove", handlePointerMove);
    if ("DeviceOrientationEvent" in window) {
      window.removeEventListener("deviceorientation", handleDeviceOrientation);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  };
}
