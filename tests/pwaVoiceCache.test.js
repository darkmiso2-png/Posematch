/* global Request, Response */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVE_CACHE_NAMES,
  PRECACHE_URLS,
  SHELL_CACHE_NAME,
  VOICE_CACHE_NAME,
  classifyFetchRequest,
  getObsoleteCacheNames
} from "../src/core/pwaLogic.js";
import {
  VOICE_CACHE_NAME as LOGIC_VOICE_CACHE_NAME,
  isVoicePackAudioPath,
  parseByteRangeHeader
} from "../src/core/voicePackLogic.js";

function createMockCacheStorage() {
  /** @type {Map<string, Map<string, Response>>} */
  const stores = new Map();
  return {
    stores,
    keys: async () => [...stores.keys()],
    delete: async (/** @type {string} */ name) => stores.delete(name),
    open: async (/** @type {string} */ name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const bucket = /** @type {Map<string, Response>} */ (stores.get(name));
      return {
        put: async (/** @type {string | Request} */ req, /** @type {Response} */ res) => {
          bucket.set(typeof req === "string" ? req : req.url, res);
        },
        match: async (/** @type {string | Request} */ req) =>
          bucket.get(typeof req === "string" ? req : req.url) ?? undefined
      };
    }
  };
}

/**
 * Создаёт синтетический `200 OK` аудиоответ с `type: "basic"` (как у same-origin `fetch()` в браузере).
 * @param {Uint8Array} bytes
 * @param {string} [contentType]
 * @returns {Response}
 */
function createBasicAudioResponse(bytes, contentType = "audio/mpeg") {
  const res = new Response(bytes.slice().buffer, {
    status: 200,
    headers: { "Content-Type": contentType }
  });
  Object.defineProperty(res, "type", { value: "basic" });
  return res;
}

