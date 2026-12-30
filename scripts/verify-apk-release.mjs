/**
 * Детерминированный аудитор подписанного Android Release APK (0 внешних npm-зависимостей):
 * 1) вес <= 45 МБ; 2) 0 .wasm и 0 heavy.task; 3) ELF64 PT_LOAD p_align >= 16384 (с проверкой границ таблицы);
 * 4) 0 storage/media-разрешений и 0 datatransport в AndroidManifest; 5) полные DEX-дескрипторы всех 7 плагинов после R8;
 * 6) подпись apksigner (ровно 1 подписант) и обязательная сверка SHA-256 отпечатка сертификата.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";

const MAX_APK_MB = 45;
const MIN_ELF_ALIGN = 16384;
const CERT_SHA256_RE = /^[0-9a-f]{64}$/i;

export const REQUIRED_DEX_PLUGINS = Object.freeze([
  "Lapp/pozy/posematch/PozyNativeCameraPlugin;",
  "Lapp/pozy/posematch/PozyNativeVisionPlugin;",
  "Lapp/pozy/posematch/PozyNativeMediaPlugin;",
  "Lapp/pozy/posematch/PozyShareIntentPlugin;",
  "Lcom/capacitorjs/plugins/app/AppPlugin;",
  "Lcom/capacitorjs/plugins/haptics/HapticsPlugin;",
  "Lcom/capacitorjs/plugins/share/SharePlugin;"
]);

export const REQUIRED_DEX_RUNTIME_CLASSES = Object.freeze([
  "Lcom/google/common/flogger/FluentLogger;",
  "Lcom/google/common/flogger/AbstractLogger;",
  "Lcom/google/protobuf/GeneratedMessageLite;"
]);

export const FORBIDDEN_PERMS = Object.freeze([
  "READ_EXTERNAL_STORAGE",
  "WRITE_EXTERNAL_STORAGE",
  "MANAGE_EXTERNAL_STORAGE",
  "READ_MEDIA_IMAGES",
  "READ_MEDIA_VIDEO",
  "READ_MEDIA_AUDIO",
  "READ_MEDIA_VISUAL_USER_SELECTED"
]);

/** @param {Buffer} zipBuf */
function listZipEntries(zipBuf) {
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Invalid ZIP/APK: EOCD not found");
  const total = zipBuf.readUInt16LE(eocd + 10);
  let pos = zipBuf.readUInt32LE(eocd + 16);
  /** @type {Array<{ name: string, method: number, compSize: number, uncompSize: number, localOff: number }>} */
  const entries = [];
  for (let i = 0; i < total; i += 1) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) throw new Error("Invalid ZIP central directory");
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const uncompSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOff = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf.toString("utf8", pos + 46, pos + 46 + nameLen);
    entries.push({ name, method, compSize, uncompSize, localOff });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** @param {Buffer} zipBuf @param {{ method: number, compSize: number, localOff: number }} ent */
function readZipEntryBuffer(zipBuf, ent) {
  const off = ent.localOff;
  if (zipBuf.readUInt32LE(off) !== 0x04034b50) throw new Error("Invalid ZIP local header");
  const nameLen = zipBuf.readUInt16LE(off + 26);
  const extraLen = zipBuf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const raw = zipBuf.subarray(dataStart, dataStart + ent.compSize);
  if (ent.method === 0) return raw;
  if (ent.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`Unsupported ZIP compression method: ${ent.method}`);
}

/** @param {Buffer} elfBuf @param {string} name @param {string[]} violations */
export function checkElf16KbAlignment(elfBuf, name, violations) {
  if (elfBuf.length < 64 || elfBuf[0] !== 0x7f || elfBuf.toString("ascii", 1, 4) !== "ELF") {
    violations.push(`Invalid ELF header: ${name}`);
    return;
  }
  if (elfBuf[4] !== 2 || elfBuf[5] !== 1) {
    violations.push(`Expected 64-bit little-endian ELF for arm64-v8a: ${name}`);
    return;
  }
  const ePhoff = Number(elfBuf.readBigUInt64LE(32));
  const ePhentsize = elfBuf.readUInt16LE(54);
  const ePhnum = elfBuf.readUInt16LE(56);
  const tableEnd = ePhoff + ePhnum * ePhentsize;
  if (ePhentsize < 56 || ePhnum === 0 || !Number.isSafeInteger(tableEnd) || tableEnd > elfBuf.length) {
    violations.push(
      `Truncated or invalid ELF program header table (phoff=${ePhoff}, phentsize=${ePhentsize}, phnum=${ePhnum}, len=${elfBuf.length}) in ${name}`
    );
    return;
  }
  let loadCount = 0;
  for (let i = 0; i < ePhnum; i += 1) {
    const ph = ePhoff + i * ePhentsize;
    const pType = elfBuf.readUInt32LE(ph);
    if (pType === 1) {
      loadCount += 1;
      const pAlign = Number(elfBuf.readBigUInt64LE(ph + 48));
      if (pAlign < MIN_ELF_ALIGN) {
        violations.push(`ELF PT_LOAD p_align=${pAlign} < ${MIN_ELF_ALIGN} in ${name}`);
      }
    }
  }
  if (loadCount === 0) violations.push(`No PT_LOAD segments found in ${name}`);
}

