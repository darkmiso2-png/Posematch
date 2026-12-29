/**
 * Инкрементальный dev-генератор офлайн-аудиопака `[1.6]` через SaluteSpeech («Наталья» `Nec_24000`).
 * Поддерживает ключи GigaPlatform AI Studio (`aisk_...`) и классический SaluteSpeech OAuth (`Basic`).
 * Ключ читается строго из `process.env.SALUTESPEECH_AUTH_KEY` (0 секретов в коде, ошибках и логах).
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VOICE_PACK_RU_HINTS } from "../src/core/voicePackManifest.js";
import {
  VOICE_PASSPORT,
  buildFfmpegVoiceFilter,
  computeMissingVoiceClipIds,
  normalizeAndValidateSaluteAuthKey,
  redactCliSecrets,
  resolveSynthesisText,
  rewriteManifestAvailableIds,
  validateSaluteScope
} from "./voice-pack-passport.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, "..");
const SALUTE_OAUTH_URL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const SALUTE_SYNTH_URL = "https://smartspeech.sber.ru/rest/v1/text:synthesize";
const AISTUDIO_SYNTH_URL = "https://api.aistudio.giga.chat/v1/audio/speech";
const [HTTP_TIMEOUT_MS, FFMPEG_TIMEOUT_MS, AI_STUDIO_DELAY_MS] = [25_000, 30_000, 2_200];
/** @param {string} key */
const isAiStudioKey = (key) => /^aisk_/i.test(key);
/** @param {number} ms */
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {typeof fetch} fetchFn @param {string} url @param {RequestInit} init @param {string} stage */
async function safeSaluteFetch(fetchFn, url, init, stage) {
  try {
    return await fetchFn(url, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  } catch (err) {
    const errName = err instanceof Error && err.name ? err.name : "Error";
    throw new Error(`SaluteSpeech ${stage} network request failed (${errName})`);
  }
}

/** @param {readonly string[]} argv */
export function parseVoicePackCliArgs(argv) {
  const flags = new Set(argv);
  const force = flags.has("--force");
  const vFlag = argv.find((a) => a.startsWith("--voice="));
  const rawVoice = vFlag ? vFlag.slice(8).trim() : "";
  if (rawVoice && !/^[A-Za-z0-9_-]{3,32}$/.test(rawVoice))
    throw new Error("Invalid --voice format");
  const voice = rawVoice || VOICE_PASSPORT.voice;
  return {
    dryRun: flags.has("--dry-run"),
    pilot: flags.has("--pilot"),
    all: flags.has("--all"),
    force,
    onlyMissing: !force,
    voice
  };
}

/** @param {string} dirPath @returns {string[]} */
export function listExistingMp3Ids(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".mp3"))
    .filter((entry) => {
      try {
        return fs.statSync(path.join(dirPath, entry.name)).size > 0;
      } catch {
        return false;
      }
    })
    .map((entry) => entry.name.slice(0, -4));
}

/** @param {{ authKey: string, scope: string, fetchFn: typeof fetch }} opts @returns {Promise<string>} */
async function requestSaluteAccessToken({ authKey, scope, fetchFn }) {
  const cleanBasic = normalizeAndValidateSaluteAuthKey(authKey);
  const safeScope = validateSaluteScope(scope);
  const res = await safeSaluteFetch(
    fetchFn,
    SALUTE_OAUTH_URL,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Basic ${cleanBasic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        RqUID: crypto.randomUUID()
      },
      body: new URLSearchParams({ scope: safeScope }).toString()
    },
    "OAuth"
  );
  if (!res.ok) throw new Error(`SaluteSpeech OAuth failed with HTTP ${res.status}`);
  const payload = /** @type {{ access_token?: string }} */ (await res.json());
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token.trim()) {
    throw new Error("SaluteSpeech OAuth response did not contain access_token");
  }
  return payload.access_token.trim();
}