describe("[1.6] pwaLogic & voicePackLogic: lazy voice cache classification & traversal defense", () => {
  const appOrigin = "https://u.github.io";

  it("registers posematch-voice-v1 in ACTIVE_CACHE_NAMES without polluting PRECACHE_URLS or shell-v3", () => {
    expect(VOICE_CACHE_NAME).toBe("posematch-voice-v1");
    expect(LOGIC_VOICE_CACHE_NAME).toBe("posematch-voice-v1");
    expect(SHELL_CACHE_NAME).toBe("posematch-shell-v6");
    expect(ACTIVE_CACHE_NAMES).toContain("posematch-voice-v1");
    expect(
      getObsoleteCacheNames([...ACTIVE_CACHE_NAMES, "posematch-voice-v0", "foreign-v1"])
    ).toEqual(["posematch-voice-v0"]);
    expect(PRECACHE_URLS.some((u) => /\.(mp3|ogg)$/i.test(u))).toBe(false);
  });

  it("accepts root, relative and GitHub Pages subpath voice clips and blocks all traversal variants", () => {
    for (const valid of [
      "/assets/voice/ru/hold.mp3",
      "./assets/voice/ru/voice_prime.mp3",
      "/Posematch/assets/voice/ru/left_shoulder_back.mp3",
      "https://u.github.io/Posematch/assets/voice/en/t3.ogg?v=1"
    ]) {
      expect(isVoicePackAudioPath(valid)).toBe(true);
    }

    for (const unsafe of [
      "",
      "/assets/voice/ru/../secret.mp3",
      "/assets/voice/../shell.js",
      "/assets/voice/ru/%2e%2e/a.mp3",
      "/assets/voice/ru/%252e/a.mp3",
      "/assets/voice/ru%2fhold.mp3",
      "/assets/voice/ru\\hold.mp3",
      "//evil.com/assets/voice/ru/hold.mp3",
      "/a/b/assets/voice/ru/hold.mp3",
      "/assets/voice/ru/hold.svg",
      "/assets/voice/fr/hold.mp3",
      "/assets/voice/ru/bad-dash.mp3"
    ]) {
      expect(isVoicePackAudioPath(unsafe)).toBe(false);
    }

    expect(
      classifyFetchRequest({
        method: "GET",
        url: "https://u.github.io/Posematch/assets/voice/ru/hold.mp3",
        appOrigin
      })
    ).toEqual({ strategy: "cache-first", cacheName: "posematch-voice-v1" });

    for (const badReq of [
      { method: "POST", url: "https://u.github.io/Posematch/assets/voice/ru/hold.mp3" },
      { method: "GET", url: "https://evil.example/assets/voice/ru/hold.mp3" },
      { method: "GET", url: "https://u.github.io/Posematch/assets/voice/ru/../hold.mp3" },
      { method: "GET", url: "https://u.github.io/assets/voice/ru/%252e/hold.mp3" },
      { method: "GET", url: "https://u.github.io/foo/../assets/voice/ru/hold.mp3" }
    ]) {
      expect(classifyFetchRequest({ ...badReq, appOrigin })).toEqual({
        strategy: "bypass",
        cacheName: null
      });
    }
  });

  it("parses RFC 9110 byte ranges accurately and returns null on unsatisfiable ranges", () => {
    expect(parseByteRangeHeader("bytes=0-1", 10)).toEqual({ start: 0, end: 1 });
    expect(parseByteRangeHeader("bytes=0-", 10)).toEqual({ start: 0, end: 9 });
    expect(parseByteRangeHeader("bytes=4-999", 10)).toEqual({ start: 4, end: 9 });
    expect(parseByteRangeHeader("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseByteRangeHeader("bytes=-50", 10)).toEqual({ start: 0, end: 9 });

    for (const bad of [
      "",
      "items=0-1",
      "bytes=-",
      "bytes=-0",
      "bytes=6-2",
      "bytes=10-12",
      "bytes=0-1, 3-4"
    ]) {
      expect(parseByteRangeHeader(bad, 10)).toBeNull();
    }
    expect(parseByteRangeHeader("bytes=0-1", 0)).toBeNull();
  });
});

describe("[1.6] sw.js handleVoiceCacheFirst: 200 OK full caching + 206 Partial Content / 416 Range", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("caches clean 200 OK on Range: bytes=0-1 miss, serves offline 206 slices, and returns 416 on invalid range", async () => {
    const mockCaches = createMockCacheStorage();
    /** @type {Record<string, (ev: any) => void>} */
    const swListeners = {};
    const sampleBytes = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    /** @type {Request[]} */
    const seenNetworkReqs = [];

    const fetchMock = vi.fn(async (/** @type {Request | string} */ input) => {
      const req = typeof input === "string" ? new Request(input) : input;
      seenNetworkReqs.push(req);
      if (req.url.endsWith("/missing.mp3")) {
        const res404 = new Response("not found", { status: 404 });
        Object.defineProperty(res404, "type", { value: "basic" });
        return res404;
      }
      return createBasicAudioResponse(sampleBytes);
    });

    vi.stubGlobal("caches", mockCaches);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("self", {
      location: { origin: "https://u.github.io", href: "https://u.github.io/Posematch/sw.js" },
      registration: { scope: "https://u.github.io/Posematch/" },
      addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => {
        swListeners[type] = fn;
      },
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() }
    });

    vi.resetModules();
    const swSpec = "../sw.js";
    await import(swSpec);

    /**
     * @param {string} url
     * @param {Record<string, string>} [headers]
     * @returns {Promise<Response>}
     */
    const dispatchSwFetch = async (url, headers = {}) => {
      /** @type {{ promise: Promise<Response> | null }} */
      const box = { promise: null };
      swListeners.fetch({
        request: new Request(url, { method: "GET", headers }),
        respondWith: (/** @type {Promise<Response>} */ p) => {
          box.promise = p;
        }
      });
      if (!box.promise) throw new Error("Expected SW respondWith()");
      return await box.promise;
    };

    const clipUrl = "https://u.github.io/Posematch/assets/voice/ru/hold.mp3";

    // 1. Safari probe Range: bytes=0-1 on cold cache -> clean non-Range network fetch + cached 200 + 206 slice
    const r206First = await dispatchSwFetch(clipUrl, { Range: "bytes=0-1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seenNetworkReqs[0].headers.get("range")).toBeNull();
    expect(r206First.status).toBe(206);
    expect(r206First.headers.get("content-range")).toBe("bytes 0-1/10");
    expect(r206First.headers.get("accept-ranges")).toBe("bytes");
    expect(r206First.headers.get("content-length")).toBe("2");
    expect(r206First.headers.get("content-type")).toBe("audio/mpeg");
    expect([...new Uint8Array(await r206First.arrayBuffer())]).toEqual([10, 20]);

    const voiceBucket = mockCaches.stores.get(VOICE_CACHE_NAME);
    expect(voiceBucket?.get(clipUrl)?.status).toBe(200);

    // 2. Subsequent offline Range: bytes=2-5 and full GET hit cache with 0 network fetches
    const r206Second = await dispatchSwFetch(clipUrl, { Range: "bytes=2-5" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r206Second.status).toBe(206);
    expect(r206Second.headers.get("content-range")).toBe("bytes 2-5/10");
    expect([...new Uint8Array(await r206Second.arrayBuffer())]).toEqual([30, 40, 50, 60]);

    const r200Full = await dispatchSwFetch(clipUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r200Full.status).toBe(200);
    expect([...new Uint8Array(await r200Full.arrayBuffer())]).toEqual([...sampleBytes]);

    // 3. Invalid Range headers return 416 Range Not Satisfiable
    for (const badRange of ["bytes=20-30", "bytes=7-2", "bytes=invalid"]) {
      const r416 = await dispatchSwFetch(clipUrl, { Range: badRange });
      expect(r416.status).toBe(416);
      expect(r416.headers.get("content-range")).toBe("bytes */10");
      expect(r416.headers.get("accept-ranges")).toBe("bytes");
    }

    // 4. Missing 404 MP3 is not cached and returns 404 directly even with Range
    const missUrl = "https://u.github.io/Posematch/assets/voice/ru/missing.mp3";
    const r404 = await dispatchSwFetch(missUrl, { Range: "bytes=0-1" });
    expect(r404.status).toBe(404);
    expect(voiceBucket?.has(missUrl)).toBe(false);
  });
});
