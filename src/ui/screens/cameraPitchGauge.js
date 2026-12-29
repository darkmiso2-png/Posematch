import { PITCH_TAG_FADE_MS, createPitchGuidanceState } from "../../core/pitchGuidanceLogic.js";
import { playPitchLockPing } from "../../services/audioFxV13.js";
import { Haptics } from "../../services/hapticsService.js";
import {
  needsOrientationPermission,
  requestOrientationPermission
} from "../../services/orientationService.js";
import { markI18n } from "../i18nDom.js";
import { createSquircleMascot } from "../squircleMascot.js";

/** @param {number | null} deg */
function formatPitchDegreeTag(deg) {
  if (typeof deg !== "number" || !Number.isFinite(deg)) return "";
  const r = Math.round(deg);
  return r > 0 ? `+${r}°` : r === 0 ? "0°" : `${r}°`;
}

/** @param {string} tag @param {string} cls @param {string} [id] */
function makeNode(tag, cls, id) {
  const el = document.createElement(tag);
  el.className = cls;
  if (id) el.id = id;
  return el;
}

/**
 * Вертикальная шкала целевого наклона камеры (`[2.7]`) справа от видоискателя
 * и iOS-пилюля запроса датчика наклона (`#cam-pitch-grant`, строго по клику).
 * Зелёная подсветка попадания задаётся исключительно CSS-классом `.is-locked`.
 * @param {{
 *   viewportBox: HTMLElement,
 *   bottomEl?: HTMLElement | null,
 *   dockEl?: HTMLElement | null,
 *   onPermissionGranted?: () => void,
 *   onPermissionDismissed?: () => void
 * }} deps
 */