/** @param {{ token: string, text: string, voice: string, fetchFn: typeof fetch, aiStudio: boolean, sleepFn: (ms: number) => Promise<void> }} opts @returns {Promise<Buffer>} */
async function synthesizeSaluteWav({ token, text, voice, fetchFn, aiStudio, sleepFn }) {
  const url = aiStudio
    ? AISTUDIO_SYNTH_URL
    : `${SALUTE_SYNTH_URL}?format=${VOICE_PASSPORT.rawFormat}&voice=${voice}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": aiStudio ? "application/json" : "application/text"
  };
  const body = aiStudio
    ? JSON.stringify({
        model: "SaluteSpeech-Synthesis",
        input: text,
        voice,
        response_format: "wav"
      })
    : text;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await safeSaluteFetch(
      fetchFn,
      url,
      { method: "POST", headers, body },
      "synthesize"
    );
    if (res.status === 429 && attempt < 4) {
      const ra = Number.parseInt(res.headers.get("Retry-After") || "", 10);
      await sleepFn(Number.isFinite(ra) && ra > 0 ? (ra + 1) * 1000 : 12_000);
      continue;
    }
    if (!res.ok) throw new Error(`SaluteSpeech synthesize failed with HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0) throw new Error("SaluteSpeech returned empty audio payload");
    return Buffer.from(ab);
  }
  throw new Error("SaluteSpeech synthesize exhausted 429 retries");
}

/** @param {Record<string, string | undefined>} [env] @returns {string} */
function resolveFfmpegBin(env = process.env) {
  const explicit = (env.FFMPEG_BIN || "").trim();
  if (explicit) return explicit;
  const probe = spawnSync("ffmpeg", ["-version"], { encoding: "utf8", timeout: 5_000 });
  if (!probe.error && probe.status === 0) return "ffmpeg";
  if (process.platform === "win32") {
    const hit = [
      "C:\\Program Files\\ShareX\\ffmpeg.exe",
      path.join(os.homedir(), "Documents", "ShareX", "Tools", "ffmpeg.exe")
    ].find((p) => fs.existsSync(p));
    if (hit) return hit;
  }
  return "ffmpeg";
}

/** @param {Buffer} wavBuffer @param {string} outMp3Path @param {string} hintId @param {Record<string, string | undefined>} [env] */
function defaultTranscodeWavToMp3(wavBuffer, outMp3Path, hintId, env = process.env) {
  const runUid = crypto.randomUUID();
  const tmpWav = path.join(os.tmpdir(), `pozy-voice-${hintId}-${runUid}.wav`);
  const tmpMp3 = `${outMp3Path}.${runUid}.tmp`;
  fs.mkdirSync(path.dirname(outMp3Path), { recursive: true });
  try {
    fs.writeFileSync(tmpWav, wavBuffer);
    const args = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      tmpWav,
      "-af",
      buildFfmpegVoiceFilter(VOICE_PASSPORT),
      "-ar",
      String(VOICE_PASSPORT.sampleRateHz),
      "-ac",
      String(VOICE_PASSPORT.channels),
      "-c:a",
      "libmp3lame",
      "-b:a",
      VOICE_PASSPORT.bitrate,
      "-f",
      "mp3",
      tmpMp3
    ];
    const proc = spawnSync(resolveFfmpegBin(env), args, {
      encoding: "utf8",
      timeout: FFMPEG_TIMEOUT_MS
    });
    if (proc.error) throw new Error(`ffmpeg launch failed for "${hintId}": ${proc.error.message}`);
    if (proc.status !== 0)
      throw new Error(`ffmpeg exited with code ${proc.status} for "${hintId}"`);
    fs.renameSync(tmpMp3, outMp3Path);
  } finally {
    for (const p of [tmpWav, tmpMp3]) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        /* ignore temp cleanup errors */
      }
    }
  }
}

/**
 * Выполняет CLI-прогон генератора аудиопака (`--dry-run` | `--pilot` | `--all`).
 * @param {readonly string[]} argv
 * @param {{ rootDir?: string, env?: Record<string, string | undefined>, fetchFn?: typeof fetch, transcodeFn?: (wavBuffer: Buffer, outMp3Path: string, hintId: string) => void, log?: (msg: string) => void, sleepFn?: (ms: number) => Promise<void>, delayMs?: number }} [deps]
 */
