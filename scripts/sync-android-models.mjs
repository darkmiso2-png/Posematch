/**
 * Детерминированная синхронизация и SHA-256 аудит встроенных `.task` моделей MediaPipe для Android APK.
 * В APK упаковываются строго `pose_landmarker_lite.task` и `face_landmarker.task`.
 * Тяжёлая модель `pose_landmarker_heavy.task` (30.66 МБ) запрещена в `assets/models/` и докачивается on-demand.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ASSETS_SUBDIR = path.join("android", "app", "src", "main", "assets", "models");
const MAX_DOWNLOAD_BYTES = 40_000_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * Единый реестр моделей MediaPipe Tasks Vision и их проверенных SHA-256.
 * @type {readonly {
 *   filename: string,
 *   bundled: boolean,
 *   bytes: number,
 *   sha256: string,
 *   url: string
 * }[]}
 */
export const ANDROID_MODEL_MANIFEST = Object.freeze([
  Object.freeze({
    filename: "pose_landmarker_lite.task",
    bundled: true,
    bytes: 5_777_746,
    sha256: "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"
  }),
  Object.freeze({
    filename: "face_landmarker.task",
    bundled: true,
    bytes: 3_758_596,
    sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    url: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
  }),
  Object.freeze({
    filename: "pose_landmarker_heavy.task",
    bundled: false,
    bytes: 30_664_242,
    sha256: "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
    url: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task"
  })
]);

/** @param {string} filePath @returns {string} */
export function computeFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

/**
 * Проверяет `android/app/src/main/assets/models/`: наличие + SHA-256 `lite` и `face`,
 * отсутствие `heavy` и любых неожиданных `.task` файлов.
 * @param {string} modelsDir
 * @param {typeof ANDROID_MODEL_MANIFEST} [manifest]
 * @returns {{ ok: boolean, verified: string[], violations: string[] }}
 */
export function checkAndroidModelsDir(modelsDir, manifest = ANDROID_MODEL_MANIFEST) {
  /** @type {string[]} */
  const verified = [];
  /** @type {string[]} */
  const violations = [];
  if (!fs.existsSync(modelsDir)) {
    return { ok: false, verified, violations: [`Models directory missing: ${modelsDir}`] };
  }
  const bundled = manifest.filter((m) => m.bundled);
  const bundledNames = new Set(bundled.map((m) => m.filename));
  const forbiddenNames = new Set(manifest.filter((m) => !m.bundled).map((m) => m.filename));

  for (const entry of fs.readdirSync(modelsDir)) {
    if (forbiddenNames.has(entry)) {
      violations.push(`Forbidden on-demand model found in APK assets: ${entry}`);
    } else if (!bundledNames.has(entry)) {
      violations.push(`Unexpected file found in APK models directory: ${entry}`);
    }
  }
  for (const item of bundled) {
    const target = path.join(modelsDir, item.filename);
    if (!fs.existsSync(target)) {
      violations.push(`Missing bundled model: ${item.filename}`);
      continue;
    }
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size !== item.bytes) {
      violations.push(
        `Unexpected byte size for ${item.filename}: ${stat.size} (expected ${item.bytes})`
      );
      continue;
    }
    const actualSha = computeFileSha256(target);
    if (actualSha !== item.sha256) {
      violations.push(
        `SHA-256 mismatch for ${item.filename}: ${actualSha} (expected ${item.sha256})`
      );
      continue;
    }
    verified.push(item.filename);
  }
  return { ok: violations.length === 0, verified, violations };
}

/** @param {string} rawUrl */
function assertAllowedModelUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (
    parsed.protocol !== "https:" ||
    parsed.host !== "storage.googleapis.com" ||
    !parsed.pathname.startsWith("/mediapipe-models/")
  ) {
    throw new Error(`Blocked model URL: ${parsed.href}`);
  }
  return parsed.href;
}

/**
 * Скачивает один `.task` файл по HTTPS с проверкой каждого редиректа, потокового лимита и SHA-256.
 * @param {{ filename: string, url: string, bytes: number, sha256: string }} item
 * @param {string} destPath
 */
