/** Stock preset QA gate (`npm run qa:presets`): Contact Sheet PNG + live Heavy+FlipTTA drift check. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BONE_CONNECTIONS, EDITABLE_JOINTS } from "../src/core/constants.js";
import { DEMO_REFERENCE_POSES, IDEA_PACKS } from "../src/core/ideaPacksData.js";
import {
  PRESET_LIVE_DRIFT_THRESHOLD,
  auditStockPoseCatalog,
  compareLivePoseToCatalog
} from "../src/core/presetAuditLogic.js";
import { PRESET_DEFINITIONS } from "../src/core/presetData.js";
import {
  STOCK_PHOTO_CALIBRATIONS,
  decodeStockPhotoLandmarks
} from "../src/core/stockPhotoCatalog.js";
import { listStockWebpFiles } from "./calibrate-presets.mjs";
import { withPresetsMpBrowser } from "./qa-presets-mp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUT_PNG_PATH = path.join(
  ROOT_DIR,
  ".agents",
  "handoff",
  "qa-media",
  "presets",
  "presets-contact-sheet.png"
);

/**
 * Renders a 4x6 Contact Sheet PNG of all 24 stock photos with exact contain-rect overlay
 * (soft outline + side-colored skeleton + Л/П shoulder badges) and 0x0 canvas cleanup in finally.
 * @param {import("@playwright/test").Page} page
 * @param {ReadonlyArray<{ file: string, photoUrl: string, w: number, h: number, ok: boolean, maxDrift: number, landmarks: Array<{ x: number, y: number, visibility: number }> }>} tiles
 * @returns {Promise<Buffer>}
 */
