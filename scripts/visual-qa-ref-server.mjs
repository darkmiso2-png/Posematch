/** Strictly Read-Only local HTTP/TSX dev server for C:\Antigravity-ref\pozy-moc\src with transitive esm.sh caching. */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import ts from "typescript";

const ESM_FETCH_TIMEOUT_MS = 8000;
const RESOLVE_EXTS = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"];
/** @type {Record<string, string>} */
const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

const HARNESS_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Pozy Reference (pozy-moc)</title>
  <link rel="stylesheet" href="/pozy-moc.css" />
  <style>
    .sim-toolbar { display: none !important; }
    html, body, #root { margin: 0 !important; padding: 0 !important; width: 390px !important; height: 844px !important; overflow: hidden !important; background: #0b0d12 !important; }
    .app-root, .phone-bezel { margin: 0 !important; padding: 0 !important; width: 390px !important; height: 844px !important; min-height: 844px !important; border: none !important; border-radius: 0 !important; box-shadow: none !important; background: transparent !important; }
    #phone.phone-shell { width: 390px !important; height: 844px !important; max-height: 844px !important; border-radius: 0 !important; border: none !important; box-shadow: none !important; }
    .hidden { display: none !important; }
  </style>
  <script type="importmap">
  {
    "imports": {
      "react": "/__esm/react@19.1.0",
      "react/jsx-runtime": "/__esm/react@19.1.0/jsx-runtime?deps=react@19.1.0",
      "react-dom": "/__esm/react-dom@19.1.0?deps=react@19.1.0",
      "react-dom/client": "/__esm/react-dom@19.1.0/client?deps=react@19.1.0"
    }
  }
  </script>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>`;

/**
 * Strips `@import "tailwindcss";` and bundler-only directives without touching source files on disk.
 * @param {string} cssText
 * @returns {string}
 */
export function stripTailwindImport(cssText) {
  return cssText
    .replace(/^\s*@import\s+["']tailwindcss["']\s*;\s*/gm, "/* tailwindcss stripped */\n")
    .replace(/^\s*@(source|theme|utility|variant|plugin|apply)\b[^\n;]*;?/gm, "/* $& */");
}

/**
 * Transpiles a `.ts` or `.tsx` source string into browser ESNext JavaScript via TypeScript.
 * @param {string} code
 * @param {string} filePath
 * @returns {string}
 */
export function transpileMocSource(code, filePath) {
  return ts.transpileModule(code, {
    fileName: filePath,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      jsxImportSource: "react",
      verbatimModuleSyntax: false
    }
  }).outputText;
}

/**
 * Resolves a request path inside `srcRoot` with path-traversal protection and TS/TSX fallback chain.
 * @param {string} srcRoot
 * @param {string} reqPathname
 * @returns {string | null}
 */
export function resolveMocSourceFile(srcRoot, reqPathname) {
  if (!reqPathname || reqPathname.includes("\0")) return null;
  const rootAbs = path.resolve(srcRoot);
  const rootWithSep = rootAbs.endsWith(path.sep) ? rootAbs : rootAbs + path.sep;
  const cleaned = reqPathname.replace(/^\/src\//, "").replace(/^\/+/, "");
  if (!cleaned || cleaned.split("/").some((seg) => seg === "..")) return null;

  for (const suffix of RESOLVE_EXTS) {
    const candidate = path.resolve(rootAbs, cleaned + suffix);
    if (!candidate.startsWith(rootWithSep) && candidate !== rootAbs) continue;
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Try next extension
    }
  }
  return null;
}

/**
 * Rewrites esm.sh transitive import/export specifiers to local `/__esm/` proxy URLs.
 * @param {string} code
 * @param {string} upstreamUrl
 * @returns {string}
 */
export function rewriteEsmSpecifiers(code, upstreamUrl) {
  const base = new URL(upstreamUrl);
  /** @param {string} spec */
  const mapSpec = (spec) => {
    if (spec.startsWith("https://esm.sh/")) {
      const u = new URL(spec);
      return `/__esm/${u.pathname.replace(/^\/+/, "")}${u.search}`;
    }
    if (spec.startsWith("/") && !spec.startsWith("/__esm/")) {
      return `/__esm/${spec.slice(1)}`;
    }
    if (spec.startsWith("./") || spec.startsWith("../")) {
      const resolved = new URL(spec, base);
      if (resolved.origin === "https://esm.sh") {
        return `/__esm/${resolved.pathname.replace(/^\/+/, "")}${resolved.search}`;
      }
    }
    return spec;
  };
  return code
    .replace(
      /(\b(?:from|import)\s*)(["'])([^"']+)\2/g,
      (_, kw, q, spec) => `${kw}${q}${mapSpec(spec)}${q}`
    )
    .replace(
      /(\bimport\s*\(\s*)(["'])([^"']+)\2(\s*\))/g,
      (_, pre, q, spec, post) => `${pre}${q}${mapSpec(spec)}${q}${post}`
    );
}

/**
 * Loads an esm.sh module from `_runtime/` cache or fetches & caches it with an 8000ms timeout.
 * @param {string} relPathWithQuery
 * @param {string} cacheDir
 * @returns {Promise<string>}
 */
async function loadCachedEsmModule(relPathWithQuery, cacheDir) {
  const slug = relPathWithQuery.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60);
  const hash = crypto.createHash("sha256").update(relPathWithQuery).digest("hex").slice(0, 16);
  const cacheFile = path.join(cacheDir, `${slug}__${hash}.mjs`);
  if (fs.existsSync(cacheFile)) {
    return fs.readFileSync(cacheFile, "utf8");
  }
  const upstreamUrl = `https://esm.sh/${relPathWithQuery.replace(/^\/+/, "")}`;
  let response;
  try {
    response = await fetch(upstreamUrl, { signal: AbortSignal.timeout(ESM_FETCH_TIMEOUT_MS) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Не удалось загрузить React ESM (${upstreamUrl}) за ${ESM_FETCH_TIMEOUT_MS}ms и кэш _runtime/ пуст: ${msg}. Подключи сеть для одноразового кэширования или передай --ref-url=<url>.`
    );
  }
  if (!response.ok) {
    throw new Error(`esm.sh вернул HTTP ${response.status} для ${upstreamUrl}`);
  }
  const rewritten = rewriteEsmSpecifiers(await response.text(), response.url || upstreamUrl);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cacheFile, rewritten, "utf8");
  return rewritten;
}

/**
 * Starts a strictly Read-Only HTTP server serving `pozy-moc/src` on `127.0.0.1:0`.
 * @param {{ srcDir: string, runtimeCacheDir: string }} opts
 * @returns {Promise<{ server: http.Server, baseUrl: string, getLastError: () => string | null }>}
 */
export function startPozyMocRefServer({ srcDir, runtimeCacheDir }) {
  if (!fs.existsSync(srcDir)) {
    return Promise.reject(new Error(`Эталон pozy-moc не найден по пути: ${srcDir}`));
  }
  /** @type {string | null} */
  let lastError = null;
  /** @type {Map<string, string>} */
  const jsCache = new Map();

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
          res.writeHead(405).end("Method Not Allowed");
          return;
        }
        const parsed = new URL(req.url, "http://127.0.0.1");
        const pathname = decodeURIComponent(parsed.pathname);

        if (pathname === "/" || pathname === "/index.html") {
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : HARNESS_HTML);
          return;
        }
        if (pathname === "/pozy-moc.css") {
          const cssPath = resolveMocSourceFile(srcDir, "/src/index.css");
          if (!cssPath) {
            res.writeHead(404).end("CSS Not Found");
            return;
          }
          const css = stripTailwindImport(fs.readFileSync(cssPath, "utf8"));
          res.writeHead(200, {
            "Content-Type": "text/css; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : css);
          return;
        }
        if (pathname.startsWith("/__esm/")) {
          const esmTarget = pathname.slice(7) + parsed.search;
          const body = await loadCachedEsmModule(esmTarget, runtimeCacheDir);
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : body);
          return;
        }

        const resolvedFile = resolveMocSourceFile(srcDir, pathname);
        if (!resolvedFile) {
          res.writeHead(404).end(`Not Found: ${pathname}`);
          return;
        }
        const ext = path.extname(resolvedFile).toLowerCase();
        if (ext === ".css") {
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : "export {};\n");
          return;
        }
        if (IMAGE_MIME[ext]) {
          if (parsed.searchParams.get("raw") === "1") {
            res.writeHead(200, { "Content-Type": IMAGE_MIME[ext], "Cache-Control": "no-store" });
            res.end(req.method === "HEAD" ? undefined : fs.readFileSync(resolvedFile));
            return;
          }
          const mod = `export default ${JSON.stringify(`${pathname}?raw=1`)};\n`;
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : mod);
          return;
        }
        if (ext === ".ts" || ext === ".tsx" || ext === ".jsx" || ext === ".js") {
          let compiled = jsCache.get(resolvedFile);
          if (!compiled) {
            compiled = transpileMocSource(fs.readFileSync(resolvedFile, "utf8"), resolvedFile);
            jsCache.set(resolvedFile, compiled);
          }
          res.writeHead(200, {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store"
          });
          res.end(req.method === "HEAD" ? undefined : compiled);
          return;
        }
        res.writeHead(404).end("Unsupported file type");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = msg;
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" }).end(msg);
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to bind ephemeral ref server port"));
        return;
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, getLastError: () => lastError });
    });
  });
}