/** @param {Buffer} dexBuf @param {Set<string>} foundPlugins */
export function scanDexClassDefs(dexBuf, foundPlugins) {
  if (dexBuf.length < 112 || dexBuf.toString("ascii", 0, 4) !== "dex\n") {
    throw new Error("Invalid DEX magic header");
  }
  const strCount = dexBuf.readUInt32LE(56);
  const strOff = dexBuf.readUInt32LE(60);
  const typeCount = dexBuf.readUInt32LE(64);
  const typeOff = dexBuf.readUInt32LE(68);
  const classCount = dexBuf.readUInt32LE(96);
  const classOff = dexBuf.readUInt32LE(100);
  for (let i = 0; i < classCount; i += 1) {
    const classIdx = dexBuf.readUInt32LE(classOff + i * 32);
    if (classIdx >= typeCount) continue;
    const descIdx = dexBuf.readUInt32LE(typeOff + classIdx * 4);
    if (descIdx >= strCount) continue;
    let p = dexBuf.readUInt32LE(strOff + descIdx * 4);
    while (p < dexBuf.length && (dexBuf[p] & 0x80) !== 0) p += 1;
    p += 1;
    const end = dexBuf.indexOf(0, p);
    if (end <= p) continue;
    const desc = dexBuf.toString("utf8", p, end);
    if (REQUIRED_DEX_PLUGINS.includes(desc) || REQUIRED_DEX_RUNTIME_CLASSES.includes(desc)) {
      foundPlugins.add(desc);
    }
  }
}

/**
 * Проверяет вывод `apksigner verify --verbose --print-certs`: ровно 1 подписант и обязательный эталон SHA-256.
 * @param {string} sigOut
 * @param {string} expectedCertSha
 * @param {string[]} violations
 * @returns {string}
 */
export function verifyApksignerOutput(sigOut, expectedCertSha, violations) {
  const expected = String(expectedCertSha || "").trim().toLowerCase();
  if (!CERT_SHA256_RE.test(expected)) {
    violations.push(
      "Missing or invalid expected certificate SHA-256 (pass arg2 or POZY_EXPECTED_CERT_SHA256)"
    );
  }
  const signersMatch = /Number of signers:\s*(\d+)/i.exec(sigOut);
  const signerCount = signersMatch ? Number(signersMatch[1]) : 0;
  if (signerCount !== 1) {
    violations.push(`Expected exactly 1 APK signer, got ${signerCount}`);
  }
  const digests = [...sigOut.matchAll(/certificate SHA-256 digest:\s*([0-9a-f]{64})/gi)].map((m) =>
    m[1].toLowerCase()
  );
  if (digests.length !== 1) {
    violations.push(`Expected exactly 1 signing certificate SHA-256 digest, found ${digests.length}`);
    return "";
  }
  if (CERT_SHA256_RE.test(expected) && digests[0] !== expected) {
    violations.push(`Certificate SHA-256 mismatch: ${digests[0]} != ${expected}`);
  }
  return digests[0];
}

/** @param {string} toolName */
function resolveBuildTool(toolName) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || "C:\\Android\\Sdk";
  const btRoot = path.join(sdk, "build-tools");
  const ver = fs.existsSync(path.join(btRoot, "36.0.0"))
    ? "36.0.0"
    : fs.readdirSync(btRoot).sort().reverse()[0];
  return path.join(btRoot, ver, toolName);
}

