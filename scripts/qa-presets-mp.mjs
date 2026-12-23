/** Shared Playwright + offline MediaPipe Heavy+FlipTTA runner for stock preset calibration and QA. */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";
import { FACE_LANDMARKER_MODEL_URL, HEAVY_MODEL_URL, WASM_URL } from "../src/core/constants.js";

export const DEFAULT_MP_CACHE_DIR = "C:\\Antigravity-ref\\pozy-moc-baseline\\_mp-cache";
export const VISION_BUNDLE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const FETCH_TIMEOUT_MS = 30_000;
const JS_CT = "application/javascript; charset=utf-8";

const WASM_CT = "application/wasm";
const WASM_FILES = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm"
];

/** @type {readonly { file: string, url: string, contentType: string }[]} */
export const MP_CACHE_ASSETS = [
  { file: "vision_bundle.mjs", url: VISION_BUNDLE_URL, contentType: JS_CT },
  ...WASM_FILES.map((name) => ({
    file: path.join("wasm", name),
    url: `${WASM_URL}/${name}`,
    contentType: name.endsWith(".wasm") ? WASM_CT : JS_CT
  })),
  {
    file: "pose_landmarker_heavy.task",
    url: HEAVY_MODEL_URL,
    contentType: "application/octet-stream"
  },
  {
    file: "face_landmarker.task",
    url: FACE_LANDMARKER_MODEL_URL,
    contentType: "application/octet-stream"
  }
];

/** @type {Record<string, string>} */
const STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": JS_CT,
  ".mjs": JS_CT,
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm"
};

const HARNESS_HTML = `<!doctype html><html lang="ru"><head><meta charset="UTF-8" />
<script type="importmap">{ "imports": { "@mediapipe/tasks-vision": "${VISION_BUNDLE_URL}" } }</script>
</head><body></body></html>`;

/**
 * Bootstraps external offline MediaPipe cache once from CDN (30s timeout per asset).
 * @param {string} [cacheDir]
 * @returns {Promise<Map<string, { filePath: string, contentType: string }>>}
 */
export async function ensureMpCache(cacheDir = DEFAULT_MP_CACHE_DIR) {
  /** @type {Map<string, { filePath: string, contentType: string }>} */
  const urlMap = new Map();
  for (const asset of MP_CACHE_ASSETS) {
    const filePath = path.join(cacheDir, asset.file);
    urlMap.set(asset.url, { filePath, contentType: asset.contentType });
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) continue;

    let response;
    try {
      response = await fetch(asset.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `[qa-presets-mp] Нет сети/таймаут (${FETCH_TIMEOUT_MS}ms) для ${asset.url}: ${msg}. Кэш пуст (${cacheDir}).`
      );
    }
    if (!response.ok) {
      throw new Error(
        `[qa-presets-mp] HTTP ${response.status} при загрузке ${asset.url} в ${cacheDir}.`
      );
    }
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length === 0) throw new Error(`[qa-presets-mp] Пустой ответ для ${asset.url}.`);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, filePath);
  }
  return urlMap;
}

/**
 * Starts a local read-only HTTP server on `127.0.0.1:0` with `/__qa-presets-harness.html`.
 * @param {string} rootDir
 * @returns {Promise<{ server: http.Server, baseUrl: string, close: () => Promise<void> }>}
 */
export function startWorkspaceHttpServer(rootDir) {
  const absRoot = path.resolve(rootDir);
  const rootPrefix = absRoot.endsWith(path.sep) ? absRoot : absRoot + path.sep;
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
        res.writeHead(405).end("Method Not Allowed");
        return;
      }
      const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      if (pathname === "/__qa-presets-harness.html") {
        res.writeHead(200, { "Content-Type": STATIC_MIME[".html"], "Cache-Control": "no-store" });
        res.end(req.method === "HEAD" ? undefined : HARNESS_HTML);
        return;
      }
      const filePath = path.resolve(
        absRoot,
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "")
      );
      if (!filePath.startsWith(rootPrefix) && filePath !== absRoot) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) return void res.writeHead(404).end("Not Found");
        const ct = STATIC_MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": ct, "Cache-Control": "no-store" });
        res.end(req.method === "HEAD" ? undefined : data);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string")
        return reject(new Error("[qa-presets-mp] Port bind error"));
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done()))
      });
    });
  });
}

/**
 * Runs a callback with an offline-hermetic Playwright session executing real `detectPoseOnImage`.
 * @template T
 * @param {string} rootDir
 * @param {(session: {
 *   page: import("@playwright/test").Page,
 *   baseUrl: string,
 *   blockedExternalUrls: string[],
 *   detectStockPhoto: (photoUrl: string, opts?: { forceHeavy?: boolean, enableFlipTta?: boolean }) => Promise<{ photoUrl: string, w: number, h: number, landmarks: Array<{ x: number, y: number, z?: number, visibility?: number }> | null }>,
 *   detectStockFace: (photoUrl: string) => Promise<{ photoUrl: string, w: number, h: number, faceData: import("../src/core/faceTypes.js").FaceReferencePose | null }>
 * }) => Promise<T>} callback
 * @param {{ cacheDir?: string }} [options]
 * @returns {Promise<T>}
 */
