/** Paginated Contact Sheet PNG renderer for `scripts/qa-presets.mjs` (<= 25 tiles/page, 0x0 cleanup). */
import fs from "node:fs";
import path from "node:path";
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../src/core/constants.js";

export const TILES_PER_SHEET = 25;

/**
 * @typedef {{
 *   label: string,
 *   photoUrl: string,
 *   w: number,
 *   h: number,
 *   resolvedMode: "skeleton" | "silhouette" | "face",
 *   detected: boolean,
 *   ok: boolean,
 *   maxDrift: number,
 *   driftStatus?: "compared" | "curated" | "undetected",
 *   faceDriftDeg: number | null,
 *   landmarks: Array<{ x: number, y: number, visibility: number }>,
 *   faceData: import("../src/core/faceTypes.js").FaceReferencePose | null
 * }} PresetContactTile
 */

/**
 * Renders one Contact Sheet PNG page (up to 25 tiles in a 5-column grid) with exact contain-rect
 * skeleton & face-oval overlays and guaranteed 0x0 canvas cleanup in `finally`.
 * @param {import("@playwright/test").Page} page
 * @param {readonly PresetContactTile[]} tiles
 * @param {{ pageNum: number, totalPages: number, totalPhotos: number }} meta
 * @returns {Promise<Buffer>}
 */
