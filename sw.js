import { validatePhotoUploadEntry } from "./src/core/preCropLogic.js";
import {
  ACTIVE_CACHE_NAMES,
  PRECACHE_URLS,
  SHARE_TARGET_CACHE_NAME,
  SHELL_CACHE_NAME,
  VOICE_CACHE_NAME,
  classifyFetchRequest,
  getObsoleteCacheNames,
  isCacheableResponse,
  isShareTargetPostRequest
} from "./src/core/pwaLogic.js";
import {
  SHARE_FILE_CACHE_PREFIX,
  SHARE_META_CACHE_PATH,
  SHARE_TARGET_MAX_FILES,
  buildShareTargetRedirectPath
} from "./src/core/shareTargetLogic.js";
import { parseByteRangeHeader } from "./src/core/voicePackLogic.js";

/**
 * Безопасно сохраняет ответ в кэш без проброса ошибок квоты.
 * @param {string} cacheName
 * @param {RequestInfo} request
 * @param {Response} response
 * @returns {Promise<void>}
 */
async function safeCachePut(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
  } catch (err) {
    console.warn("SW cache.put skipped:", err);
  }
}

/**
 * Неубиваемый pre-cache базовой оболочки через Promise.allSettled.
 * @returns {Promise<void>}
 */
async function precacheShell() {
  try {
    const cache = await caches.open(SHELL_CACHE_NAME);
    await Promise.allSettled(
      PRECACHE_URLS.map(async (url) => {
        const response = await fetch(new Request(url, { cache: "reload" }));
        if (isCacheableResponse(response)) {
          await cache.put(url, response.clone());
        }
      })
    );
  } catch (err) {
    console.warn("SW precache skipped:", err);
  }
}

/**
 * Стратегия Network-First для same-origin ресурсов с откатом на кэш в офлайне.
 * @param {Request} request
 * @param {string} cacheName
 * @returns {Promise<Response>}
 */
async function handleNetworkFirst(request, cacheName) {
  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await safeCachePut(cacheName, request, networkResponse.clone());
    }
    return networkResponse;
  } catch (networkErr) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    if (request.mode === "navigate") {
      const fallback = (await cache.match("./index.html")) || (await cache.match("./"));
      if (fallback) {
        return fallback;
      }
    }
    throw networkErr;
  }
}

/**
 * Стратегия Cache-First для тяжелых ресурсов CDN MediaPipe и фото паков `/assets/packs/`.
 * @param {Request} request
 * @param {string} cacheName
 * @returns {Promise<Response>}
 */
async function handleCacheFirst(request, cacheName) {
  try {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
  } catch (err) {
    console.warn("SW cache read skipped:", err);
  }
  const networkResponse = await fetch(request);
  if (isCacheableResponse(networkResponse)) {
    try {
      await safeCachePut(cacheName, request, networkResponse.clone());
    } catch (err) {
      console.warn("SW cache clone/put skipped:", err);
    }
  }
  return networkResponse;
}

/**
 * Стратегия Cache-First для `/assets/voice/`: кэширует полный `200 OK` по `request.url`
 * и синтезирует `206 Partial Content` / `416 Range Not Satisfiable` при заголовке `Range`.
 * @param {Request} request
 * @param {string} cacheName
 * @returns {Promise<Response>}
 */