/** @param {string} apkPath @param {string} expectedCertSha */
function verifyApk(apkPath, expectedCertSha) {
  const violations = [];
  const stat = fs.statSync(apkPath);
  const sizeMb = stat.size / (1024 * 1024);
  if (sizeMb > MAX_APK_MB) {
    violations.push(`APK size ${sizeMb.toFixed(2)} MB exceeds ${MAX_APK_MB} MB budget`);
  }

  const zipBuf = fs.readFileSync(apkPath);
  const entries = listZipEntries(zipBuf);
  let soCount = 0;
  let hasLite = false;
  let hasFace = false;
  /** @type {Array<{ name: string, method: number, compSize: number, uncompSize: number, localOff: number }>} */
  const dexEntries = [];

  for (const ent of entries) {
    const low = ent.name.toLowerCase();
    if (low.endsWith(".wasm")) violations.push(`Forbidden WASM bundled: ${ent.name}`);
    if (low.includes("pose_landmarker_heavy.task")) {
      violations.push(`Forbidden heavy model bundled: ${ent.name}`);
    }
    if (low === "assets/models/pose_landmarker_lite.task") {
      hasLite = true;
      if (ent.method !== 0) violations.push("pose_landmarker_lite.task must be STORED (noCompress)");
    }
    if (low === "assets/models/face_landmarker.task") {
      hasFace = true;
      if (ent.method !== 0) violations.push("face_landmarker.task must be STORED (noCompress)");
    }
    if (low.startsWith("lib/") && low.endsWith(".so")) {
      soCount += 1;
      if (ent.method !== 0) violations.push(`Native lib must be uncompressed for 16KB mmap: ${ent.name}`);
      checkElf16KbAlignment(readZipEntryBuffer(zipBuf, ent), ent.name, violations);
    }
    if (/^classes\d*\.dex$/i.test(ent.name)) dexEntries.push(ent);
  }
  if (!hasLite || !hasFace) violations.push("Missing required MediaPipe .task models in APK");
  if (soCount === 0) violations.push("No native .so libraries found in APK");

  const aapt2 = resolveBuildTool(process.platform === "win32" ? "aapt2.exe" : "aapt2");
  const manifestDump = execFileSync(aapt2, ["dump", "xmltree", apkPath, "--file", "AndroidManifest.xml"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024
  });
  for (const perm of FORBIDDEN_PERMS) {
    if (manifestDump.includes(perm)) violations.push(`Forbidden storage/media permission in manifest: ${perm}`);
  }
  if (manifestDump.includes("com.google.android.datatransport")) {
    violations.push("Forbidden datatransport telemetry service found in merged manifest");
  }

  const foundPlugins = new Set();
  for (const dex of dexEntries) {
    scanDexClassDefs(readZipEntryBuffer(zipBuf, dex), foundPlugins);
  }
  for (const desc of REQUIRED_DEX_PLUGINS) {
    if (!foundPlugins.has(desc)) violations.push(`R8 stripped or missing Capacitor plugin in DEX: ${desc}`);
  }
  for (const desc of REQUIRED_DEX_RUNTIME_CLASSES) {
    if (!foundPlugins.has(desc)) {
      violations.push(`R8 stripped or obfuscated MediaPipe runtime class in DEX: ${desc}`);
    }
  }

  const apksigner = resolveBuildTool(process.platform === "win32" ? "apksigner.bat" : "apksigner");
  const sigOut = execFileSync(
    process.platform === "win32" ? "cmd.exe" : apksigner,
    process.platform === "win32"
      ? ["/c", apksigner, "verify", "--verbose", "--print-certs", apkPath]
      : ["verify", "--verbose", "--print-certs", apkPath],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }
  );
  const certSha = verifyApksignerOutput(sigOut, expectedCertSha, violations);

  if (violations.length > 0) {
    console.error(`[verify-apk-release] FAIL (${violations.length} violations):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `[verify-apk-release] PASS (size=${sizeMb.toFixed(2)} MB <= ${MAX_APK_MB} MB, elf16KB=${soCount}/${soCount} .so, dexClasses=${foundPlugins.size}/${REQUIRED_DEX_PLUGINS.length + REQUIRED_DEX_RUNTIME_CLASSES.length}, certSha256=${certSha.slice(0, 16)}...)`
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const apkArg = process.argv[2];
  const expectedCert = process.argv[3] || process.env.POZY_EXPECTED_CERT_SHA256 || "";
  if (!apkArg || !expectedCert.trim()) {
    console.error("Usage: node scripts/verify-apk-release.mjs <path-to-release.apk> <expectedCertSha256>");
    process.exitCode = 1;
  } else {
    verifyApk(path.resolve(apkArg), expectedCert.trim());
  }
}