export async function runVoicePackCli(argv, deps = {}) {
  const opts = parseVoicePackCliArgs(argv);
  if (opts.pilot && opts.all) throw new Error("Cannot combine --pilot and --all in a single run");
  const rootDir = deps.rootDir || DEFAULT_ROOT_DIR;
  const env = deps.env || process.env;
  const fetchFn = deps.fetchFn || fetch;
  const transcodeFn =
    deps.transcodeFn || ((buf, outPath, id) => defaultTranscodeWavToMp3(buf, outPath, id, env));
  const log = deps.log || ((msg) => console.log(msg));
  const sleepFn = deps.sleepFn || defaultSleep;
  const delayMs = deps.delayMs ?? AI_STUDIO_DELAY_MS;
  const allCatalogIds = Object.keys(VOICE_PACK_RU_HINTS);
  const pilotIds = [...VOICE_PASSPORT.pilotIds];
  const outDir = path.join(
    rootDir,
    opts.pilot ? VOICE_PASSPORT.pilotDirRel : VOICE_PASSPORT.outputDirRel
  );
  const existingInOut = listExistingMp3Ids(outDir);
  const scopeIds = opts.pilot ? pilotIds : allCatalogIds;
  const missingIds = computeMissingVoiceClipIds(scopeIds, existingInOut);

  if (opts.dryRun) {
    log(
      `[voice-pack] dry-run: total=${allCatalogIds.length}, pilot=${pilotIds.length}, existing=${existingInOut.length}, missing=${missingIds.length}, voice=${opts.voice}, target=${VOICE_PASSPORT.targetI_LUFS} LUFS / ${VOICE_PASSPORT.truePeakMax_dBTP} dBTP`
    );
    return {
      mode: "dry-run",
      totalCount: allCatalogIds.length,
      pilotCount: pilotIds.length,
      existingCount: existingInOut.length,
      missingCount: missingIds.length,
      generatedIds: /** @type {string[]} */ ([])
    };
  }
  if (!opts.pilot && !opts.all) {
    throw new Error("Specify one of: --dry-run, --pilot, or --all [--only-missing | --force]");
  }

  const targetIds = opts.force ? scopeIds : missingIds;
  /** @type {string[]} */
  const generatedIds = [];
  if (targetIds.length > 0) {
    const authKey = (env.SALUTESPEECH_AUTH_KEY || "").trim();
    if (!authKey) {
      throw new Error(
        "SALUTESPEECH_AUTH_KEY is required in environment for live --pilot / --all generation"
      );
    }
    const cleanKey = normalizeAndValidateSaluteAuthKey(authKey);
    const aiStudio = isAiStudioKey(cleanKey);
    const scope = (env.SALUTESPEECH_SCOPE || "SALUTE_SPEECH_PERS").trim();
    const token = aiStudio
      ? cleanKey
      : await requestSaluteAccessToken({ authKey: cleanKey, scope, fetchFn });

    for (let i = 0; i < targetIds.length; i += 1) {
      const hintId = targetIds[i];
      const baseText =
        VOICE_PACK_RU_HINTS[/** @type {keyof typeof VOICE_PACK_RU_HINTS} */ (hintId)];
      const synthText = resolveSynthesisText(hintId, baseText);
      const wavBuffer = await synthesizeSaluteWav({
        token,
        text: synthText,
        voice: opts.voice,
        fetchFn,
        aiStudio,
        sleepFn
      });
      transcodeFn(wavBuffer, path.join(outDir, `${hintId}.mp3`), hintId);
      generatedIds.push(hintId);
      if (generatedIds.length % 10 === 0 || generatedIds.length === targetIds.length) {
        log(`[voice-pack] progress: ${generatedIds.length}/${targetIds.length} (${hintId})`);
      }
      if (aiStudio && targetIds.length > 5 && i < targetIds.length - 1 && delayMs > 0)
        await sleepFn(delayMs);
    }
  }

  if (opts.all) {
    const finalExisting = new Set(listExistingMp3Ids(outDir));
    const orderedAvailable = allCatalogIds.filter((id) => finalExisting.has(id));
    const manifestPath = path.join(rootDir, "src", "core", "voicePackManifest.js");
    fs.writeFileSync(
      manifestPath,
      rewriteManifestAvailableIds(fs.readFileSync(manifestPath, "utf8"), orderedAvailable),
      "utf8"
    );
  }

  const mode = opts.pilot ? "pilot" : "all";
  log(`[voice-pack] ${mode}: generated=${generatedIds.length}/${scopeIds.length}`);
  return {
    mode,
    totalCount: allCatalogIds.length,
    pilotCount: pilotIds.length,
    existingCount: existingInOut.length,
    missingCount: missingIds.length,
    generatedIds
  };
}

const isDirectRun =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runVoicePackCli(process.argv.slice(2)).catch((err) => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error(`[voice-pack] ERROR: ${redactCliSecrets(rawMsg, process.env)}`);
    process.exitCode = 1;
  });
}