async function downloadVerifiedModel(item, destPath) {
  let currentUrl = assertAllowedModelUrl(item.url);
  let res = null;
  for (let hop = 0; hop <= 3; hop += 1) {
    res = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    });
    if (res.status >= 300 && res.status < 400) {
      if (hop >= 3) throw new Error(`Too many redirects downloading ${item.filename}`);
      const loc = res.headers.get("location");
      if (!loc) throw new Error(`Missing redirect location for ${item.filename}`);
      currentUrl = assertAllowedModelUrl(new URL(loc, currentUrl).href);
      continue;
    }
    break;
  }
  if (!res || !res.ok) throw new Error(`HTTP ${res?.status ?? 0} downloading ${item.filename}`);
  const declared = Number(res.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Download too large for ${item.filename}: ${declared}`);
  }
  const chunks = [];
  let total = 0;
  const reader = res.body?.getReader?.();
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_DOWNLOAD_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error(`Stream exceeded max bytes for ${item.filename}: ${total}`);
      }
      chunks.push(Buffer.from(value));
    }
  } else {
    const rawBuf = Buffer.from(await res.arrayBuffer());
    total = rawBuf.length;
    chunks.push(rawBuf);
  }
  const buf = Buffer.concat(chunks, total);
  if (buf.length > MAX_DOWNLOAD_BYTES || buf.length !== item.bytes) {
    throw new Error(`Invalid download size for ${item.filename}: ${buf.length}`);
  }
  const actualSha = crypto.createHash("sha256").update(buf).digest("hex");
  if (actualSha !== item.sha256) {
    throw new Error(`SHA-256 mismatch for ${item.filename}: ${actualSha}`);
  }
  const tmpPath = `${destPath}.part`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, destPath);
}

/**
 * Синхронизирует встроенные `.task` модели в `modelsDir` (из локального кэша или официального Google Storage).
 * @param {{ rootDir?: string, modelsDir?: string, cacheDirs?: string[] }} [options]
 */
export async function syncAndroidModels(options = {}) {
  const rootDir = options.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const modelsDir = options.modelsDir || path.join(rootDir, DEFAULT_ASSETS_SUBDIR);
  const envCache = process.env.POZY_MODEL_CACHE_DIR?.trim();
  const cacheDirs = options.cacheDirs || (envCache ? [envCache] : []);
  fs.mkdirSync(modelsDir, { recursive: true });

  for (const item of ANDROID_MODEL_MANIFEST) {
    const destPath = path.join(modelsDir, item.filename);
    if (!item.bundled) {
      if (fs.existsSync(destPath)) fs.rmSync(destPath, { force: true });
      continue;
    }
    if (fs.existsSync(destPath) && computeFileSha256(destPath) === item.sha256) continue;

    let copied = false;
    for (const dir of cacheDirs) {
      const candidate = path.join(dir, item.filename);
      if (fs.existsSync(candidate) && computeFileSha256(candidate) === item.sha256) {
        fs.copyFileSync(candidate, destPath);
        copied = true;
        break;
      }
    }
    if (!copied) await downloadVerifiedModel(item, destPath);
  }
  return checkAndroidModelsDir(modelsDir);
}

/** @param {string} p */
const normPath = (p) =>
  process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p);

if (process.argv[1] && normPath(process.argv[1]) === normPath(fileURLToPath(import.meta.url))) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const modelsDir = path.join(rootDir, DEFAULT_ASSETS_SUBDIR);
  const checkOnly = process.argv.includes("--check");
  const result = checkOnly
    ? checkAndroidModelsDir(modelsDir)
    : await syncAndroidModels({ rootDir, modelsDir });
  if (result.ok) {
    console.log(`[sync-android-models] PASS (${result.verified.join(", ")})`);
  } else {
    console.error("[sync-android-models] FAIL:");
    for (const v of result.violations) console.error(`  - ${v}`);
    process.exitCode = 1;
  }
}
