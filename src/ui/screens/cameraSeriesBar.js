import { t } from "../../core/i18n.js";
import { buildPlaylistUiSnapshot } from "../../core/playlistSessionLogic.js";
import { AudioFX } from "../../services/audioFx.js";
import { Haptics } from "../../services/hapticsService.js";
import { getState, navigateTo, setPoseQueueIndex } from "../../state/store.js";
import { createCameraPlaylistDom } from "./cameraPlaylistDom.js";
import { createCameraSeriesSwipe } from "./cameraSeriesSwipe.js";

/**
 * Находит `.app-shell` предка без опоры на `Element.closest` (совместимость с DOM-моками).
 * @param {HTMLElement | undefined} root
 * @returns {HTMLElement | null}
 */
function resolveAppShell(root) {
  let cur = /** @type {any} */ (root || null);
  while (cur && typeof cur === "object") {
    if (cur.classList?.contains?.("app-shell")) return cur;
    cur = cur.parentElement || null;
  }
  return null;
}

/**
 * Капсула плейлиста поз (`[3.1]`), плашка статуса серии (`[2.2]`), кнопка метки (`[AI-24]`)
 * и горизонтальный свайп по видоискателю с живым превью.
 * @param {{
 *   screenRoot?: HTMLElement,
 *   viewportBox: HTMLElement,
 *   bottomEl: HTMLElement,
 *   dockEl: HTMLElement,
 *   isDockOpen?: () => boolean,
 *   isSuppressedByPitchPermission?: () => boolean,
 *   onStepPose?: (nextIndex: number, dir: 1 | -1) => void,
 *   onToggleAnchor?: () => void,
 *   onOpenGallery?: () => void,
 *   onPlaylistInfo?: (snapshot: import("../../core/playlistSessionLogic.js").PlaylistUiSnapshot) => void,
 *   onInteraction?: () => void
 * }} options
 */
