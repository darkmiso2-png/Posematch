import { CALIBRATION_LOUPE_SIZE, computeLoupePosition } from "../../core/calibrationLoupeLogic.js";
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../../core/constants.js";
import { isJointActive, midpoint } from "../../core/poseMath.js";

const DEFAULT_COAT_C1 = "#fbcfe8";
const DEFAULT_COAT_C2 = "#fde68a";
const ACTIVE_JOINT_COLOR = "#FFFFFF";
const LOUPE_ZOOM = 2.6;

/**
 * @typedef {Object} CoatingPalette
 * @property {string} c1
 * @property {string} c2
 */

/**
 * Считывает текущие CSS-переменные покрытия (--coat-c1 / --coat-c2) для рендера на Canvas.
 * @param {HTMLElement | null} [el]
 * @returns {CoatingPalette}
 */
export function readCalibrationCoatingPalette(el = null) {
  const target =
    el?.closest?.(".app-shell") ||
    el ||
    (typeof document !== "undefined" ? document.querySelector(".app-shell") : null) ||
    (typeof document !== "undefined" ? document.documentElement : null);

  if (!target || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { c1: DEFAULT_COAT_C1, c2: DEFAULT_COAT_C2 };
  }
  const styles = window.getComputedStyle(target);
  return {
    c1: styles.getPropertyValue("--coat-c1").trim() || DEFAULT_COAT_C1,
    c2: styles.getPropertyValue("--coat-c2").trim() || DEFAULT_COAT_C2
  };
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {CoatingPalette} palette
 */
function createBoneStroke(ctx, width, height, palette) {
  if (typeof ctx.createLinearGradient !== "function") return palette.c1;
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.c1);
  grad.addColorStop(1, palette.c2);
  return grad;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement | null} img
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {boolean} isMirrored
 */