export async function withPresetsMpBrowser(rootDir, callback, options = {}) {
  const urlMap = await ensureMpCache(options.cacheDir || DEFAULT_MP_CACHE_DIR);
  /** @type {Map<string, Buffer>} */
  const memCache = new Map();
  /** @type {string[]} */
  const blockedExternalUrls = [];
  const srv = await startWorkspaceHttpServer(rootDir);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.route("**/*", async (route) => {
      const reqUrl = route.request().url();
      const cached = urlMap.get(reqUrl) || urlMap.get(reqUrl.split("?")[0]);
      if (cached) {
        let body = memCache.get(cached.filePath);
        if (!body) {
          body = fs.readFileSync(cached.filePath);
          memCache.set(cached.filePath, body);
        }
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Type": cached.contentType,
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store"
          },
          body
        });
      }
      if (
        reqUrl.startsWith(srv.baseUrl) ||
        reqUrl.startsWith("data:") ||
        reqUrl.startsWith("blob:")
      ) {
        return route.continue();
      }
      blockedExternalUrls.push(reqUrl);
      return route.abort("blockedbyclient");
    });

    await page.goto(`${srv.baseUrl}/__qa-presets-harness.html`, { waitUntil: "domcontentloaded" });

    /** @param {string} photoUrl @param {{ forceHeavy?: boolean, enableFlipTta?: boolean }} [opts] */
    const detectStockPhoto = (photoUrl, opts = {}) =>
      page.evaluate(
        async ({ relUrl, srcPath, forceHeavy, enableFlipTta }) => {
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            const timer = setTimeout(() => reject(new Error(`Timeout loading ${srcPath}`)), 15_000);
            el.onload = () => (clearTimeout(timer), (el.onload = el.onerror = null), resolve(el));
            el.onerror = () => (
              clearTimeout(timer),
              (el.onload = el.onerror = null),
              reject(new Error(`Failed ${srcPath}`))
            );
            el.src = srcPath;
          });
          const win = /** @type {any} */ (window);
          if (!win.__qaPresetsMpMod) {
            win.__qaPresetsMpMod = await import("/src/services/mediapipeService.js");
          }
          const lms = await win.__qaPresetsMpMod.detectPoseOnImage(img, {
            forceHeavy,
            enableFlipTta
          });
          return {
            photoUrl: relUrl,
            w: img.naturalWidth,
            h: img.naturalHeight,
            landmarks: Array.isArray(lms)
              ? lms.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0, visibility: p.visibility ?? 0 }))
              : null
          };
        },
        {
          relUrl: photoUrl,
          srcPath: `/${photoUrl.replace(/^\.\//, "")}`,
          forceHeavy: opts.forceHeavy !== false,
          enableFlipTta: opts.enableFlipTta !== false
        }
      );

    /** @param {string} photoUrl */
    const detectStockFace = (photoUrl) =>
      page.evaluate(
        async ({ relUrl, srcPath }) => {
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            const timer = setTimeout(() => reject(new Error(`Timeout loading ${srcPath}`)), 15_000);
            el.onload = () => (clearTimeout(timer), (el.onload = el.onerror = null), resolve(el));
            el.onerror = () => (
              clearTimeout(timer),
              (el.onload = el.onerror = null),
              reject(new Error(`Failed ${srcPath}`))
            );
            el.src = srcPath;
          });
          const win = /** @type {any} */ (window);
          if (!win.__qaPresetsFaceMod) {
            win.__qaPresetsFaceMod = await import("/src/services/faceImageService.js");
          }
          const res = await win.__qaPresetsFaceMod.detectFaceOnImage(img);
          return {
            photoUrl: relUrl,
            w: img.naturalWidth,
            h: img.naturalHeight,
            faceData: res?.found && res?.faceData ? res.faceData : null
          };
        },
        { relUrl: photoUrl, srcPath: `/${photoUrl.replace(/^\.\//, "")}` }
      );

    return await callback({
      page,
      baseUrl: srv.baseUrl,
      blockedExternalUrls,
      detectStockPhoto,
      detectStockFace
    });
  } finally {
    await page
      .evaluate(async () => {
        const win = /** @type {any} */ (window);
        if (win.__qaPresetsFaceMod?.disposeFaceImageLandmarker) {
          await win.__qaPresetsFaceMod.disposeFaceImageLandmarker();
        }
      })
      .catch(() => {});
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    await srv.close();
  }
}