export function createCameraSeriesBar(options) {
  const {
    screenRoot,
    viewportBox,
    bottomEl,
    dockEl,
    isDockOpen,
    isSuppressedByPitchPermission,
    onStepPose,
    onToggleAnchor,
    onOpenGallery,
    onPlaylistInfo,
    onInteraction
  } = options;

  const wrap = document.createElement("div");
  wrap.id = "cam-series-bar";
  wrap.className = "cam-queue-pill-wrap cam-dimmable";
  wrap.hidden = true;
  bottomEl.insertBefore(wrap, dockEl);

  let renderedKey = "";
  let anchorActive = false;
  /** @type {import("../cameraBurstPlaylistFlow.js").BurstPillStatus | null} */
  let burstStatus = null;
  /** @type {import("../cameraBurstPlaylistFlow.js").PlaylistBannerState | null} */
  let playlistBanner = null;
  /** @type {import("../../core/types.js").AppState | null} */
  let lastState = null;

  /** @param {import("../../core/types.js").AppState} [st] */
  function canSwipe(st = getState()) {
    return Boolean(
      st.activeReference &&
      !st.runtime.cameraError &&
      Array.isArray(st.poseQueue) &&
      st.poseQueue.length >= 2
    );
  }

  /** @param {1 | -1} dir */
  function stepQueue(dir) {
    const st = getState();
    if (!canSwipe(st)) return false;
    const len = st.poseQueue.length;
    const curIdx = Math.max(0, Math.min(len - 1, st.poseQueueIndex));
    const nextIdx = curIdx + dir;
    if (nextIdx < 0 || nextIdx >= len) return false;
    AudioFX.playTick();
    Haptics.tick();
    playlistBanner = null;
    onInteraction?.();
    setPoseQueueIndex(nextIdx);
    onStepPose?.(nextIdx, dir);
    return true;
  }

  const swipe = createCameraSeriesSwipe({
    viewportBox,
    canSwipe,
    isDockOpen,
    onStep: (dir) => {
      stepQueue(dir);
    }
  });

  const playlistDom = createCameraPlaylistDom({
    wrap,
    onStep: (dir) => {
      stepQueue(dir);
    },
    onToggleAnchor: () => {
      onInteraction?.();
      onToggleAnchor?.();
    },
    onOpenGallery: () => {
      onInteraction?.();
      if (onOpenGallery) onOpenGallery();
      else navigateTo("gallery");
    },
    onPlaylistInfo: (snapshot) => {
      onInteraction?.();
      onPlaylistInfo?.(snapshot);
    }
  });

  /** @param {boolean} active */
  function syncSeriesBarClasses(active) {
    screenRoot?.classList.toggle("has-series-bar", active);
    resolveAppShell(screenRoot || viewportBox)?.classList.toggle("has-series-bar", active);
  }

  /** @param {import("../../core/types.js").AppState} state */
  function render(state) {
    lastState = state;
    const hasQueue = Boolean(
      state.activeReference &&
      !state.runtime.cameraError &&
      Array.isArray(state.poseQueue) &&
      state.poseQueue.length >= 2
    );
    const hasBurst = Boolean(burstStatus && !state.runtime.cameraError);
    const suppressedByPitch = Boolean(isSuppressedByPitchPermission?.());
    const hiddenByDock = Boolean(isDockOpen?.());
    const show = !hiddenByDock && (hasBurst || (hasQueue && !suppressedByPitch));

    wrap.hidden = !show;
    syncSeriesBarClasses(show);
    swipe.syncSwipeable(state);

    if (!show) {
      swipe.resetPeek();
      if (renderedKey) {
        renderedKey = "";
        playlistDom.clear();
      }
      return;
    }

    const lang = state.settings?.lang || "RU";

    if (hasBurst && burstStatus) {
      const key = `burst:${lang}:${burstStatus.phase}:${burstStatus.completed}:${burstStatus.total}:${burstStatus.bestBurstIndex ?? ""}`;
      if (key === renderedKey) return;
      renderedKey = key;
      playlistDom.renderBurstPill(burstStatus, lang);
      return;
    }

    if (playlistBanner) {
      const bannerText =
        playlistBanner.phase === "completed" ? t("pl.complete", lang) : playlistBanner.text;
      const key = `banner:${lang}:${playlistBanner.phase}:${bannerText}`;
      if (key === renderedKey) return;
      renderedKey = key;
      playlistDom.renderPlaylistBanner({ ...playlistBanner, text: bannerText }, lang);
      return;
    }

    const poses = [...(state.savedCalibrations || []), ...(state.presets || [])];
    const snapshot = buildPlaylistUiSnapshot({
      poseQueue: state.poseQueue,
      poseQueueIndex: state.poseQueueIndex,
      poses,
      myPacks: state.myPacks,
      phase: "active",
      activeRef: state.activeReference,
      lang
    });
    const key = `pl:${lang}:${snapshot.index}:${snapshot.total}:${snapshot.poseName}`;
    if (key === renderedKey) return;
    renderedKey = key;
    playlistDom.renderPlaylistRow(snapshot, lang);
  }

  /** @param {import("../cameraBurstPlaylistFlow.js").BurstPillStatus | null} next */
  function setBurstStatus(next) {
    burstStatus = next;
    render(lastState || getState());
  }

  /** @param {import("../cameraBurstPlaylistFlow.js").PlaylistBannerState | null} next */
  function setPlaylistBanner(next) {
    playlistBanner = next;
    render(lastState || getState());
  }

  /** @param {boolean} next */
  function setAnchorActive(next) {
    const resolved = Boolean(next);
    if (anchorActive === resolved) return;
    anchorActive = resolved;
    render(lastState || getState());
  }

  return {
    el: wrap,
    render,
    stepQueue,
    syncSwipeable: swipe.syncSwipeable,
    setBurstStatus,
    setPlaylistBanner,
    setAnchorActive,
    hasBurstStatus: () => Boolean(burstStatus),
    /** @param {boolean} _hidden - BUG-48: серия остаётся видимой, тост поднимается выше */
    setToastHidden(_hidden) {
      wrap.classList.remove("is-toast-hidden");
      wrap.removeAttribute("aria-hidden");
    },
    cleanup() {
      burstStatus = null;
      playlistBanner = null;
      anchorActive = false;
      renderedKey = "";
      lastState = null;
      swipe.cleanup();
      playlistDom.cleanup();
      wrap.hidden = true;
      syncSeriesBarClasses(false);
    }
  };
}