function drawBackdrop(ctx, img, width, height, lms, isMirrored) {
  if (img) {
    ctx.save();
    if (isMirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(img, 0, 0, width, height);
    ctx.restore();
    ctx.fillStyle = "rgba(8, 10, 16, 0.24)";
    ctx.fillRect(0, 0, width, height);
    return;
  }

  ctx.fillStyle = "#131720";
  ctx.fillRect(0, 0, width, height);
  if (
    isJointActive(lms[11]) &&
    isJointActive(lms[12]) &&
    isJointActive(lms[23]) &&
    isJointActive(lms[24])
  ) {
    ctx.save();
    ctx.fillStyle = "rgba(248, 250, 252, 0.12)";
    ctx.beginPath();
    ctx.moveTo(lms[11].x * width, lms[11].y * height);
    ctx.lineTo(lms[12].x * width, lms[12].y * height);
    ctx.lineTo(lms[24].x * width, lms[24].y * height);
    ctx.lineTo(lms[23].x * width, lms[23].y * height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {import("../../core/types.js").JointPoint[]} lms
 * @param {number} activeJointIdx
 * @param {CoatingPalette} palette
 * @param {number} [scaleFactor]
 */
function drawSkeletonLayer(ctx, width, height, lms, activeJointIdx, palette, scaleFactor = 1) {
  const boneStroke = createBoneStroke(ctx, width, height, palette);
  const inv = 1 / Math.max(0.5, scaleFactor);

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const b of BONE_CONNECTIONS) {
    const a = lms[b.a];
    const bp = lms[b.b];
    if (!a || !bp) continue;
    const active = isJointActive(a) && isJointActive(bp);
    ctx.setLineDash(active ? [] : [5 * inv, 5 * inv]);
    ctx.lineWidth = (active ? 3.5 : 1.8) * inv;
    ctx.strokeStyle = active ? boneStroke : "rgba(162, 171, 188, 0.36)";
    ctx.beginPath();
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(bp.x * width, bp.y * height);
    ctx.stroke();
  }

  if (lms[11] && lms[12] && lms[0]) {
    const headOn = isJointActive(lms[11]) && isJointActive(lms[12]) && isJointActive(lms[0]);
    const sh = midpoint(lms[11], lms[12]);
    ctx.setLineDash(headOn ? [] : [5 * inv, 5 * inv]);
    ctx.lineWidth = (headOn ? 3.5 : 1.8) * inv;
    ctx.strokeStyle = headOn ? boneStroke : "rgba(162, 171, 188, 0.36)";
    ctx.beginPath();
    ctx.moveTo(sh.x * width, sh.y * height);
    ctx.lineTo(lms[0].x * width, lms[0].y * height);
    ctx.stroke();
  }

  for (const idx of EDITABLE_JOINTS) {
    const p = lms[idx];
    if (!p) continue;
    const active = isJointActive(p);
    const isSelected = idx === activeJointIdx;
    const jx = p.x * width;
    const jy = p.y * height;

    if (active && isSelected) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(jx, jy, 15 * inv, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
      ctx.fill();
    }

    ctx.setLineDash(active ? [] : [3 * inv, 3 * inv]);
    ctx.beginPath();
    ctx.arc(jx, jy, (isSelected ? 10 : 7.5) * inv, 0, Math.PI * 2);
    ctx.fillStyle = active
      ? isSelected
        ? ACTIVE_JOINT_COLOR
        : palette.c1
      : "rgba(18, 21, 28, 0.78)";
    ctx.fill();

    ctx.lineWidth = 2 * inv;
    ctx.strokeStyle = active
      ? isSelected
        ? palette.c2
        : "rgba(14, 16, 20, 0.88)"
      : "rgba(162, 171, 188, 0.65)";
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Основной рендер холста калибровки v1.2.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   img: HTMLImageElement | null,
 *   width: number,
 *   height: number,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   activeJointIdx: number,
 *   isMirrored: boolean,
 *   palette: CoatingPalette
 * }} params
 */
export function renderCalibrationStageCanvas(ctx, params) {
  const { img, width, height, landmarks, activeJointIdx, isMirrored, palette } = params;
  if (!width || !height) return;
  ctx.clearRect(0, 0, width, height);
  drawBackdrop(ctx, img, width, height, landmarks, isMirrored);
  drawSkeletonLayer(ctx, width, height, landmarks, activeJointIdx, palette, 1);
}

/**
 * Рендерит увеличенный фрагмент фото + скелета внутри круглой оптической лупы 112px.
 * @param {CanvasRenderingContext2D} loupeCtx
 * @param {{
 *   img: HTMLImageElement | null,
 *   stageWidth: number,
 *   stageHeight: number,
 *   loupeSize: number,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   activeJointIdx: number,
 *   isMirrored: boolean,
 *   palette: CoatingPalette
 * }} params
 */
function renderCalibrationLoupeCanvas(loupeCtx, params) {
  const {
    img,
    stageWidth,
    stageHeight,
    loupeSize,
    landmarks,
    activeJointIdx,
    isMirrored,
    palette
  } = params;
  if (activeJointIdx < 0 || !landmarks[activeJointIdx] || !stageWidth || !stageHeight) return;
  const pt = landmarks[activeJointIdx];
  loupeCtx.clearRect(0, 0, loupeSize, loupeSize);
  loupeCtx.save();
  loupeCtx.translate(loupeSize / 2, loupeSize / 2);
  loupeCtx.scale(LOUPE_ZOOM, LOUPE_ZOOM);
  loupeCtx.translate(-pt.x * stageWidth, -pt.y * stageHeight);
  drawBackdrop(loupeCtx, img, stageWidth, stageHeight, landmarks, isMirrored);
  drawSkeletonLayer(
    loupeCtx,
    stageWidth,
    stageHeight,
    landmarks,
    activeJointIdx,
    palette,
    LOUPE_ZOOM
  );
  loupeCtx.restore();
}

/**
 * Позиционирует и отрисовывает круглую оптическую лупу 112px поверх stage.
 * @param {{
 *   loupeEl: HTMLElement,
 *   stageEl: HTMLElement,
 *   canvas: HTMLCanvasElement,
 *   loupeCtx: CanvasRenderingContext2D | null,
 *   img: HTMLImageElement | null,
 *   landmarks: import("../../core/types.js").JointPoint[],
 *   activeJointIdx: number,
 *   isMirrored: boolean,
 *   palette: CoatingPalette
 * }} opts
 */
export function updateCalibrationLoupeOverlay(opts) {
  const {
    loupeEl,
    stageEl,
    canvas,
    loupeCtx,
    img,
    landmarks,
    activeJointIdx,
    isMirrored,
    palette
  } = opts;
  if (activeJointIdx < 0 || !landmarks[activeJointIdx]) {
    loupeEl.hidden = true;
    stageEl.classList.remove("is-dragging");
    return;
  }
  const pt = landmarks[activeJointIdx];
  const stageRect = stageEl.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const stageW = stageRect.width || canvas.width || 320;
  const stageH = stageRect.height || canvas.height || 420;
  const offsetLeft = canvasRect.width > 0 ? canvasRect.left - stageRect.left : 0;
  const offsetTop = canvasRect.height > 0 ? canvasRect.top - stageRect.top : 0;
  const drawW = canvasRect.width || canvas.width || stageW;
  const drawH = canvasRect.height || canvas.height || stageH;

  const pos = computeLoupePosition(
    offsetLeft + pt.x * drawW,
    offsetTop + pt.y * drawH,
    stageW,
    stageH
  );
  loupeEl.style.left = `${pos.x}px`;
  loupeEl.style.top = `${pos.y}px`;
  loupeEl.dataset.verticalSide = pos.verticalSide;
  loupeEl.dataset.horizontalSide = pos.horizontalSide;
  loupeEl.hidden = false;
  stageEl.classList.add("is-dragging");

  if (loupeCtx) {
    renderCalibrationLoupeCanvas(loupeCtx, {
      img,
      stageWidth: canvas.width,
      stageHeight: canvas.height,
      loupeSize: CALIBRATION_LOUPE_SIZE,
      landmarks,
      activeJointIdx,
      isMirrored,
      palette
    });
  }
}