export async function handleVoiceCacheFirst(request, cacheName) {
  const rangeHeader =
    typeof request.headers?.get === "function" ? request.headers.get("range") : null;
  /** @type {Response | undefined} */
  let baseResponse;
  try {
    const cache = await caches.open(cacheName);
    baseResponse = await cache.match(request.url);
  } catch (err) {
    console.warn("SW voice cache read skipped:", err);
  }
  if (!baseResponse) {
    const cleanResponse = await fetch(new Request(request.url, { method: "GET" }));
    if (isCacheableResponse(cleanResponse)) {
      await safeCachePut(cacheName, request.url, cleanResponse.clone());
    }
    if (cleanResponse.status !== 200 || cleanResponse.redirected) {
      return cleanResponse;
    }
    baseResponse = cleanResponse;
  }
  const working = typeof baseResponse.clone === "function" ? baseResponse.clone() : baseResponse;
  if (!rangeHeader) return working;
  const buf = await working.arrayBuffer();
  const total = buf.byteLength;
  const range = parseByteRangeHeader(rangeHeader, total);
  if (!range) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes */${total}` }
    });
  }
  const slice = buf.slice(range.start, range.end + 1);
  const contentType =
    working.headers?.get?.("content-type") ||
    (request.url.toLowerCase().endsWith(".ogg") ? "audio/ogg" : "audio/mpeg");
  return new Response(slice, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
      "Content-Length": String(slice.byteLength),
      "Content-Type": contentType
    }
  });
}

/**
 * Формирует `303` редирект в корень PWA с параметрами Web Share Target.
 * @param {import("./src/core/shareTargetLogic.js").ShareTargetErrorCode | null} [errorCode]
 * @returns {Response}
 */
function buildShareRedirect(errorCode = null) {
  const sw = /** @type {any} */ (self);
  const scope = sw.registration?.scope || new URL("./", sw.location.href).href;
  const targetUrl = new URL(buildShareTargetRedirectPath(errorCode), scope).href;
  return Response.redirect(targetUrl, 303);
}

/**
 * Перехват `POST ./?share-target=1`: валидация MIME (без SVG) и `<= 20 МБ`,
 * очистка старого батча, запись `1..4` фото в `posematch-share-target-v1` и 303 редирект.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function handleShareTargetPost(request) {
  const sw = /** @type {any} */ (self);
  const scope = sw.registration?.scope || new URL("./", sw.location.href).href;
  /** @type {Blob[]} */
  const rawFiles = [];
  try {
    const formData = await request.formData();
    const named = formData.getAll("photos");
    for (const entry of named) {
      if (entry && typeof entry === "object" && typeof entry.arrayBuffer === "function") {
        rawFiles.push(entry);
      }
    }
    if (rawFiles.length === 0) {
      for (const entry of formData.values()) {
        if (entry && typeof entry === "object" && typeof entry.arrayBuffer === "function") {
          rawFiles.push(entry);
        }
      }
    }
  } catch (err) {
    console.warn("SW share_target formData parse failed:", err);
    return buildShareRedirect("empty");
  }

  if (rawFiles.length === 0) {
    return buildShareRedirect("empty");
  }

  /** @type {Array<{ file: Blob, mime: string }>} */
  const accepted = [];
  /** @type {import("./src/core/shareTargetLogic.js").ShareTargetErrorCode | null} */
  let firstErr = null;
  for (const file of rawFiles) {
    if (accepted.length >= SHARE_TARGET_MAX_FILES) break;
    const check = validatePhotoUploadEntry(file);
    if (check.ok) {
      accepted.push({ file, mime: check.mime });
    } else if (!firstErr) {
      firstErr = check.reason;
    }
  }

  if (accepted.length === 0) {
    return buildShareRedirect(firstErr || "empty");
  }

  try {
    await caches.delete(SHARE_TARGET_CACHE_NAME);
    const cache = await caches.open(SHARE_TARGET_CACHE_NAME);
    /** @type {Array<{ url: string, type: string }>} */
    const metaItems = [];
    for (let i = 0; i < accepted.length; i += 1) {
      const { file, mime } = accepted[i];
      const itemUrl = new URL(`.${SHARE_FILE_CACHE_PREFIX}${i}`, scope).href;
      const resp = new Response(file, {
        status: 200,
        headers: { "Content-Type": mime }
      });
      await cache.put(itemUrl, resp);
      metaItems.push({ url: itemUrl, type: mime });
    }
    const metaUrl = new URL(`.${SHARE_META_CACHE_PATH}`, scope).href;
    await cache.put(
      metaUrl,
      new Response(
        JSON.stringify({ count: metaItems.length, createdAt: Date.now(), items: metaItems }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }
      )
    );
    return buildShareRedirect(null);
  } catch (err) {
    console.warn("SW share_target cache write failed:", err);
    try {
      await caches.delete(SHARE_TARGET_CACHE_NAME);
    } catch {
      // игнорируем ошибку очистки при переполнении квоты
    }
    return buildShareRedirect("quota");
  }
}

self.addEventListener("install", (event) => {
  const sw = /** @type {any} */ (self);
  const ev = /** @type {any} */ (event);
  ev.waitUntil(
    (async () => {
      await precacheShell();
      await sw.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  const sw = /** @type {any} */ (self);
  const ev = /** @type {any} */ (event);
  ev.waitUntil(
    (async () => {
      const existingNames = await caches.keys();
      const obsolete = getObsoleteCacheNames(existingNames);
      await Promise.all(obsolete.map((name) => caches.delete(name)));
      await sw.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const sw = /** @type {any} */ (self);
  const ev = /** @type {any} */ (event);
  if (
    isShareTargetPostRequest({
      method: ev.request.method,
      url: ev.request.url,
      appOrigin: sw.location.origin
    })
  ) {
    ev.respondWith(handleShareTargetPost(ev.request));
    return;
  }
  const { strategy, cacheName } = classifyFetchRequest({
    method: ev.request.method,
    url: ev.request.url,
    appOrigin: sw.location.origin
  });
  if (strategy === "bypass" || !cacheName || !ACTIVE_CACHE_NAMES.includes(cacheName)) {
    return;
  }
  if (strategy === "network-first") {
    ev.respondWith(handleNetworkFirst(ev.request, cacheName));
    return;
  }
  if (strategy === "cache-first") {
    ev.respondWith(
      cacheName === VOICE_CACHE_NAME
        ? handleVoiceCacheFirst(ev.request, cacheName)
        : handleCacheFirst(ev.request, cacheName)
    );
  }
});
