import { DEFAULT_SETTINGS } from "../core/constants.js";
import { buildGhostSilhouetteKey, buildSilhouetteDrawOps } from "../core/overlayGeometryLogic.js";
import { clamp } from "../core/poseMath.js";

export const GHOST_PEAK_ALPHA = 0.54;
const DEFAULT_FEATHER_PX = 1.25;
const DEFAULT_DIMMED_ALPHA = 0.28;
const DEFAULT_FILL_COLOR = "#E2E8F0";
const MAX_CACHE_ENTRIES = 8;

/** @typedef {OffscreenCanvas | HTMLCanvasElement} CachedSurface */
/** @typedef {OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D} SurfaceCtx */
/** @typedef {{ canvas: CachedSurface, ctx: SurfaceCtx }} SurfaceHolder */

/** @type {Map<string, SurfaceHolder>} */
const silhouetteCache = new Map();
/** @type {SurfaceHolder | null} */
let scratchSurface = null;
/** @type {SurfaceHolder | null} */
let dimmedSurface = null;

/**
 * Strictly linear alpha curve from 0% to 100%, capped at peakAlpha.
 * 0 -> 0 (no lower threshold / jump), 3 -> 0.03 * peakAlpha, 100 -> peakAlpha.
 * @param {number | null | undefined} opacityPct
 * @param {number} [peakAlpha]
 * @returns {number}
 */
export function computeGhostLayerAlpha(opacityPct, peakAlpha = GHOST_PEAK_ALPHA) {
  const safePeak =
    typeof peakAlpha === "number" && Number.isFinite(peakAlpha)
      ? clamp(peakAlpha, 0, 1)
      : GHOST_PEAK_ALPHA;
  const pct =
    typeof opacityPct === "number" && Number.isFinite(opacityPct)
      ? clamp(opacityPct, 0, 100)
      : DEFAULT_SETTINGS.overlayOpacity;
  return pct === 0 ? 0 : (pct / 100) * safePeak;
}

/** @param {CachedSurface | null | undefined} c */
function releaseCanvas(c) {
  if (!c) return;
  try {
    c.width = c.height = 0;
  } catch {
    /* ignore */
  }
}

/** Clears and releases cached offscreen canvases (zero memory leak). */
export function clearGhostSilhouetteCache() {
  for (const holder of silhouetteCache.values()) releaseCanvas(holder.canvas);
  silhouetteCache.clear();
  releaseCanvas(scratchSurface?.canvas);
  releaseCanvas(dimmedSurface?.canvas);
  scratchSurface = dimmedSurface = null;
}

/** @param {number} w @param {number} h @param {SurfaceHolder | null} [reuse] @returns {SurfaceHolder | null} */
function acquireSurface(w, h, reuse = null) {
  if (reuse) {
    if (reuse.canvas.width !== w) reuse.canvas.width = w;
    if (reuse.canvas.height !== h) reuse.canvas.height = h;
    if ("filter" in reuse.ctx) reuse.ctx.filter = "none";
    reuse.ctx.clearRect(0, 0, w, h);
    return reuse;
  }
  try {
    const c =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(w, h)
        : typeof document !== "undefined" && document.createElement
          ? Object.assign(document.createElement("canvas"), { width: w, height: h })
          : null;
    const ctx = c && /** @type {SurfaceCtx | null} */ (c.getContext("2d"));
    return c && ctx ? { canvas: c, ctx } : null;
  } catch {
    return null;
  }
}