async function renderContactSheetPng(page, tiles) {
  const bones = BONE_CONNECTIONS.map((b) => [b.a, b.b]);
  const joints = [...EDITABLE_JOINTS];
  const dataUrl = await page.evaluate(
    async ({ items, bonePairs, jointIds }) => {
      const [cols, tileW, tileH, pad, headerH, topBarH] = [4, 360, 396, 12, 38, 54];
      const rows = Math.ceil(items.length / cols);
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
        ctx.font = "700 20px system-ui, -apple-system, sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `Pozy Stock Presets QA Contact Sheet (${items.length} photos · Heavy+FlipTTA · Л=cyan / П=pink)`,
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
          ctx.font = "600 12px system-ui, -apple-system, sans-serif";
          ctx.textBaseline = "middle";
          ctx.fillText(item.file.replace(/^pose-/, "").replace(/\.webp$/, ""), tx + 10, ty + 13);
          ctx.fillStyle = item.ok ? "#94a3b8" : "#fca5a5";
          ctx.font = "500 11px system-ui, -apple-system, sans-serif";
          ctx.fillText(
            `${item.w}x${item.h} · Δ=${item.maxDrift.toFixed(4)} · ${item.ok ? "OK" : "FAIL"}`,
            tx + 10,
            ty + 28
          );

          const [stageX, stageY, stageW, stageH] = [
            tx + 8,
            ty + headerH + 6,
            tileW - 16,
            tileH - headerH - 14
          ];
          const [imgAr, stageAr] = [item.w / item.h, stageW / stageH];
          const [drawW, drawH] =
            imgAr > stageAr ? [stageW, stageW / imgAr] : [stageH * imgAr, stageH];
          const [drawX, drawY] = [stageX + (stageW - drawW) * 0.5, stageY + (stageH - drawH) * 0.5];

          ctx.fillStyle = "#080a0f";
          ctx.fillRect(stageX, stageY, stageW, stageH);
          ctx.drawImage(imgs[i], drawX, drawY, drawW, drawH);

          const pts = item.landmarks.map((p) => ({
            x: drawX + p.x * drawW,
            y: drawY + p.y * drawH,
            active: (p.visibility ?? 0) >= 0.5
          }));

          ctx.save();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.strokeStyle = "rgba(248, 250, 252, 0.34)";
          ctx.lineWidth = 10;
          for (const [a, b] of bonePairs) {
            if (!pts[a]?.active || !pts[b]?.active) continue;
            ctx.beginPath();
            ctx.moveTo(pts[a].x, pts[a].y);
            ctx.lineTo(pts[b].x, pts[b].y);
            ctx.stroke();
          }
          if (pts[0]?.active) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, 14, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.lineWidth = 3;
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
            ctx.strokeStyle = leftSet.has(j) ? "#7dd3fc" : rightSet.has(j) ? "#f9a8d4" : "#ffffff";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, j === 0 ? 6 : 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          for (const [idx, label, bg] of [
            [11, "Л", "#7dd3fc"],
            [12, "П", "#f9a8d4"]
          ]) {
            const p = pts[/** @type {number} */ (idx)];
            if (!p?.active) continue;
            const bx = Math.max(drawX + 12, Math.min(drawX + drawW - 12, p.x));
            const by = Math.max(drawY + 12, Math.min(drawY + drawH - 12, p.y - 16));
            ctx.fillStyle = /** @type {string} */ (bg);
            ctx.beginPath();
            ctx.arc(bx, by, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#0b0d12";
            ctx.font = "800 12px system-ui, -apple-system, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(/** @type {string} */ (label), bx, by + 0.5);
            ctx.textAlign = "start";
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
    { items: tiles, bonePairs: bones, jointIds: joints }
  );
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
}

async function main() {
  const files = listStockWebpFiles(path.join(ROOT_DIR, "assets", "images"));
  const allPoses = [
    ...PRESET_DEFINITIONS,
    ...IDEA_PACKS.flatMap((pack) => pack.poses),
    ...DEMO_REFERENCE_POSES
  ];
  const catalogAudit = auditStockPoseCatalog(allPoses, STOCK_PHOTO_CALIBRATIONS);
  console.log(
    `[qa:presets] Статический аудит ${catalogAudit.checkedCount} поз: ${catalogAudit.ok ? "PASS" : `FAIL (${catalogAudit.violations.length})`}`
  );
  for (const v of catalogAudit.violations) console.error(`  - [audit] ${v}`);

  /** @type {Array<{ file: string, photoUrl: string, w: number, h: number, ok: boolean, maxDrift: number, landmarks: Array<{ x: number, y: number, visibility: number }> }>} */
  const tiles = [];
  /** @type {string[]} */
  const liveFailures = [];
  let maxOverallDrift = 0;

  await withPresetsMpBrowser(ROOT_DIR, async (session) => {
    for (const file of files) {
      const photoUrl = `./assets/images/${file}`;
      const entry = STOCK_PHOTO_CALIBRATIONS[photoUrl];
      const live = await session.detectStockPhoto(photoUrl, {
        forceHeavy: true,
        enableFlipTta: true
      });
      const cmp = compareLivePoseToCatalog(photoUrl, live.landmarks, entry, {
        maxDriftThreshold: PRESET_LIVE_DRIFT_THRESHOLD,
        liveW: live.w,
        liveH: live.h
      });
      if (cmp.maxDrift > maxOverallDrift) maxOverallDrift = cmp.maxDrift;
      if (!cmp.ok) liveFailures.push(`${file}: ${cmp.reasons.join("; ")}`);
      const decoded = entry ? decodeStockPhotoLandmarks(photoUrl, "full") : [];
      tiles.push({
        file,
        photoUrl,
        w: entry?.w || live.w,
        h: entry?.h || live.h,
        ok: cmp.ok,
        maxDrift: cmp.maxDrift,
        landmarks: decoded.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 0 }))
      });
      console.log(
        `  ${cmp.ok ? "OK  " : "FAIL"} ${file.padEnd(35)} ${live.w}x${live.h}  maxΔ=${cmp.maxDrift.toFixed(4)}  meanΔ=${cmp.meanDrift.toFixed(4)}${cmp.lrInverted ? "  [LR-INV]" : ""}`
      );
    }
    if (session.blockedExternalUrls.length > 0) {
      liveFailures.push(`external network requested: ${session.blockedExternalUrls.join(", ")}`);
    }
    const pngBuf = await renderContactSheetPng(session.page, tiles);
    fs.mkdirSync(path.dirname(OUT_PNG_PATH), { recursive: true });
    fs.writeFileSync(OUT_PNG_PATH, pngBuf);
    console.log(`[qa:presets] Contact Sheet сохранён: ${path.relative(ROOT_DIR, OUT_PNG_PATH)}`);
  });

  if (liveFailures.length > 0) {
    console.error(`[qa:presets] Ошибки живой сверки MediaPipe (${liveFailures.length}):`);
    for (const f of liveFailures) console.error(`  - [live] ${f}`);
  }
  const ok = catalogAudit.ok && liveFailures.length === 0;
  console.log(
    `[qa:presets] ИТОГ: ${ok ? "PASS" : "FAIL"} (${files.length} фото, ${allPoses.length} поз, maxDrift=${maxOverallDrift.toFixed(4)} <= ${PRESET_LIVE_DRIFT_THRESHOLD})`
  );
  if (!ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
