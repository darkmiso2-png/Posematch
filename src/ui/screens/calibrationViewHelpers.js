import { filterHiddenJointsForFraming } from "../../core/calibrationFramingLogic.js";
import {
  canvasToNormalized,
  findNearestJoint,
  getHiddenJoints,
  isDragExceeded,
  shouldTriggerDoubleTap
} from "../../core/calibrationLogic.js";
import { t } from "../../core/i18n.js";

/**
 * @typedef {Object} CalibrationGestureCallbacks
 * @property {() => import("../../core/types.js").JointPoint[] | null} getLandmarks
 * @property {() => boolean} [isDisabled]
 * @property {(jointIdx: number) => void} onDragStart
 * @property {(jointIdx: number, normX: number, normY: number) => void} onDragMove
 * @property {() => void} onDragEnd
 * @property {(jointIdx: number) => void} onSingleTap
 * @property {(jointIdx: number) => void} onToggleJoint
 * @property {() => void} onRedraw
 */

/**
 * Однократно запекает отзеркаленное изображение эталона в JPEG Data URL.
 * @param {HTMLImageElement} img
 * @param {number} fallbackW
 * @param {number} fallbackH
 * @returns {string}
 */
export function bakeMirroredImageDataUrl(img, fallbackW, fallbackH) {
  const w = img.naturalWidth || fallbackW || 360;
  const h = img.naturalHeight || fallbackH || 480;
  const offscreen = document.createElement("canvas");
  offscreen.width = w;
  offscreen.height = h;
  try {
    const octx = offscreen.getContext("2d");
    if (!octx) return img.src;
    octx.translate(w, 0);
    octx.scale(-1, 1);
    octx.drawImage(img, 0, 0, w, h);
    return offscreen.toDataURL("image/jpeg", 0.9);
  } finally {
    offscreen.width = 0;
    offscreen.height = 0;
  }
}

/**
 * Перевод clientX/clientY PointerEvent в логические координаты буфера Canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {{ clientX: number, clientY: number }} e
 * @returns {{ x: number, y: number }}
 */
function getCanvasPointerPos(canvas, e) {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height || !canvas.width || !canvas.height) {
    return { x: 0, y: 0 };
  }
  return {
    x: ((e.clientX - r.left) / r.width) * canvas.width,
    y: ((e.clientY - r.top) / r.height) * canvas.height
  };
}

/**
 * Безопасный DOM-рендер блока скрытых точек через textContent с учётом кадрирования.
 * @param {HTMLElement} chipsContainer
 * @param {HTMLElement} countEl
 * @param {HTMLButtonElement} restoreAllBtn
 * @param {import("../../core/types.js").JointPoint[]} landmarks
 * @param {import("../../core/types.js").PoseFraming} [framing]
 * @param {unknown} [lang]
 * @returns {number} Количество скрытых точек в текущем кадрировании
 */
export function renderHiddenJointChips(
  chipsContainer,
  countEl,
  restoreAllBtn,
  landmarks,
  framing = "full",
  lang = "RU"
) {
  const hidden = filterHiddenJointsForFraming(getHiddenJoints(landmarks, lang), framing);
  countEl.textContent = String(hidden.length);
  restoreAllBtn.hidden = hidden.length === 0;
  chipsContainer.replaceChildren();

  for (const item of hidden) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "calib-chip-btn";
    chip.dataset.jointIndex = String(item.index);
    chip.textContent = `+ ${item.name}`;
    chip.title = t("calib.restoreJoint", lang, { name: item.name });
    chipsContainer.appendChild(chip);
  }
  return hidden.length;
}

/**
 * Подключает Pointer Events и ПКМ для перетаскивания и вкл/выкл суставов на холсте калибровки.
 * @param {HTMLCanvasElement} canvas
 * @param {CalibrationGestureCallbacks} callbacks
 * @returns {{ reset: () => void, getDraggedJointIndex: () => number }}
 */
export function bindCalibrationCanvasGestures(canvas, callbacks) {
  /** @type {number | null} */
  let activePointerId = null;
  let pressedJointIdx = -1;
  let pressStartPos = { x: 0, y: 0 };
  let isDragging = false;
  /** @type {import("../../core/calibrationLogic.js").TapRecord | null} */
  let lastTap = null;

  function reset() {
    if (activePointerId !== null) {
      releasePointer(activePointerId);
    }
    activePointerId = null;
    pressedJointIdx = -1;
    isDragging = false;
    lastTap = null;
  }

  /** @param {number} pointerId */
  function releasePointer(pointerId) {
    if (
      typeof canvas.hasPointerCapture === "function" &&
      canvas.hasPointerCapture(pointerId) &&
      typeof canvas.releasePointerCapture === "function"
    ) {
      canvas.releasePointerCapture(pointerId);
    }
    activePointerId = null;
    pressedJointIdx = -1;
    isDragging = false;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (callbacks.isDisabled?.()) return;
    if (activePointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const landmarks = callbacks.getLandmarks();
    if (!landmarks) return;
    const pos = getCanvasPointerPos(canvas, e);
    const idx = findNearestJoint(landmarks, pos.x, pos.y, canvas.width, canvas.height);
    if (idx < 0) {
      lastTap = null;
      return;
    }
    activePointerId = e.pointerId;
    pressedJointIdx = idx;
    pressStartPos = pos;
    isDragging = false;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Игнорируем отказ capture на некоторых мобильных браузерах
    }
    callbacks.onRedraw();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== activePointerId || pressedJointIdx < 0) return;
    const landmarks = callbacks.getLandmarks();
    if (!landmarks) return;
    const pos = getCanvasPointerPos(canvas, e);
    if (!isDragging && isDragExceeded(pressStartPos, pos)) {
      isDragging = true;
      lastTap = null;
      callbacks.onDragStart(pressedJointIdx);
    }
    if (isDragging) {
      const norm = canvasToNormalized(pos.x, pos.y, canvas.width, canvas.height);
      callbacks.onDragMove(pressedJointIdx, norm.x, norm.y);
    }
  });

  canvas.addEventListener("pointerup", (e) => {
    if (e.pointerId !== activePointerId) return;
    const pos = getCanvasPointerPos(canvas, e);
    const releasedIdx = pressedJointIdx;
    const wasDragging = isDragging;
    releasePointer(e.pointerId);

    if (!wasDragging && releasedIdx >= 0) {
      const nextTap = { idx: releasedIdx, x: pos.x, y: pos.y, time: performance.now() };
      if (shouldTriggerDoubleTap(lastTap, nextTap)) {
        lastTap = null;
        callbacks.onToggleJoint(releasedIdx);
      } else {
        lastTap = nextTap;
        callbacks.onSingleTap(releasedIdx);
      }
      return;
    }
    callbacks.onDragEnd();
  });

  canvas.addEventListener("pointercancel", (e) => {
    if (e.pointerId !== activePointerId) return;
    releasePointer(e.pointerId);
    callbacks.onDragEnd();
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (callbacks.isDisabled?.()) return;
    const landmarks = callbacks.getLandmarks();
    if (!landmarks) return;
    const pos = getCanvasPointerPos(canvas, e);
    const idx = findNearestJoint(landmarks, pos.x, pos.y, canvas.width, canvas.height);
    if (idx >= 0) {
      lastTap = null;
      callbacks.onToggleJoint(idx);
    }
  });

  return {
    reset,
    getDraggedJointIndex: () => (isDragging ? pressedJointIdx : -1)
  };
}