/** @param {SurfaceCtx} ctx @param {import("../core/types.js").TargetPointPx[]} pts @param {number} unit @param {ReadonlySet<number> | undefined} excl @param {boolean} dimmedOnly */
function paintSilhouetteParts(ctx, pts, unit, excl, dimmedOnly) {
  const { torso, capsules, head } = buildSilhouetteDrawOps(pts, unit, excl, dimmedOnly);
  let drew = false;
  const emit = () => ((ctx.fill(), ctx.stroke()), (drew = true));
  if (torso) {
    ctx.beginPath();
    ctx.moveTo(...torso.move);
    for (const q of torso.quads) ctx.quadraticCurveTo(...q);
    ctx.closePath();
    emit();
  }
  for (const op of capsules) {
    ctx.beginPath();
    if ("circle" in op) ctx.arc(...op.circle, 0, Math.PI * 2);
    else {
      ctx.moveTo(...op.move);
      ctx.lineTo(...op.line1);
      ctx.quadraticCurveTo(...op.q1);
      ctx.quadraticCurveTo(...op.q2);
      ctx.lineTo(...op.line2);
      ctx.quadraticCurveTo(...op.q3);
      ctx.quadraticCurveTo(...op.q4);
      ctx.closePath();
    }
    emit();
  }
  if (head) {
    ctx.beginPath();
    if (typeof ctx.ellipse === "function") ctx.ellipse(...head, 0, 0, Math.PI * 2);
    else ctx.arc(head[0], head[1], head[2], 0, Math.PI * 2);
    emit();
  }
  const [shL, shR, hPt] = [pts[11], pts[12], pts[0]];
  if (
    hPt?.active &&
    shL?.active &&
    shR?.active &&
    Boolean(excl && (excl.has(0) || excl.has(11) || excl.has(12))) === dimmedOnly
  ) {
    const neckX = (shL.x + shR.x) * 0.5;
    const neckY = (shL.y + shR.y) * 0.5;
    ctx.beginPath();
    ctx.arc(neckX, (neckY + hPt.y) * 0.52, unit * 0.68, 0, Math.PI * 2);
    emit();
  }
  for (const [idx, rMul] of [
    [11, 0.84],
    [12, 0.84],
    [23, 1.02],
    [24, 1.02]
  ]) {
    const jp = pts[idx];
    if (!jp?.active || Boolean(excl?.has(idx)) !== dimmedOnly) continue;
    ctx.beginPath();
    ctx.arc(jp.x, jp.y, unit * rMul, 0, Math.PI * 2);
    emit();
  }
  return drew;
}

/** @param {SurfaceCtx} tCtx @param {SurfaceHolder} scratch @param {{ w: number, h: number, targetPts: import("../core/types.js").TargetPointPx[], unit: number, strokeW: number, paint: string | CanvasGradient, featherPx: number, excluded?: ReadonlySet<number> }} cfg @param {boolean} dimmedOnly */
function renderFeatheredLayer(tCtx, scratch, cfg, dimmedOnly) {
  const s = scratch.ctx;
  s.clearRect(0, 0, cfg.w, cfg.h);
  Object.assign(s, { lineCap: "round", lineJoin: "round", lineWidth: cfg.strokeW });
  s.fillStyle = s.strokeStyle = "#FFFFFF";
  if (!paintSilhouetteParts(s, cfg.targetPts, cfg.unit, cfg.excluded, dimmedOnly)) return false;
  tCtx.save();
  tCtx.clearRect(0, 0, cfg.w, cfg.h);
  if (cfg.featherPx > 0 && "filter" in tCtx) tCtx.filter = `blur(${cfg.featherPx}px)`;
  tCtx.drawImage(/** @type {CanvasImageSource} */ (scratch.canvas), 0, 0);
  if ("filter" in tCtx) tCtx.filter = "none";
  tCtx.globalCompositeOperation = "source-in";
  tCtx.fillStyle = cfg.paint;
  tCtx.fillRect(0, 0, cfg.w, cfg.h);
  tCtx.restore();
  return true;
}

