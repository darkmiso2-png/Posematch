/** Reference baseline capture, REF | ACTUAL collage stitching on Chromium <canvas>, and dynamics diffing. */
import fs from "node:fs";
import path from "node:path";
import { installDynamicsMonitor } from "./visual-qa-dynamics-probe.mjs";
import {
  DEFAULT_BASELINE_DIR,
  parseRefCliArgs,
  resolveStepRefLookup
} from "./visual-qa-preview-ref.mjs";
import { buildRefStorageSeed, runRefScreenScenario } from "./visual-qa-ref-scenarios.mjs";
import { startPozyMocRefServer } from "./visual-qa-ref-server.mjs";

export { DEFAULT_BASELINE_DIR, parseRefCliArgs };
export const DEFAULT_REF_SRC_DIR = "C:\\Antigravity-ref\\pozy-moc\\src";
/** Steps exclusive to Pozy PWA v1.3+ that have no direct 1:1 counterpart in pozy-moc. */
export const V13_ONLY_STEPS = new Set([
  "settings:v13-engine-profile",
  "poses:v13-upload-sheet-import",
  "poses:v13-upload-sheet-quota-error",
  "poses:v13-share-target-receive",
  "poses:v13-precrop-crop",
  "poses:v13-precrop-splitter",
  "calibration:v13-calib-mode-skeleton",
  "calibration:v13-calib-mode-silhouette",
  "calibration:v13-calib-ghost-raster",
  "calibration:v13-calib-unclump-swap",
  "calibration:v13-calib-mode-portrait",
  "camera:v13-cam-portrait-guide",
  "camera:v13-cam-target-pitch",
  "camera:v13-cam-smart-burst",
  "camera:v13-cam-playlist-anchor",
  "gallery:v13-gal-burst-best",
  "gallery:v13-gal-xray-breakdown"
]);

const VIEWPORT = { width: 390, height: 844 };

/**
 * Classifies reference comparison status for a given screen step.
 * @param {string} screen
 * @param {string} stepId
 * @param {boolean} hasBaselinePng
 * @param {ReadonlySet<string>} [v13OnlySet]
 * @param {boolean} [hasPreviewRef]
 * @returns {"compared" | "compared-preview" | "missing" | "v1.3-only"}
 */
export function resolveRefStepStatus(
  screen,
  stepId,
  hasBaselinePng,
  v13OnlySet = V13_ONLY_STEPS,
  hasPreviewRef = false
) {
  if (v13OnlySet.has(`${screen}:${stepId}`)) {
    return hasPreviewRef ? "compared-preview" : "v1.3-only";
  }
  return hasBaselinePng ? "compared" : "missing";
}

/**
 * Computes a concise human-readable diff between reference and actual step dynamics.
 * @param {import("./visual-qa-dynamics.mjs").StepDynamicsSummary | null | undefined} refDyn
 * @param {import("./visual-qa-dynamics.mjs").StepDynamicsSummary | null | undefined} actDyn
 * @returns {string}
 */
export function buildRefCompareDiff(refDyn, actDyn) {
  if (!refDyn || !actDyn) return !refDyn ? "нет ref-profile" : "нет actual-динамики";
  /** @type {string[]} */
  const parts = [];
  const ra = refDyn.audioScore?.count ?? 0;
  const aa = actDyn.audioScore?.count ?? 0;
  parts.push(ra === aa ? `audio=${aa}` : `audio:${ra}→${aa}`);
  const rm = refDyn.motionInventory?.count ?? 0;
  const am = actDyn.motionInventory?.count ?? 0;
  parts.push(rm === am ? `motion=${am}` : `motion:${rm}→${am}`);
  const rt = refDyn.tabBarDeltaPx;
  const at = actDyn.tabBarDeltaPx;
  if (rt !== null || at !== null) parts.push(`tabBar:${rt ?? "n/a"}→${at ?? "n/a"}px`);
  const rToast = refDyn.toastHygiene?.count ?? 0;
  const aToast = actDyn.toastHygiene?.count ?? 0;
  if (rToast > 0 || aToast > 0) parts.push(`toast:${rToast}→${aToast}`);
  return parts.join("; ");
}