export async function renderContactSheetPage(page, tiles, meta) {
  const bones = BONE_CONNECTIONS.map((b) => [b.a, b.b]);
  const joints = [...EDITABLE_JOINTS];
  const dataUrl = await page.evaluate(
    async ({ items, bonePairs, jointIds, pageNum, totalPages, totalPhotos }) => {
      const [cols, tileW, tileH, pad, headerH, topBarH] = [5, 320, 368, 12, 40, 54];
      const rows = Math.max(1, Math.ceil(items.length / cols));
      const leftSet = new Set([11, 13, 15, 23, 25, 27]);
      const rightSet = new Set([12, 14, 16, 24, 26, 28]);
      /** @param {string} src */
      const loadImg = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          const t = setTimeout(() => reject(new Error(`Timeout loading ${src}`)), 10_000);
          img.onload = () => (clearTimeout(t), resolve(img));
          img.onerror = () => (clearTimeout(t), reject(new Error(`Failed loading ${src}`)));
          img.src = src;
        });

      const canvas = document.createElement("canvas");
      try {
        canvas.width = cols * tileW + (cols + 1) * pad;
        canvas.height = topBarH + rows * tileH + (rows + 1) * pad;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("2D context unavailable");

        ctx.fillStyle = "#0b0d12";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#141926";
        ctx.fillRect(0, 0, canvas.width, topBarH);
        ctx.fillStyle = "#f1f5f9";
        ctx.font = "700 18px system-ui, -apple-system, sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `Pozy Presets QA Sheet ${pageNum}/${totalPages} (${items.length}/${totalPhotos} photos | Heavy+FlipTTA + Face | Л=cyan / П=pink / Face=amber)`,
          pad + 4,
          topBarH / 2
        );

        const imgs = await Promise.all(
          items.map((it) => loadImg(`/${it.photoUrl.replace(/^\.\//, "")}`))
        );
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          const [col, row] = [i % cols, Math.floor(i / cols)];
          const [tx, ty] = [pad + col * (tileW + pad), topBarH + pad + row * (tileH + pad)];

          ctx.fillStyle = "#121722";
          ctx.fillRect(tx, ty, tileW, tileH);
          ctx.strokeStyle = item.ok ? "rgba(148,163,184,0.28)" : "#f87171";
          ctx.lineWidth = item.ok ? 1 : 2.5;
          ctx.strokeRect(tx, ty, tileW, tileH);

          ctx.fillStyle = "#182030";
          ctx.fillRect(tx, ty, tileW, headerH);
          ctx.fillStyle = "#e2e8f0";
          ctx.font = "600 11px system-ui, -apple-system, sans-serif";
          ctx.textBaseline = "middle";
          ctx.fillText(item.label, tx + 8, ty + 13, tileW - 16);
          ctx.fillStyle = item.ok ? "#94a3b8" : "#fca5a5";
          ctx.font = "500 10.5px system-ui, -apple-system, sans-serif";
          const faceTag = item.faceDriftDeg !== null ? ` F=${item.faceDriftDeg.toFixed(1)}°` : "";
          const driftTag =
            item.driftStatus === "curated"
              ? "CURATED"
              : item.driftStatus === "undetected" || !item.detected
                ? "NO-SKEL"
                : `Δ=${item.maxDrift.toFixed(3)}`;
          ctx.fillText(
            `${item.w}x${item.h} ${item.resolvedMode} ${driftTag}${faceTag} ${item.ok ? "OK" : "FAIL"}`,
            tx + 8,
            ty + 29,
            tileW - 16
          );

          const [stageX, stageY, stageW, stageH] = [
            tx + 8,
            ty + headerH + 6,
            tileW - 16,
            tileH - headerH - 14
          ];
          const [imgAr, stageAr] = [item.w / Math.max(1, item.h), stageW / stageH];
          const [drawW, drawH] =
            imgAr > stageAr ? [stageW, stageW / imgAr] : [stageH * imgAr, stageH];
          const [drawX, drawY] = [stageX + (stageW - drawW) * 0.5, stageY + (stageH - drawH) * 0.5];

          ctx.fillStyle = "#080a0f";
          ctx.fillRect(stageX, stageY, stageW, stageH);
          ctx.drawImage(imgs[i], drawX, drawY, drawW, drawH);

          ctx.save();
          if (item.detected && item.landmarks.length >= 33) {
            const pts = item.landmarks.map((p) => ({
              x: drawX + p.x * drawW,
              y: drawY + p.y * drawH,
              active: (p.visibility ?? 0) >= 0.5
            }));
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = "rgba(248, 250, 252, 0.34)";
            ctx.lineWidth = 9;
            for (const [a, b] of bonePairs) {
              if (!pts[a]?.active || !pts[b]?.active) continue;
              ctx.beginPath();
              ctx.moveTo(pts[a].x, pts[a].y);
              ctx.lineTo(pts[b].x, pts[b].y);
              ctx.stroke();
            }
            if (pts[0]?.active) {
              ctx.beginPath();
              ctx.arc(pts[0].x, pts[0].y, 12, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.lineWidth = 2.6;
            for (const [a, b] of bonePairs) {
              if (!pts[a]?.active || !pts[b]?.active) continue;
              ctx.strokeStyle =
                leftSet.has(a) && leftSet.has(b)
                  ? "#38bdf8"
                  : rightSet.has(a) && rightSet.has(b)
                    ? "#f472b6"
                    : "#f8fafc";
              ctx.beginPath();
              ctx.moveTo(pts[a].x, pts[a].y);
              ctx.lineTo(pts[b].x, pts[b].y);
              ctx.stroke();
            }
            if (pts[0]?.active && pts[11]?.active && pts[12]?.active) {
              ctx.strokeStyle = "#f8fafc";
              ctx.beginPath();
              ctx.moveTo((pts[11].x + pts[12].x) * 0.5, (pts[11].y + pts[12].y) * 0.5);
              ctx.lineTo(pts[0].x, pts[0].y);
              ctx.stroke();
            }
            for (const j of jointIds) {
              const p = pts[j];
              if (!p?.active) continue;
              ctx.fillStyle = "#0b0d12";
              ctx.strokeStyle = leftSet.has(j)
                ? "#7dd3fc"
                : rightSet.has(j)
                  ? "#f9a8d4"
                  : "#ffffff";
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.arc(p.x, p.y, j === 0 ? 5.5 : 3.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            for (const [idx, badge, bg] of [
              [11, "Л", "#7dd3fc"],
              [12, "П", "#f9a8d4"]
            ]) {
              const p = pts[/** @type {number} */ (idx)];
              if (!p?.active) continue;
              const bx = Math.max(drawX + 11, Math.min(drawX + drawW - 11, p.x));
              const by = Math.max(drawY + 11, Math.min(drawY + drawH - 11, p.y - 14));
              ctx.fillStyle = /** @type {string} */ (bg);
              ctx.beginPath();
              ctx.arc(bx, by, 9, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = "#0b0d12";
              ctx.font = "800 11px system-ui, -apple-system, sans-serif";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(/** @type {string} */ (badge), bx, by + 0.5);
              ctx.textAlign = "start";
            }
          } else {
            ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
            ctx.fillRect(stageX + 6, stageY + 6, 94, 20);
            ctx.fillStyle = "#cbd5e1";
            ctx.font = "700 10px system-ui, -apple-system, sans-serif";
            ctx.fillText("SILHOUETTE", stageX + 12, stageY + 16);
          }

          if (item.faceData) {
            const f = item.faceData;
            const [cx, cy] = [drawX + f.centerX * drawW, drawY + f.centerY * drawH];
            const [rx, ry] = [Math.max(4, f.radiusX * drawW), Math.max(4, f.radiusY * drawH)];
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(((f.rollDeg || 0) * Math.PI) / 180);
            ctx.strokeStyle = "#fbbf24";
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
            const eyeY = (f.eyeLineY || 0) * ry;
            ctx.beginPath();
            ctx.moveTo(-rx * 0.72, eyeY);
            ctx.lineTo(rx * 0.72, eyeY);
            ctx.stroke();
            ctx.fillStyle = "#fde68a";
            ctx.beginPath();
            ctx.arc((f.noseOffsetX || 0) * rx * 0.6, 0, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        }
        return canvas.toDataURL("image/png");
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
      }
    },
    {
      items: tiles,
      bonePairs: bones,
      jointIds: joints,
      pageNum: meta.pageNum,
      totalPages: meta.totalPages,
      totalPhotos: meta.totalPhotos
    }
  );
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
}

/**
 * Writes paginated Contact Sheet PNGs (`presets-sheet-01.png`..`presets-sheet-NN.png`,
 * <= 25 tiles each) and `presets-contact-sheet.png` summary sheet in `outDir`.
 * @param {import("@playwright/test").Page} page
 * @param {readonly PresetContactTile[]} tiles
 * @param {string} outDir
 * @returns {Promise<{ sheetPaths: string[], summaryPath: string }>}
 */
export async function writePaginatedContactSheets(page, tiles, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const totalPages = Math.max(1, Math.ceil(tiles.length / TILES_PER_SHEET));
  /** @type {string[]} */
  const sheetPaths = [];
  /** @type {Buffer | null} */
  let firstBuf = null;

  for (let p = 0; p < totalPages; p += 1) {
    const slice = tiles.slice(p * TILES_PER_SHEET, (p + 1) * TILES_PER_SHEET);
    const buf = await renderContactSheetPage(page, slice, {
      pageNum: p + 1,
      totalPages,
      totalPhotos: tiles.length
    });
    if (p === 0) firstBuf = buf;
    const sheetPath = path.join(outDir, `presets-sheet-${String(p + 1).padStart(2, "0")}.png`);
    fs.writeFileSync(sheetPath, buf);
    sheetPaths.push(sheetPath);
  }

  const keepNames = new Set(sheetPaths.map((p) => path.basename(p)));
  for (const name of fs.readdirSync(outDir)) {
    if (/^presets-sheet-\d+\.png$/i.test(name) && !keepNames.has(name)) {
      fs.unlinkSync(path.join(outDir, name));
    }
  }

  const summaryPath = path.join(outDir, "presets-contact-sheet.png");
  if (firstBuf) fs.writeFileSync(summaryPath, firstBuf);
  return { sheetPaths, summaryPath };
}
