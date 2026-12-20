/**
 * Рендерер портретной направляющей (`[AI-40]`, стили `"oval"` и `"axes"`).
 * Рисует напрямую в 2D-контекст с нулём аллокаций временных буферов.
 * Цвета читаются из палитры покрытия `--coat-c1`/`--coat-c2`; цвет фиксации передаётся параметром `lockColor`.
 */

import { mirrorFaceReferencePose, sanitizeFaceGuideStyle } from "../core/facePoseLogic.js";
import { clamp } from "../core/poseMath.js";

const DEFAULT_COAT_C1 = "#c7d2fe";
const DEFAULT_COAT_C2 = "#f9a8d4";
const DARK_HALO_STROKE = "rgba(10, 13, 20, 0.78)";

/**
 * Считывает текущую палитру покрытия (`--coat-c1`, `--coat-c2`) для Canvas-направляющей.
 * @param {HTMLElement | null} [el]
 * @returns {{ c1: string, c2: string }}
 */
export function readPortraitCoatingPalette(el = null) {
  const target =
    el?.closest?.(".app-shell") ||
    el ||
    (typeof document !== "undefined" ? document.querySelector(".app-shell") : null) ||
    (typeof document !== "undefined" ? document.documentElement : null);

  if (!target || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { c1: DEFAULT_COAT_C1, c2: DEFAULT_COAT_C2 };
  }
  const cs = window.getComputedStyle(target);
  return {
    c1: cs.getPropertyValue("--coat-c1").trim() || DEFAULT_COAT_C1,
    c2: cs.getPropertyValue("--coat-c2").trim() || DEFAULT_COAT_C2
  };
}

/**
 * Рисует эллипс с безопасным fallback на `arc` для минимальных 2D-контекстов.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} rx
 * @param {number} ry
 */
function traceOvalPath(ctx, rx, ry) {
  ctx.beginPath();
  if (typeof ctx.ellipse === "function") {
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(0, 0, (rx + ry) * 0.5, 0, Math.PI * 2);
  }
}

/**
 * Рисует дугу направления поворота головы (`turnDirection: "left" | "right"`) с аккуратной стрелкой.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} rx
 * @param {number} ry
 * @param {"left" | "right"} direction
 * @param {string} strokeColor
 * @param {number} alpha
 */
function drawTurnDirectionArc(ctx, rx, ry, direction, strokeColor, alpha) {
  const sign = direction === "left" ? -1 : 1;
  const arcRx = rx * 1.14;
  const arcRy = ry * 1.06;
  const startAngle = sign < 0 ? Math.PI * 0.92 : Math.PI * 0.08;
  const endAngle = sign < 0 ? Math.PI * 1.24 : -Math.PI * 0.24;
  const endX = Math.cos(endAngle) * arcRx;
  const endY = Math.sin(endAngle) * arcRy;
  const headLen = clamp(Math.min(rx, ry) * 0.13, 7, 13);

  ctx.save();
  ctx.globalAlpha = alpha * 0.94;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash?.([]);

  ctx.beginPath();
  if (typeof ctx.ellipse === "function") {
    ctx.ellipse(0, 0, arcRx, arcRy, 0, startAngle, endAngle, sign > 0);
  } else {
    ctx.arc(0, 0, (arcRx + arcRy) * 0.5, startAngle, endAngle, sign > 0);
  }
  ctx.stroke();

  // Касательный вектор на конце дуги для наконечника стрелки
  const tangSign = sign < 0 ? 1 : -1;
  const tx = -Math.sin(endAngle) * arcRx * tangSign;
  const ty = Math.cos(endAngle) * arcRy * tangSign;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;
  const px = -uy;
  const py = ux;

  ctx.beginPath();
  ctx.moveTo(endX - ux * headLen + px * headLen * 0.55, endY - uy * headLen + py * headLen * 0.55);
  ctx.lineTo(endX, endY);
  ctx.lineTo(endX - ux * headLen - px * headLen * 0.55, endY - uy * headLen - py * headLen * 0.55);
  ctx.stroke();
  ctx.restore();
}

/**
 * Отрисовывает деликатную портретную направляющую (`"oval"` или `"axes"`).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number,
 *   height: number,
 *   faceData: import("../core/faceTypes.js").FaceReferencePose | null,
 *   guideStyle?: import("../core/faceTypes.js").FaceGuideStyle,
 *   palette?: { c1: string, c2: string },
 *   isLocked?: boolean,
 *   lockColor?: string | null,
 *   isEmpty?: boolean,
 *   turnDirection?: "left" | "right" | "none",
 *   opacity?: number,
 *   showEyeDots?: boolean,
 *   mirrorCanvas?: boolean,
 *   rect?: { x: number, y: number, width: number, height: number } | null
 * }} options
 * @returns {void}
 */