/**
 * Stitches `REF | ACTUAL` compare collages reusing ONE `about:blank` page with strict canvas cleanup.
 * @param {import("@playwright/test").Browser} browser
 * @param {ReadonlyArray<{ refPngPath: string, actualPngPath: string, outPngPath: string, title: string, refLabel?: string }>} jobs
 */
export async function stitchCompareCollage(browser, jobs) {
  if (!jobs.length) return;
  const page = await browser.newPage();
  try {
    await page.goto("about:blank");
    for (const job of jobs) {
      const refDataUrl = `data:image/png;base64,${fs.readFileSync(job.refPngPath).toString("base64")}`;
      const actDataUrl = `data:image/png;base64,${fs.readFileSync(job.actualPngPath).toString("base64")}`;
      const mergedDataUrl = await page.evaluate(
        async ({ refSrc, actSrc, label, refSource }) => {
          /** @param {string} src */
          const loadImg = (src) =>
            new Promise((resolve, reject) => {
              const img = new Image();
              const timer = setTimeout(
                () => reject(new Error("Image load timeout (5000ms)")),
                5000
              );
              img.onload = () => {
                clearTimeout(timer);
                resolve(img);
              };
              img.onerror = () => {
                clearTimeout(timer);
                reject(new Error("Failed to decode PNG for collage"));
              };
              img.src = src;
            });

          const canvas = document.createElement("canvas");
          try {
            const [refImg, actImg] = await Promise.all([loadImg(refSrc), loadImg(actSrc)]);
            const headerH = 56;
            const gap = 4;
            const refW = refImg.naturalWidth || 780;
            const actW = actImg.naturalWidth || 780;
            const bodyH = Math.max(refImg.naturalHeight || 1688, actImg.naturalHeight || 1688);
            canvas.width = refW + gap + actW;
            canvas.height = headerH + bodyH;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("2D canvas context unavailable");
            ctx.fillStyle = "#0b0d12";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = "#161b26";
            ctx.fillRect(0, 0, canvas.width, headerH);
            ctx.fillStyle = "#334155";
            ctx.fillRect(refW, 0, gap, canvas.height);
            ctx.fillStyle = "#e2e8f0";
            ctx.font = "600 22px system-ui, -apple-system, sans-serif";
            ctx.textBaseline = "middle";
            ctx.fillText(`REF · ${refSource}  (${label})`, 20, headerH / 2);
            ctx.fillText(`ACTUAL · Pozy PWA  (${label})`, refW + gap + 20, headerH / 2);
            ctx.drawImage(refImg, 0, headerH);
            ctx.drawImage(actImg, refW + gap, headerH);
            return canvas.toDataURL("image/png");
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            canvas.remove();
          }
        },
        {
          refSrc: refDataUrl,
          actSrc: actDataUrl,
          label: job.title,
          refSource: job.refLabel || "pozy-moc"
        }
      );
      const base64 = mergedDataUrl.replace(/^data:image\/png;base64,/, "");
      fs.writeFileSync(job.outPngPath, Buffer.from(base64, "base64"));
    }
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Captures Read-Only baseline PNGs and `ref-profile.json` from `pozy-moc` into external `baselineDir`.
 * @param {{
 *   browser: import("@playwright/test").Browser,
 *   screens: readonly import("./visual-qa-checks.mjs").ScreenName[],
 *   burst: boolean,
 *   refSrcDir?: string,
 *   baselineDir?: string,
 *   refUrl?: string | null
 * }} opts
 */
export async function captureReferenceBaseline(opts) {
  const srcDir = opts.refSrcDir || DEFAULT_REF_SRC_DIR;
  const baselineDir = opts.baselineDir || DEFAULT_BASELINE_DIR;
  const runtimeCacheDir = path.join(baselineDir, "_runtime");
  /** @type {import("node:http").Server | null} */
  let server = null;
  /** @type {(() => string | null) | null} */
  let getLastError = null;
  let baseUrl = opts.refUrl || "";

  try {
    if (!baseUrl) {
      const started = await startPozyMocRefServer({ srcDir, runtimeCacheDir });
      server = started.server;
      baseUrl = started.baseUrl;
      getLastError = started.getLastError;
    }

    for (const screen of opts.screens) {
      const outDir = path.join(baselineDir, screen);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });
      const context = await opts.browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        serviceWorkers: "block"
      });
      try {
        await installDynamicsMonitor(context);
        const seed = buildRefStorageSeed(screen);
        if (Object.keys(seed).length > 0) {
          await context.addInitScript((entries) => {
            for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
          }, seed);
        }
        const page = await context.newPage();
        await page.route("**/*", async (route) => {
          const url = route.request().url();
          if (url.startsWith(baseUrl) || url.startsWith("data:") || url.startsWith("blob:")) {
            await route.continue();
            return;
          }
          await route.abort("blockedbyclient");
        });
        try {
          const profile = await runRefScreenScenario({
            page,
            screen,
            baseUrl,
            outDir,
            burst: opts.burst
          });
          fs.writeFileSync(
            path.join(outDir, "ref-profile.json"),
            JSON.stringify(profile, null, 2),
            "utf8"
          );
        } catch (err) {
          const srvErr = getLastError?.();
          if (srvErr)
            throw new Error(
              `${srvErr}\n(Playwright: ${err instanceof Error ? err.message : String(err)})`
            );
          throw err;
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    const srv = server;
    if (srv) await new Promise((resolve) => srv.close(() => resolve(undefined)));
  }
}

/**
 * Attaches `refCompare` metadata and generates `*-compare.png` collages when baseline PNGs exist.
 * @param {{
 *   browser: import("@playwright/test").Browser,
 *   screens: import("./visual-qa-checks.mjs").ScreenRunReport[],
 *   mediaDir: string,
 *   baselineDir?: string
 * }} opts
 */
export async function attachRefComparisons({
  browser,
  screens,
  mediaDir,
  baselineDir = DEFAULT_BASELINE_DIR
}) {
  /** @type {Array<{ refPngPath: string, actualPngPath: string, outPngPath: string, title: string, refLabel?: string }>} */
  const jobs = [];
  for (const scr of screens) {
    const refDir = path.join(baselineDir, scr.screen);
    const profilePath = path.join(refDir, "ref-profile.json");
    const refProfile = fs.existsSync(profilePath)
      ? JSON.parse(fs.readFileSync(profilePath, "utf8"))
      : null;

    for (const step of scr.steps) {
      if (!step.filePath) {
        step.refCompare = {
          status: "missing",
          comparePath: null,
          refPath: null,
          diffSummary: "шаг пропущен"
        };
        continue;
      }
      if (step.dynamics?.burstIntermediate) {
        step.refCompare = {
          status: "burst",
          comparePath: null,
          refPath: null,
          diffSummary: "промежуточный burst-кадр (одиночный PNG)"
        };
        continue;
      }
      const lookup = resolveStepRefLookup(baselineDir, scr.screen, step.id, V13_ONLY_STEPS);
      const status = resolveRefStepStatus(
        scr.screen,
        step.id,
        lookup.hasBaselinePng,
        V13_ONLY_STEPS,
        lookup.hasPreviewRef
      );
      if (status !== "compared" && status !== "compared-preview") {
        const diffSummary =
          status === "v1.3-only"
            ? "только в Pozy PWA v1.3 (--capture-preview-ref)"
            : "нет эталона (--capture-ref)";
        step.refCompare = { status, comparePath: null, refPath: null, diffSummary };
        continue;
      }
      const isPreview = status === "compared-preview";
      const outFileName = `${step.id}-compare.png`;
      const actualPngPath = path.join(mediaDir, scr.screen, `${step.id}.png`);
      const outPngPath = path.join(mediaDir, scr.screen, outFileName);
      jobs.push({
        refPngPath: lookup.refPngPath,
        actualPngPath,
        outPngPath,
        title: `${scr.screen}/${step.id}`,
        refLabel: isPreview ? "ui-preview" : "pozy-moc"
      });
      step.refCompare = {
        status,
        comparePath: `.agents/handoff/qa-media/${scr.screen}/${outFileName}`,
        refPath: lookup.refPngPath,
        diffSummary: isPreview
          ? "REF · ui-preview (v1.3)"
          : buildRefCompareDiff(refProfile?.steps?.[step.id]?.dynamics, step.dynamics)
      };
    }
  }
  await stitchCompareCollage(browser, jobs);
}
