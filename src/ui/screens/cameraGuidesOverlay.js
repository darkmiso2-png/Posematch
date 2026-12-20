import { computeAspectCrop } from "../../core/aspectCropLogic.js";
import { sanitizeTargetPitchDeg } from "../../core/pitchGuidanceLogic.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  createOrientationService,
  needsOrientationPermission
} from "../../services/orientationService.js";
import { createCameraPitchGauge } from "./cameraPitchGauge.js";

const HORIZON_HAPTIC_COOLDOWN_MS = 450;
const FALLBACK_VIEWPORT_W = 390;
const FALLBACK_VIEWPORT_H = 844;

/**
 * Изолированный слой оверлеев Камеры: маска формата, сетка 3×3 (строго внутри кропа),
 * уровень горизонта 0° (#34D399 + одиночный Haptics.tick), вертикальная шкала целевого наклона,
 * отсчёт таймера и экранная вспышка.
 * @param {{
 *   viewportBox: HTMLElement,
 *   video: HTMLVideoElement,
 *   bottomEl?: HTMLElement | null,
 *   dockEl?: HTMLElement | null,
 *   onPitchPermissionChange?: () => void
 * }} deps
 */
export function createCameraGuidesOverlay({
  viewportBox,
  video,
  bottomEl = null,
  dockEl = null,
  onPitchPermissionChange
}) {
  const gridEl = document.createElement("div");
  gridEl.className = "cam-grid";
  gridEl.setAttribute("aria-hidden", "true");

  const maskEl = document.createElement("div");
  maskEl.className = "cam-aspect-mask";
  maskEl.setAttribute("aria-hidden", "true");
  maskEl.hidden = true;
  const barTop = document.createElement("div");
  barTop.className = "cam-aspect-bar cam-aspect-bar--top";
  const barBottom = document.createElement("div");
  barBottom.className = "cam-aspect-bar cam-aspect-bar--bottom";
  const barLeft = document.createElement("div");
  barLeft.className = "cam-aspect-bar cam-aspect-bar--left";
  const barRight = document.createElement("div");
  barRight.className = "cam-aspect-bar cam-aspect-bar--right";
  maskEl.append(barTop, barBottom, barLeft, barRight);

  const horizonEl = document.createElement("div");
  horizonEl.className = "cam-horizon";
  horizonEl.setAttribute("aria-hidden", "true");
  const tickLeft = document.createElement("span");
  tickLeft.className = "cam-horizon-tick";
  const horizonCenter = document.createElement("span");
  horizonCenter.className = "cam-horizon-center";
  const tickRight = document.createElement("span");
  tickRight.className = "cam-horizon-tick";
  horizonEl.append(tickLeft, horizonCenter, tickRight);

  const countdownEl = document.createElement("div");
  countdownEl.className = "cam-countdown tabnum";
  countdownEl.setAttribute("aria-live", "assertive");
  countdownEl.hidden = true;

  const screenFlashEl = document.createElement("div");
  screenFlashEl.className = "cam-screen-flash";
  screenFlashEl.setAttribute("aria-hidden", "true");
  screenFlashEl.hidden = true;

  viewportBox.append(gridEl, maskEl, horizonEl, countdownEl, screenFlashEl);

  /** @type {import("../../core/types.js").AspectRatio} */
  let currentAspect = "full";
  let gridEnabled = false;
  let horizonEnabled = false;
  /** @type {number | null} */
  let targetPitchDeg = null;
  let suppressed = false;
  let wasLevel = false;
  let lastLevelTickMs = 0;
  /** @type {number | null} */
  let currentTimerSec = null;

  function resetHorizonVisual() {
    wasLevel = false;
    horizonEl.classList.remove("is-level");
    horizonCenter.style.transform = "rotate(0deg)";
  }

  /** @type {() => void} */
  let startOrientationIfNeeded = () => {};
  const pitchGauge = createCameraPitchGauge({
    viewportBox,
    bottomEl,
    dockEl,
    onPermissionGranted: () => {
      startOrientationIfNeeded();
      onPitchPermissionChange?.();
    },
    onPermissionDismissed: () => {
      onPitchPermissionChange?.();
    }
  });

  const orientation = createOrientationService({
    onChange: (reading) => {
      if (suppressed || !reading.hasData) return;
      if (horizonEnabled) {
        const deg = Number.isFinite(reading.angleDeg) ? reading.angleDeg : 0;
        const visualDeg = Math.max(-45, Math.min(45, -deg));
        horizonCenter.style.transform = `rotate(${visualDeg.toFixed(1)}deg)`;
        horizonEl.classList.toggle("is-level", reading.isLevel);

        if (reading.isLevel && !wasLevel) {
          const now = Date.now();
          if (now - lastLevelTickMs >= HORIZON_HAPTIC_COOLDOWN_MS) {
            lastLevelTickMs = now;
            Haptics.tick();
          }
        }
        wasLevel = reading.isLevel;
      }
      if (targetPitchDeg !== null) pitchGauge.updateReading(reading);
    }
  });
  startOrientationIfNeeded = () => {
    if (!suppressed && (horizonEnabled || targetPitchDeg !== null) && !orientation.isActive()) {
      orientation.start();
    }
  };

  function readBoxSize() {
    const rect =
      typeof viewportBox.getBoundingClientRect === "function"
        ? viewportBox.getBoundingClientRect()
        : { width: 0, height: 0 };
    const w =
      rect.width > 0
        ? rect.width
        : viewportBox.clientWidth || video.videoWidth || FALLBACK_VIEWPORT_W;
    const h =
      rect.height > 0
        ? rect.height
        : viewportBox.clientHeight || video.videoHeight || FALLBACK_VIEWPORT_H;
    return { w, h };
  }

  /** @param {string} left @param {string} top @param {string} width @param {string} height */
  function syncOverlayCropBox(left, top, width, height) {
    gridEl.style.left = left;
    gridEl.style.top = top;
    gridEl.style.width = width;
    gridEl.style.height = height;
    const photoOverlayEl = /** @type {HTMLElement | null} */ (
      viewportBox.querySelector?.("#cam-photo-overlay") || null
    );
    if (photoOverlayEl) {
      photoOverlayEl.style.left = left;
      photoOverlayEl.style.top = top;
      photoOverlayEl.style.width = width;
      photoOverlayEl.style.height = height;
    }
  }

  function updateGeometry() {
    if (suppressed || currentAspect === "full") {
      maskEl.classList.remove("is-on");
      maskEl.hidden = true;
      barTop.style.height = "0px";
      barBottom.style.height = "0px";
      barLeft.style.width = "0px";
      barRight.style.width = "0px";
      syncOverlayCropBox("0px", "0px", "100%", "100%");
      return;
    }

    const { w, h } = readBoxSize();
    const crop = computeAspectCrop(w, h, currentAspect);
    if (!crop) {
      maskEl.classList.remove("is-on");
      maskEl.hidden = true;
      syncOverlayCropBox("0px", "0px", "100%", "100%");
      return;
    }

    const leftPct = (crop.sx / w) * 100;
    const topPct = (crop.sy / h) * 100;
    const widthPct = (crop.sw / w) * 100;
    const heightPct = (crop.sh / h) * 100;
    const rightPct = Math.max(0, 100 - leftPct - widthPct);
    const bottomPct = Math.max(0, 100 - topPct - heightPct);

    const hasCropBars = topPct > 0.05 || bottomPct > 0.05 || leftPct > 0.05 || rightPct > 0.05;
    maskEl.hidden = !hasCropBars;
    maskEl.classList.toggle("is-on", hasCropBars);

    barTop.style.height = `${topPct.toFixed(3)}%`;
    barBottom.style.height = `${bottomPct.toFixed(3)}%`;
    barLeft.style.top = `${topPct.toFixed(3)}%`;
    barLeft.style.bottom = `${bottomPct.toFixed(3)}%`;
    barLeft.style.width = `${leftPct.toFixed(3)}%`;
    barRight.style.top = `${topPct.toFixed(3)}%`;
    barRight.style.bottom = `${bottomPct.toFixed(3)}%`;
    barRight.style.width = `${rightPct.toFixed(3)}%`;

    syncOverlayCropBox(
      `${leftPct.toFixed(3)}%`,
      `${topPct.toFixed(3)}%`,
      `${widthPct.toFixed(3)}%`,
      `${heightPct.toFixed(3)}%`
    );
  }

  /** @param {number | null} secondsLeft */
  function setTimerCountdown(secondsLeft) {
    const active = !suppressed && typeof secondsLeft === "number" && secondsLeft > 0;
    currentTimerSec = active ? secondsLeft : null;
    if (!active) {
      countdownEl.classList.remove("is-on", "is-tick");
      countdownEl.textContent = "";
      countdownEl.hidden = true;
      return;
    }
    countdownEl.hidden = false;
    countdownEl.textContent = String(secondsLeft);
    countdownEl.classList.add("is-on");
    countdownEl.classList.remove("is-tick");
    void countdownEl.offsetWidth;
    countdownEl.classList.add("is-tick");
  }

  /** @param {boolean} active */
  function setScreenFlash(active) {
    const show = Boolean(active);
    screenFlashEl.hidden = !show;
    screenFlashEl.classList.toggle("is-on", show);
  }

  /**
   * @param {{
   *   grid: boolean,
   *   horizonLevel: boolean,
   *   aspectRatio: import("../../core/types.js").AspectRatio,
   *   hasCameraError: boolean,
   *   isCameraScreen: boolean,
   *   targetPitchDeg?: number | null,
   *   facingMode?: "user" | "environment" | "",
   *   hidePermissionPill?: boolean
   * }} next
   */
  function sync(next) {
    currentAspect = next.aspectRatio || "full";
    gridEnabled = Boolean(next.grid);
    horizonEnabled = Boolean(next.horizonLevel);
    targetPitchDeg = sanitizeTargetPitchDeg(next.targetPitchDeg ?? null);
    suppressed = Boolean(next.hasCameraError) || !next.isCameraScreen;

    gridEl.classList.toggle("is-on", gridEnabled && !suppressed);
    horizonEl.classList.toggle("is-on", horizonEnabled && !suppressed);
    pitchGauge.sync({
      targetPitchDeg,
      facingMode: next.facingMode ?? "",
      suppressed,
      hidePermissionPill: Boolean(next.hidePermissionPill)
    });

    if (suppressed) {
      orientation.stop();
      resetHorizonVisual();
      if (currentTimerSec !== null) setTimerCountdown(null);
    } else {
      attachObservers();
      if (!horizonEnabled) resetHorizonVisual();
      const wantSensor = horizonEnabled || targetPitchDeg !== null;
      if (wantSensor && !needsOrientationPermission()) {
        if (!orientation.isActive()) orientation.start();
      } else {
        orientation.stop();
      }
    }

    updateGeometry();
  }

  const handleResize = () => updateGeometry();
  /** @type {ResizeObserver | null} */
  let resizeObserver = null;
  let observersAttached = false;

  function attachObservers() {
    if (observersAttached) return;
    observersAttached = true;
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("resize", handleResize, { passive: true });
    }
    if (typeof video.addEventListener === "function") {
      video.addEventListener("loadedmetadata", handleResize);
    }
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(viewportBox);
    }
  }

  function detachObservers() {
    if (!observersAttached) return;
    observersAttached = false;
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("resize", handleResize);
    }
    if (typeof video.removeEventListener === "function") {
      video.removeEventListener("loadedmetadata", handleResize);
    }
  }

  attachObservers();

  function cleanup() {
    orientation.stop();
    resetHorizonVisual();
    pitchGauge.cleanup();
    setTimerCountdown(null);
    setScreenFlash(false);
    detachObservers();
  }

  return {
    sync,
    updateGeometry,
    setTimerCountdown,
    setScreenFlash,
    getPitchSnapshot: () => pitchGauge.getSnapshot(),
    isPitchPermissionPillVisible: () => pitchGauge.isPermissionPillVisible(),
    pitchGauge,
    cleanup
  };
}