export function drawPortraitGuide(ctx, options) {
  const { width, height, faceData } = options;
  if (!ctx || !width || !height || !faceData) return;

  const baseAlpha = clamp((options.opacity ?? 100) / 100, 0, 1);
  if (baseAlpha <= 0) return;

  const face = options.mirrorCanvas ? mirrorFaceReferencePose(faceData) : faceData;
  if (!face) return;

  const box = options.rect || { x: 0, y: 0, width, height };
  const cx = box.x + face.centerX * box.width;
  const cy = box.y + face.centerY * box.height;
  const rx = Math.max(14, face.radiusX * box.width);
  const ry = Math.max(16, face.radiusY * box.height);
  const rollRad = (face.rollDeg * Math.PI) / 180;
  const eyeY = clamp(face.eyeLineY, -0.5, 0.5) * ry;
  const noseShift = clamp(face.noseOffsetX, -1, 1) * rx * 0.42;

  const style = sanitizeFaceGuideStyle(options.guideStyle);
  const isLocked = Boolean(options.isLocked && options.lockColor);
  const isEmpty = Boolean(options.isEmpty);
  const effectiveAlpha = isEmpty ? baseAlpha * 0.45 : baseAlpha;

  const palette = options.palette || { c1: DEFAULT_COAT_C1, c2: DEFAULT_COAT_C2 };
  const c1 = isLocked && options.lockColor ? options.lockColor : palette.c1 || DEFAULT_COAT_C1;
  const c2 = isLocked && options.lockColor ? options.lockColor : palette.c2 || DEFAULT_COAT_C2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rollRad);

  /** @type {string | CanvasGradient} */
  let strokeBrush = c1;
  if (typeof ctx.createLinearGradient === "function") {
    const grad = ctx.createLinearGradient(-rx, -ry, rx, ry);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    strokeBrush = grad;
  }

  ctx.strokeStyle = strokeBrush;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (style === "oval") {
    // Мягкий внешний ореол
    ctx.globalAlpha = effectiveAlpha * 0.2;
    ctx.lineWidth = 5;
    ctx.setLineDash?.([]);
    traceOvalPath(ctx, rx, ry);
    ctx.stroke();

    // Контрастный тёмный подслой для читаемости на светлых фото
    ctx.globalAlpha = effectiveAlpha * 0.6;
    ctx.strokeStyle = DARK_HALO_STROKE;
    ctx.lineWidth = 4.6;
    ctx.setLineDash?.(isLocked ? [] : [7, 5]);
    traceOvalPath(ctx, rx, ry);
    ctx.stroke();

    // Основной пунктирный овал (сплошной при фиксации ракурса)
    ctx.strokeStyle = strokeBrush;
    ctx.globalAlpha = effectiveAlpha * 0.96;
    ctx.lineWidth = 2.2;
    ctx.setLineDash?.(isLocked ? [] : [7, 5]);
    traceOvalPath(ctx, rx, ry);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }

  /** @param {() => void} tracePath @param {number} mainWidth @param {number} mainAlpha */
  const strokeGuideLine = (tracePath, mainWidth, mainAlpha) => {
    ctx.strokeStyle = DARK_HALO_STROKE;
    ctx.globalAlpha = effectiveAlpha * 0.6;
    ctx.lineWidth = mainWidth + 2.2;
    tracePath();
    ctx.stroke();
    ctx.strokeStyle = strokeBrush;
    ctx.globalAlpha = mainAlpha;
    ctx.lineWidth = mainWidth;
    tracePath();
    ctx.stroke();
  };

  // Линия уровня глаз и вертикальная ось поворота носа/подбородка
  const axisWidth = style === "axes" ? 2.4 : 1.7;
  const axisAlpha = effectiveAlpha * (style === "axes" ? 0.96 : 0.74);
  strokeGuideLine(
    () => {
      ctx.beginPath();
      ctx.moveTo(-rx * 0.86, eyeY);
      if (typeof ctx.quadraticCurveTo === "function") {
        ctx.quadraticCurveTo(noseShift * 0.25, eyeY + ry * 0.06, rx * 0.86, eyeY);
      } else {
        ctx.lineTo(rx * 0.86, eyeY);
      }
    },
    axisWidth,
    axisAlpha
  );

  strokeGuideLine(
    () => {
      ctx.beginPath();
      ctx.moveTo(0, -ry * 0.84);
      if (typeof ctx.quadraticCurveTo === "function") {
        ctx.quadraticCurveTo(noseShift, 0, 0, ry * 0.86);
      } else {
        ctx.lineTo(0, ry * 0.86);
      }
    },
    axisWidth,
    axisAlpha
  );

  // Короткая метка носа/подбородка для индикации поворота головы
  const tickHalf = clamp(rx * 0.09, 4, 8);
  strokeGuideLine(
    () => {
      ctx.beginPath();
      ctx.moveTo(noseShift * 0.5 - tickHalf, ry * 0.14);
      ctx.lineTo(noseShift * 0.5 + tickHalf, ry * 0.14);
    },
    style === "axes" ? 2.0 : 1.6,
    effectiveAlpha * 0.84
  );

  if (options.showEyeDots) {
    ctx.globalAlpha = effectiveAlpha;
    for (const ex of [-rx * 0.34, rx * 0.34]) {
      ctx.beginPath();
      ctx.arc(ex, eyeY, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = c1;
      ctx.stroke();
    }
  }

  if (
    !isLocked &&
    !isEmpty &&
    (options.turnDirection === "left" || options.turnDirection === "right")
  ) {
    drawTurnDirectionArc(ctx, rx, ry, options.turnDirection, c2, effectiveAlpha);
  }

  ctx.restore();
}
