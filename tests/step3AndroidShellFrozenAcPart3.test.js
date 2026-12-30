import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkNetworkEgress } from "../scripts/guardrails-egress.mjs";
import { normalizeNativeShareIntentBatch } from "../src/core/nativePlatformLogic.js";
import { setCapacitorGlobalForTest } from "../src/services/capacitorRuntime.js";
import { importOptional } from "./wave2AuditTestHelpers.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** @param {string} dir @returns {string[]} */
function listJsFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listJsFiles(full));
    else if (ent.isFile() && ent.name.endsWith(".js")) out.push(full);
  }
  return out;
}

afterEach(() => {
  setCapacitorGlobalForTest(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Step 3 Android Capacitor Shell — Frozen Acceptance Cases (AC-615..AC-618)", () => {
  it("AC-615: normalizeNativeShareIntentBatch caps at 4 valid photos and rejects SVG, >20MB, traversal, and empty input", () => {
    const res = normalizeNativeShareIntentBatch({
      batchId: "batch_1",
      items: [
        { path: "pozy_share_inbox/batch_1/1.jpg", mime: "image/jpeg", size: 500, name: "1.jpg" },
        { path: "pozy_share_inbox/batch_1/2.png", mime: "image/png", size: 600, name: "2.png" },
        {
          path: "pozy_share_inbox/batch_1/bad.svg",
          mime: "image/svg+xml",
          size: 300,
          name: "bad.svg"
        },
        { path: "../escape.jpg", mime: "image/jpeg", size: 300, name: "e.jpg" },
        {
          path: "pozy_share_inbox/batch_1/big.jpg",
          mime: "image/jpeg",
          size: 25 * 1024 * 1024,
          name: "big.jpg"
        },
        { path: "pozy_share_inbox/batch_1/3.webp", mime: "image/webp", size: 700, name: "3.webp" },
        { path: "pozy_share_inbox/batch_1/4.jpg", mime: "image/jpeg", size: 800, name: "4.jpg" },
        { path: "pozy_share_inbox/batch_1/5.jpg", mime: "image/jpeg", size: 900, name: "5.jpg" }
      ]
    });
    expect(res.items).toHaveLength(4);
    expect(res.rejectedReason).toBe("mime");
    expect(normalizeNativeShareIntentBatch(null)).toEqual({
      batchId: "",
      items: [],
      rejectedReason: null
    });
    expect(
      normalizeNativeShareIntentBatch({
        batchId: "b2",
        items: [
          {
            path: "pozy_share_inbox/b2/huge.jpg",
            mime: "image/jpeg",
            size: 21 * 1024 * 1024,
            name: "h.jpg"
          }
        ]
      }).rejectedReason
    ).toBe("size");
  });

  it("AC-616: resolveNativeColdStartEntry handles launch URL, shared photos, and late post-timeout delivery with clearBatch", async () => {
    const mod = await importOptional("../src/services/nativeEntryService.js");
    expect(mod?.resolveNativeColdStartEntry).toBeTypeOf("function");

    const clearBatch = vi.fn(async () => ({ cleared: true }));
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          getLaunchUrl: vi.fn(async () => ({
            url: "https://darkmiso2-png.github.io/Posematch/#idea=sig-01"
          }))
        },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => ({
            batchId: "",
            items: [],
            rejectedReason: null
          })),
          clearBatch
        }
      }
    });
    const rUrl = await mod.resolveNativeColdStartEntry({ timeoutMs: 200 });
    expect(rUrl.hasEntry).toBe(true);
    expect(rUrl.launchUrl).toContain("#idea=sig-01");
    expect(rUrl.timedOut).toBe(false);

    const b64 = Buffer.from("jpegbytes").toString("base64");
    const batch2 = {
      batchId: "b2",
      items: [
        { path: "pozy_share_inbox/b2/f1.jpg", mime: "image/jpeg", size: 9, name: "f1.jpg" },
        { path: "pozy_share_inbox/b2/f2.jpg", mime: "image/jpeg", size: 9, name: "f2.jpg" }
      ],
      rejectedReason: null
    };
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: { getLaunchUrl: vi.fn(async () => undefined) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(async () => batch2),
          readSharedPhotoBase64: vi.fn(async () => ({ base64: b64, mime: "image/jpeg", size: 9 })),
          clearBatch
        }
      }
    });
    const rPhotos = await mod.resolveNativeColdStartEntry({ timeoutMs: 200 });
    expect(rPhotos.hasEntry).toBe(true);
    expect(rPhotos.sharedPhotos?.files).toHaveLength(2);
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "b2" });

    clearBatch.mockClear();
    /** @type {(v: any) => void} */
    let resolveLate = () => {};
    const latePromise = new Promise((res) => (resolveLate = res));
    const onLateEntry = vi.fn();
    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: { getLaunchUrl: vi.fn(async () => undefined) },
        PozyShareIntent: {
          consumePendingSharedPhotos: vi.fn(() => latePromise),
          readSharedPhotoBase64: vi.fn(async () => ({ base64: b64, mime: "image/jpeg", size: 9 })),
          clearBatch
        }
      }
    });
    const rTimed = await mod.resolveNativeColdStartEntry({ timeoutMs: 25, onLateEntry });
    expect(rTimed.hasEntry).toBe(false);
    expect(rTimed.timedOut).toBe(true);

    resolveLate({ ...batch2, batchId: "b-late" });
    await new Promise((r) => setTimeout(r, 30));
    expect(onLateEntry).toHaveBeenCalledTimes(1);
    expect(onLateEntry.mock.calls[0][0].sharedPhotos.files).toHaveLength(2);
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "b-late" });
  });

  it("AC-617: installNativeEntryListeners closes overlays on valid deep link, ignores noise, and enforces monotonic entrySeq", async () => {
    const mod = await importOptional("../src/services/nativeEntryService.js");
    expect(mod?.installNativeEntryListeners).toBeTypeOf("function");

    /** @type {Record<string, (ev: any) => void>} */
    const appListeners = {};
    /** @type {Record<string, (ev: any) => void>} */
    const shareListeners = {};
    const clearBatch = vi.fn(async () => ({ cleared: true }));
    const b64 = Buffer.from("img").toString("base64");
    /** @type {(v: any) => void} */
    let resolveSlowRead = () => {};
    let consumeCount = 0;

    setCapacitorGlobalForTest({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        App: {
          addListener: vi.fn(async (ev, cb) => {
            appListeners[ev] = cb;
            return { remove: vi.fn() };
          })
        },
        PozyShareIntent: {
          addListener: vi.fn(async (ev, cb) => {
            shareListeners[ev] = cb;
            return { remove: vi.fn() };
          }),
          consumePendingSharedPhotos: vi.fn(async () => {
            consumeCount += 1;
            const id = consumeCount === 1 ? "slow" : "fast";
            return {
              batchId: id,
              items: [
                {
                  path: `pozy_share_inbox/${id}/1.jpg`,
                  mime: "image/jpeg",
                  size: 3,
                  name: `${id}.jpg`
                }
              ],
              rejectedReason: null
            };
          }),
          readSharedPhotoBase64: vi.fn(({ path }) =>
            path.includes("slow")
              ? new Promise((res) => (resolveSlowRead = res))
              : Promise.resolve({ base64: b64, mime: "image/jpeg", size: 3 })
          ),
          clearBatch
        }
      }
    });

    const onBeforeDeliver = vi.fn();
    const onDeepLinkUrl = vi.fn();
    const onSharedPhotos = vi.fn();
    const cleanup = mod.installNativeEntryListeners({
      onBeforeDeliver,
      onDeepLinkUrl,
      onSharedPhotos
    });
    await new Promise((r) => setTimeout(r, 10));

    appListeners.appUrlOpen?.({ url: "https://example.com/unrelated" });
    expect(onBeforeDeliver).not.toHaveBeenCalled();
    expect(onDeepLinkUrl).not.toHaveBeenCalled();

    appListeners.appUrlOpen?.({ url: "https://darkmiso2-png.github.io/Posematch/#idea=sig-01" });
    expect(onBeforeDeliver).toHaveBeenCalledTimes(1);
    expect(onDeepLinkUrl).toHaveBeenCalledWith(
      "https://darkmiso2-png.github.io/Posematch/#idea=sig-01"
    );

    shareListeners.shareIntentReceived?.({});
    await new Promise((r) => setTimeout(r, 10));
    shareListeners.shareIntentReceived?.({});
    await new Promise((r) => setTimeout(r, 20));
    resolveSlowRead({ base64: b64, mime: "image/jpeg", size: 3 });
    await new Promise((r) => setTimeout(r, 20));

    expect(onSharedPhotos).toHaveBeenCalledTimes(1);
    expect(onSharedPhotos.mock.calls[0][0].files[0].name).toBe("fast.jpg");
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "slow" });
    expect(clearBatch).toHaveBeenCalledWith({ batchId: "fast" });
    cleanup();
  });

  it("AC-618: stageCapacitorWww stages runtime-only assets into os.tmpdir() and src/ has 0 @capacitor/ or fetch()", async () => {
    const mod = await importOptional("../scripts/build-capacitor-www.mjs");
    expect(mod?.stageCapacitorWww).toBeTypeOf("function");

    const tmpOut = mkdtempSync(join(tmpdir(), "pozy-cap-www-"));
    try {
      const report = mod.stageCapacitorWww({ rootDir: ROOT, outDir: tmpOut });
      expect(report.ok).toBe(true);
      for (const req of [
        "index.html",
        "manifest.webmanifest",
        "src/main.js",
        "styles/tokens.css",
        "icons/icon-192.png",
        "assets/images/pose-stand-straight.webp",
        "assets/voice/ru/hold.mp3"
      ]) {
        expect(existsSync(join(tmpOut, req)), req).toBe(true);
      }
      for (const banned of [
        "tests",
        "scripts",
        "e2e",
        ".agents",
        "sw.js",
        "package.json",
        "README.md"
      ]) {
        expect(existsSync(join(tmpOut, banned)), banned).toBe(false);
      }
    } finally {
      rmSync(tmpOut, { recursive: true, force: true });
    }

    expect(checkNetworkEgress(ROOT).violations).toEqual([]);
    for (const file of listJsFiles(join(ROOT, "src"))) {
      const src = readFileSync(file, "utf8");
      expect(/['"]@capacitor\//.test(src), file).toBe(false);
    }
  });
});