export function createCameraPitchGauge({
  viewportBox,
  bottomEl,
  dockEl,
  onPermissionGranted,
  onPermissionDismissed
}) {
  const pitchState = createPitchGuidanceState();

  const wrapEl = makeNode("div", "cam-pitch-wrap", "cam-pitch-wrap");
  wrapEl.hidden = true;
  const tagEl = /** @type {HTMLButtonElement} */ (
    makeNode("button", "cam-pitch-tag clear-glass", "cam-pitch-tag")
  );
  tagEl.type = "button";
  markI18n(tagEl, "pitch.gaugeAria", "aria");
  const gaugeEl = makeNode("div", "cam-pitch-gauge", "cam-pitch-gauge");
  gaugeEl.setAttribute("aria-hidden", "true");
  const trackEl = makeNode("span", "cam-pitch-track");
  trackEl.setAttribute("aria-hidden", "true");
  const zoneEl = makeNode("span", "cam-pitch-zone", "cam-pitch-zone");
  const dotEl = makeNode("span", "cam-pitch-dot", "cam-pitch-dot");
  dotEl.hidden = true;
  const degEl = makeNode("span", "cam-pitch-deg tabnum", "cam-pitch-deg");
  gaugeEl.append(trackEl, zoneEl, dotEl, degEl);
  wrapEl.append(tagEl, gaugeEl);
  viewportBox.appendChild(wrapEl);

  const permWrapEl = makeNode("div", "cam-pitch-perm-wrap");
  permWrapEl.hidden = true;
  const permPillEl = makeNode("div", "cam-pozy-pill clear-glass is-warn");
  permPillEl.setAttribute("role", "status");
  permPillEl.setAttribute("aria-live", "polite");
  const chipHostEl = makeNode("span", "pozy-squircle--chip");
  chipHostEl.setAttribute("aria-hidden", "true");
  const permMascot = createSquircleMascot({
    size: "mini",
    interactive: false,
    active: false,
    fixedExpression: "puzzled"
  });
  chipHostEl.appendChild(permMascot.el);
  const permTextEl = markI18n(makeNode("span", "cam-pozy-pill-text"), "pitch.noSensor");
  const btnGrant = /** @type {HTMLButtonElement} */ (
    markI18n(makeNode("button", "cam-pozy-pill-cta", "cam-pitch-grant"), "common.allow")
  );
  btnGrant.type = "button";
  const btnDismiss = /** @type {HTMLButtonElement} */ (
    makeNode("button", "cam-pozy-pill-close", "cam-pitch-dismiss")
  );
  btnDismiss.type = "button";
  btnDismiss.textContent = "×";
  markI18n(btnDismiss, "common.hide", "aria");
  permPillEl.append(chipHostEl, permTextEl, btnGrant, btnDismiss);
  permWrapEl.appendChild(permPillEl);

  if (bottomEl && dockEl && dockEl.parentElement === bottomEl) {
    bottomEl.insertBefore(permWrapEl, dockEl);
  } else if (bottomEl) {
    bottomEl.appendChild(permWrapEl);
  } else {
    viewportBox.appendChild(permWrapEl);
  }

  let suppressed = false;
  let hidePermissionPill = false;
  let permDismissed = false;
  let wasLocked = false;
  /** @type {number | null} */
  let lastTargetPitchDeg = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let tagFadeTimerId = null;
  let isMounted = true;
  let cleanedUp = false;
  let mountEpoch = 0;
  let requestingPermission = false;
  let grantListenerAttached = false;

  function clearTagFadeTimer() {
    if (tagFadeTimerId !== null) {
      clearTimeout(tagFadeTimerId);
      tagFadeTimerId = null;
    }
    tagEl.classList.remove("is-faded");
    tagEl.tabIndex = 0;
    tagEl.removeAttribute("aria-hidden");
  }

  function scheduleTagFade() {
    clearTagFadeTimer();
    const myEpoch = mountEpoch;
    tagFadeTimerId = setTimeout(() => {
      tagFadeTimerId = null;
      if (!isMounted || cleanedUp || myEpoch !== mountEpoch) return;
      tagEl.classList.add("is-faded");
      tagEl.tabIndex = -1;
      tagEl.setAttribute("aria-hidden", "true");
    }, PITCH_TAG_FADE_MS);
  }

  function render() {
    const snap = pitchState.getSnapshot();
    const needsPerm = needsOrientationPermission();
    permWrapEl.hidden = !(
      snap.active &&
      !suppressed &&
      needsPerm &&
      !permDismissed &&
      !hidePermissionPill
    );

    if (!snap.active || suppressed || needsPerm) {
      clearTagFadeTimer();
      wasLocked = false;
      wrapEl.hidden = true;
      wrapEl.classList.remove("is-ready", "is-locked");
      dotEl.hidden = true;
      degEl.textContent = "";
      return;
    }

    wrapEl.hidden = false;
    wrapEl.classList.toggle("is-ready", snap.hasData);
    wrapEl.classList.toggle("is-locked", snap.isLocked);
    zoneEl.style.top = `${snap.targetPct.toFixed(1)}%`;
    dotEl.hidden = !snap.hasData;
    dotEl.style.top = `${snap.currentPct.toFixed(1)}%`;
    degEl.textContent = snap.hasData ? formatPitchDegreeTag(snap.currentPitchDeg) : "";
    tagEl.textContent = snap.label;

    if (snap.isLocked && !wasLocked) {
      playPitchLockPing(false);
      Haptics.tick();
      scheduleTagFade();
    } else if (!snap.isLocked && wasLocked) {
      clearTagFadeTimer();
    }
    wasLocked = snap.isLocked;
  }

  async function handleGrantClick() {
    if (requestingPermission || !isMounted || cleanedUp) return;
    const myEpoch = mountEpoch;
    requestingPermission = true;
    btnGrant.disabled = true;
    try {
      const granted = await requestOrientationPermission();
      if (!isMounted || cleanedUp || myEpoch !== mountEpoch) return;
      render();
      if (granted) onPermissionGranted?.();
    } finally {
      requestingPermission = false;
      if (isMounted && !cleanedUp && myEpoch === mountEpoch) btnGrant.disabled = false;
    }
  }

  function handleDismissClick() {
    if (!isMounted || cleanedUp) return;
    permDismissed = true;
    Haptics.tick();
    render();
    onPermissionDismissed?.();
  }

  function attachGrantListener() {
    if (grantListenerAttached) return;
    grantListenerAttached = true;
    btnGrant.addEventListener("click", handleGrantClick);
    btnDismiss.addEventListener("click", handleDismissClick);
  }

  function detachGrantListener() {
    if (!grantListenerAttached) return;
    grantListenerAttached = false;
    btnGrant.removeEventListener("click", handleGrantClick);
    btnDismiss.removeEventListener("click", handleDismissClick);
  }

  attachGrantListener();

  /** @param {{ targetPitchDeg?: number | null, facingMode?: "user" | "environment" | "", suppressed: boolean, hidePermissionPill?: boolean, lang?: unknown }} next */
  function sync(next) {
    suppressed = Boolean(next.suppressed);
    hidePermissionPill = Boolean(next.hidePermissionPill);
    if (!suppressed) {
      isMounted = true;
      cleanedUp = false;
      attachGrantListener();
    }
    const snap = pitchState.update({
      targetPitchDeg: next.targetPitchDeg ?? null,
      facingMode: next.facingMode ?? "",
      ...(next.lang !== undefined ? { lang: next.lang } : {})
    });
    if (snap.targetPitchDeg !== lastTargetPitchDeg) {
      lastTargetPitchDeg = snap.targetPitchDeg;
      clearTagFadeTimer();
      wasLocked = false;
    }
    if (suppressed) pitchState.reset();
    render();
  }

  /** @param {import("../../services/orientationService.js").OrientationReading} reading */
  function updateReading(reading) {
    if (suppressed || cleanedUp || !reading?.hasData) return;
    pitchState.update({ rawPitchDeg: reading.pitchDeg, hasData: true });
    render();
  }

  function cleanup() {
    mountEpoch += 1;
    isMounted = false;
    cleanedUp = true;
    suppressed = true;
    permDismissed = false;
    requestingPermission = false;
    btnGrant.disabled = false;
    wasLocked = false;
    clearTagFadeTimer();
    detachGrantListener();
    pitchState.reset();
    wrapEl.hidden = true;
    wrapEl.classList.remove("is-ready", "is-locked");
    permWrapEl.hidden = true;
    dotEl.hidden = true;
    degEl.textContent = "";
    permMascot.update({ active: false });
  }

  return {
    sync,
    updateReading,
    getSnapshot: () => pitchState.getSnapshot(),
    isPermissionPillVisible: () => !permWrapEl.hidden,
    cleanup
  };
}