/** @param {{ w: number, h: number, targetPts: import("../core/types.js").TargetPointPx[], unit: number, strokeW: number, paint: string | CanvasGradient, featherPx: number, excluded?: ReadonlySet<number>, dimmedAlpha: number, cacheKey?: string }} cfg */
function getOrBuildCachedSurface(cfg) {
  const key = buildGhostSilhouetteKey({
    ...cfg,
    paintKey: typeof cfg.paint === "string" ? cfg.paint : "grad"
  });
  const hit = silhouetteCache.get(key);
  if (hit) {
    silhouetteCache.delete(key);
    silhouetteCache.set(key, hit);
    return hit.canvas;
  }
  /** @type {SurfaceHolder | null} */
  let evicted = null;
  if (silhouetteCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = silhouetteCache.entries().next().value;
    if (oldest) {
      silhouetteCache.delete(oldest[0]);
      evicted = oldest[1];
    }
  }
  const entry = acquireSurface(cfg.w, cfg.h, evicted);
  scratchSurface = acquireSurface(cfg.w, cfg.h, scratchSurface);
  if (!entry || !scratchSurface) {
    releaseCanvas(evicted?.canvas);
    return null;
  }
  const hasAct = renderFeatheredLayer(entry.ctx, scratchSurface, cfg, false);
  if (cfg.excluded?.size && cfg.dimmedAlpha > 0) {
    dimmedSurface = acquireSurface(cfg.w, cfg.h, dimmedSurface);
    if (dimmedSurface && renderFeatheredLayer(dimmedSurface.ctx, scratchSurface, cfg, true)) {
      entry.ctx.save();
      entry.ctx.globalCompositeOperation = hasAct ? "destination-over" : "source-over";
      entry.ctx.globalAlpha = cfg.dimmedAlpha;
      entry.ctx.drawImage(/** @type {CanvasImageSource} */ (dimmedSurface.canvas), 0, 0);
      entry.ctx.restore();
    }
  }
  silhouetteCache.set(key, entry);
  return entry.canvas;
}

/**
 * Renders unified soft-edged translucent Ghost silhouette onto ctx using a bounded
 * LRU offscreen canvas cache (max 6-8 entries) with 1–1.5px edge feathering.
 * Safe fallback when OffscreenCanvas / ctx.filter is unavailable (jsdom / WebView).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   width: number, height: number, targetPts: import("../core/types.js").TargetPointPx[],
 *   overlayOpacity: number, fillColor?: string, strokeColor?: string | CanvasGradient,
 *   edgeFeatherPx?: number, excludedJoints?: ReadonlySet<number>, dimmedAlpha?: number, cacheKey?: string
 * }} options
 * @returns {void}
 */
export function drawGhostSilhouette(ctx, options) {
  const [w, h] = [
    Math.max(0, Math.round(options.width || 0)),
    Math.max(0, Math.round(options.height || 0))
  ];
  const targetPts = options.targetPts;
  if (w <= 0 || h <= 0 || !Array.isArray(targetPts) || !targetPts.length) return;
  const layerAlpha = computeGhostLayerAlpha(options.overlayOpacity);
  if (layerAlpha <= 0) return;

  const [shL, shR] = [targetPts[11], targetPts[12]];
  const shSpan = shL?.active && shR?.active ? Math.hypot(shR.x - shL.x, shR.y - shL.y) : w * 0.22;
  const unit = clamp(shSpan * 0.14, 6, Math.min(w, h) * 0.06);
  const strokeW = Math.max(1.5, Math.round(w * 0.003));
  const paint = options.fillColor ?? options.strokeColor ?? DEFAULT_FILL_COLOR;
  const featherPx = clamp(options.edgeFeatherPx ?? DEFAULT_FEATHER_PX, 0, 4);
  const excluded = options.excludedJoints;
  const dimmedAlpha = clamp(options.dimmedAlpha ?? DEFAULT_DIMMED_ALPHA, 0, 1);

  if (typeof ctx.drawImage === "function") {
    const cached = getOrBuildCachedSurface({
      w,
      h,
      targetPts,
      unit,
      strokeW,
      paint,
      featherPx,
      excluded,
      dimmedAlpha,
      cacheKey: options.cacheKey
    });
    if (cached) {
      ctx.save();
      ctx.globalAlpha = layerAlpha;
      ctx.drawImage(/** @type {CanvasImageSource} */ (cached), 0, 0);
      ctx.restore();
      return;
    }
  }

  ctx.save();
  Object.assign(ctx, { lineCap: "round", lineJoin: "round", lineWidth: strokeW });
  ctx.fillStyle = paint;
  ctx.strokeStyle = paint;
  ctx.globalAlpha = layerAlpha;
  paintSilhouetteParts(ctx, targetPts, unit, excluded, false);
  if (excluded?.size && dimmedAlpha > 0) {
    ctx.globalAlpha = layerAlpha * dimmedAlpha;
    paintSilhouetteParts(ctx, targetPts, unit, excluded, true);
  }
  ctx.restore();
}
