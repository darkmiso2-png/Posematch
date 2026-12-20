import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { buildVisualQaPacket, countReportIssues, parseVisualQaArgs } from "./visual-qa-checks.mjs";
import { appendLevel2PacketSections, countDynamicsIssues } from "./visual-qa-dynamics.mjs";
import { installDynamicsMonitor } from "./visual-qa-dynamics-probe.mjs";
import {
  DEFAULT_PREVIEW_REL_PATH,
  PREVIEW_SUBDIR,
  capturePreviewRefBaselines,
  resolvePreviewCaptureTargets,
  resolvePreviewFile
} from "./visual-qa-preview-ref.mjs";
import {
  V13_ONLY_STEPS,
  attachRefComparisons,
  captureReferenceBaseline,
  parseRefCliArgs
} from "./visual-qa-ref.mjs";
import { buildScreenStorageSeed, runScreenScenario } from "./visual-qa-scenarios.mjs";
import { installCameraQaMocks } from "./visual-qa-wave-b.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const HANDOFF_DIR = path.join(ROOT_DIR, ".agents", "handoff");
const MEDIA_DIR = path.join(HANDOFF_DIR, "qa-media");
const PACKET_PATH = path.join(HANDOFF_DIR, "VISUAL_QA_PACKET.md");
const VIEWPORT = { width: 390, height: 844 };

/** @type {Record<string, string>} */
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm"
};

const MEDIAPIPE_STUB_ESM = `
const qaMock = () => globalThis.__pozyQaMpMock || null;
export const FilesetResolver = { async forVisionTasks() { return {}; } };
export const PoseLandmarker = {
  async createFromOptions() {
    return {
      detect() { const m = qaMock(); return { landmarks: m?.landmarks || [], worldLandmarks: m?.worldLandmarks || [] }; },
      detectForVideo() { const m = qaMock(); return { landmarks: m?.landmarks || [], worldLandmarks: m?.worldLandmarks || [] }; },
      async setOptions() {},
      close() {}
    };
  }
};
export const FaceLandmarker = {
  async createFromOptions() {
    return {
      detect() {
        const m = qaMock();
        return {
          faceLandmarks: m?.imageFaceLandmarks || m?.faceLandmarks || [],
          faceBlendshapes: m?.faceBlendshapes || [],
          facialTransformationMatrixes: m?.facialTransformationMatrixes || []
        };
      },
      detectForVideo() {
        const m = qaMock();
        return {
          faceLandmarks: m?.faceLandmarks || [],
          faceBlendshapes: m?.faceBlendshapes || [],
          facialTransformationMatrixes: m?.facialTransformationMatrixes || []
        };
      },
      async setOptions() {},
      close() {}
    };
  }
};
`;

/**
 * Starts an isolated local HTTP static server on an ephemeral 127.0.0.1 port.
 * @param {string} rootDir
 * @returns {Promise<{ server: http.Server, baseUrl: string }>}
 */
function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
        res.writeHead(405).end("Method Not Allowed");
        return;
      }
      const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      let filePath = path.resolve(rootDir, rel);
      if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      fs.stat(filePath, (statErr, stats) => {
        if (statErr) {
          res.writeHead(404).end("Not Found");
          return;
        }
        if (stats.isDirectory()) filePath = path.join(filePath, "index.html");
        const contentType =
          MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        fs.readFile(filePath, (readErr, data) => {
          if (readErr) {
            res.writeHead(404).end("Not Found");
            return;
          }
          res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
          res.end(req.method === "HEAD" ? undefined : data);
        });
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to bind ephemeral local port"));
        return;
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

/** @param {http.Server | null} server */
function closeServer(server) {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => server.close(() => resolve()));
}

/**
 * Installs offline-hermetic network routing: local stub for MediaPipe CDN, abort external hosts.
 * @param {import("@playwright/test").Page} page
 * @param {string} baseUrl
 */
async function installHermeticRoutes(page, baseUrl) {
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (/^https:\/\/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision/.test(url)) {
      await route.fulfill({
        status: 200,
        headers: { "Access-Control-Allow-Origin": "*" },
        contentType: "application/javascript; charset=utf-8",
        body: MEDIAPIPE_STUB_ESM
      });
      return;
    }
    if (url.startsWith(baseUrl) || url.startsWith("data:") || url.startsWith("blob:")) {
      await route.continue();
      return;
    }
    await route.abort("blockedbyclient");
  });
}

async function main() {
  const refOpts = parseRefCliArgs(process.argv.slice(2));
  const options = parseVisualQaArgs(refOpts.passthroughArgv);
  fs.mkdirSync(MEDIA_DIR, { recursive: true });

  /** @type {http.Server | null} */
  let server = null;
  /** @type {import("@playwright/test").Browser | null} */
  let browser = null;

  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--autoplay-policy=no-user-gesture-required"]
    });

    /** @param {boolean} requirePreview */
    const runPreviewCapture = async (requirePreview) => {
      const preview = resolvePreviewFile(ROOT_DIR, refOpts.previewFile || DEFAULT_PREVIEW_REL_PATH);
      if (!preview.exists) {
        if (requirePreview) throw new Error(`Preview HTML не найден: ${preview.absPath}`);
        return;
      }
      const targets = resolvePreviewCaptureTargets(
        options.screens,
        V13_ONLY_STEPS,
        refOpts.previewSteps
      );
      if (targets.length === 0) {
        if (requirePreview) {
          throw new Error(
            `Нет шагов v1.3 для экранов [${options.screens.join(",")}]. Добавь <screen>:<stepId> в V13_ONLY_STEPS или передай --step=<stepId>.`
          );
        }
        return;
      }
      const started = await startStaticServer(ROOT_DIR);
      server = started.server;
      const saved = await capturePreviewRefBaselines({
        browser,
        baseUrl: started.baseUrl,
        previewUrlPath: preview.urlPath,
        targets,
        baselineDir: refOpts.baselineDir
      });
      console.log(
        `Preview reference baseline captured: steps=[${saved.map((s) => `${s.screen}:${s.stepId}`).join(",")}] dir=${path.join(refOpts.baselineDir, PREVIEW_SUBDIR)}`
      );
    };

    if (refOpts.capturePreviewRef) {
      await runPreviewCapture(true);
      return;
    }

    if (refOpts.captureRef) {
      await captureReferenceBaseline({
        browser,
        screens: options.screens,
        burst: options.burst,
        baselineDir: refOpts.baselineDir,
        refUrl: refOpts.refUrl
      });
      console.log(
        `Reference baseline captured: screens=[${options.screens.join(",")}] dir=${refOpts.baselineDir}`
      );
      await runPreviewCapture(false);
      return;
    }

    const started = await startStaticServer(ROOT_DIR);
    server = started.server;

    /** @type {import("./visual-qa-checks.mjs").ScreenRunReport[]} */
    const screenReports = [];

    for (const screen of options.screens) {
      const outDir = path.join(MEDIA_DIR, screen);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });

      const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        serviceWorkers: "block"
      });
      try {
        await installDynamicsMonitor(context);
        if (screen === "camera") await installCameraQaMocks(context);
        const seed = buildScreenStorageSeed(screen);
        if (Object.keys(seed).length > 0) {
          await context.addInitScript((entries) => {
            for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
          }, seed);
        }
        const page = await context.newPage();
        /** @type {string[]} */
        const runtimeErrors = [];
        page.on("console", (msg) => {
          if (msg.type() === "error") runtimeErrors.push(`console.error: ${msg.text()}`);
        });
        page.on("pageerror", (err) => {
          runtimeErrors.push(`pageerror: ${err.message}`);
        });
        await installHermeticRoutes(page, started.baseUrl);

        const report = await runScreenScenario({
          page,
          screen,
          baseUrl: started.baseUrl,
          outDir,
          relDir: `.agents/handoff/qa-media/${screen}`,
          burst: options.burst,
          runtimeErrors
        });
        screenReports.push(report);
      } finally {
        await context.close();
      }
    }

    await attachRefComparisons({
      browser,
      screens: screenReports,
      mediaDir: MEDIA_DIR,
      baselineDir: refOpts.baselineDir
    });

    const runReport = {
      generatedAt: new Date().toISOString(),
      viewport: `${VIEWPORT.width}x${VIEWPORT.height} @2x (mobile Chromium)`,
      options,
      screens: screenReports
    };
    const packetMd = appendLevel2PacketSections(buildVisualQaPacket(runReport), screenReports);
    fs.writeFileSync(PACKET_PATH, packetMd, "utf8");

    const domIssues = countReportIssues(runReport);
    const dynamicsIssues = countDynamicsIssues(screenReports);
    const totalIssues = domIssues + dynamicsIssues;
    console.log(
      `Visual QA complete: screens=[${options.screens.join(",")}] domIssues=${domIssues} dynamicsIssues=${dynamicsIssues} totalIssues=${totalIssues} packet=.agents/handoff/VISUAL_QA_PACKET.md`
    );
    if (options.strict && totalIssues > 0) {
      process.exitCode = 1;
    }
  } finally {
    await browser?.close().catch(() => {});
    await closeServer(server);
  }
}

main().catch((err) => {
  console.error("Visual QA runner error:", err);
  process.exitCode = 1;
});
