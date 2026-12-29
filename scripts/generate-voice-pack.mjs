/**
 * Инкрементальный dev-генератор офлайн-аудиопака `[1.6]` через SaluteSpeech («Наталья» `Nec_24000`).
 * Режимы: `--dry-run` (без ключа и сети), `--pilot` (5 контрольных фраз в `.agents/handoff/voice-pilot/`),
 * `--all` (65 фраз в `assets/voice/ru/` + автообновление `AVAILABLE_VOICE_PACK_RU_IDS`; `--only-missing` по умолчанию, `--force`).
 * Ключ читается строго из `process.env.SALUTESPEECH_AUTH_KEY` (0 секретов в коде и логах).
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
  resolveSynthesisText,
  rewriteManifestAvailableIds
} from "./voice-pack-passport.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, "..");
const SALUTE_OAUTH_URL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const SALUTE_SYNTH_URL = "https://smartspeech.sber.ru/rest/v1/text:synthesize";
const HTTP_TIMEOUT_MS = 20_000;
const FFMPEG_TIMEOUT_MS = 30_000;

/**
 * Разбирает флаги командной строки генератора аудиопака.
 * @param {readonly string[]} argv
 */
export function parseVoicePackCliArgs(argv) {
  const flags = new Set(argv);
  const dryRun = flags.has("--dry-run");
  const pilot = flags.has("--pilot");
  const all = flags.has("--all");
  const force = flags.has("--force");
  const onlyMissing = !force || flags.has("--only-missing") ? !force : false;
  return { dryRun, pilot, all, force, onlyMissing };
}

/**
 * Список уже существующих непустых `.mp3` в целевой папке.
 * @param {string} dirPath
 * @returns {string[]}
 */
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

/**
 * Запрашивает временный OAuth-токен SaluteSpeech без вывода секретов в ошибки и логи.
 * @param {{ authKey: string, scope: string, fetchFn: typeof fetch }} opts
 * @returns {Promise<string>}
 */
async function requestSaluteAccessToken({ authKey, scope, fetchFn }) {
  const cleanBasic = authKey.replace(/^Basic\s+/i, "").trim();
  const body = new URLSearchParams({ scope }).toString();
  const res = await fetchFn(SALUTE_OAUTH_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${cleanBasic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      RqUID: crypto.randomUUID()
    },
    body,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
  });
  if (!res.ok) {
    throw new Error(`SaluteSpeech OAuth failed with HTTP ${res.status}`);
  }
  const payload = /** @type {{ access_token?: string }} */ (await res.json());
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token.trim()) {
    throw new Error("SaluteSpeech OAuth response did not contain access_token");
  }
  return payload.access_token.trim();
}

/**
 * Синтезирует сырой WAV-буфер одной фразы через SaluteSpeech `Nec_24000`.
 * @param {{ token: string, text: string, fetchFn: typeof fetch }} opts
 * @returns {Promise<Buffer>}
 */
async function synthesizeSaluteWav({ token, text, fetchFn }) {
  const url = `${SALUTE_SYNTH_URL}?format=${VOICE_PASSPORT.rawFormat}&voice=${VOICE_PASSPORT.voice}`;
  const res = await fetchFn(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/text"
    },
    body: text,
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
  });
  if (!res.ok) {
    throw new Error(`SaluteSpeech synthesize failed with HTTP ${res.status}`);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength === 0) {
    throw new Error("SaluteSpeech returned empty audio payload");
  }
  return Buffer.from(ab);
}

/**
 * Мастеринг сырого WAV в моно-MP3 (`24000 Hz`, `40k`, `-16 LUFS`, `-1.5 dBTP`, `20ms` fade-out).
 * Временный WAV создаётся и гарантированно удаляется в `os.tmpdir()` (вне рабочего дерева Git).
 * @param {Buffer} wavBuffer
 * @param {string} outMp3Path
 * @param {string} hintId
 */
function defaultTranscodeWavToMp3(wavBuffer, outMp3Path, hintId) {
  const tmpWav = path.join(os.tmpdir(), `pozy-voice-${hintId}-${process.pid}-${Date.now()}.wav`);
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
      outMp3Path
    ];
    const proc = spawnSync("ffmpeg", args, {
      encoding: "utf8",
      timeout: FFMPEG_TIMEOUT_MS
    });
    if (proc.error) {
      throw new Error(`ffmpeg launch failed for "${hintId}": ${proc.error.message}`);
    }
    if (proc.status !== 0) {
      throw new Error(`ffmpeg exited with code ${proc.status} for "${hintId}"`);
    }
  } finally {
    try {
      if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
    } catch {
      /* ignore temp cleanup errors */
    }
  }
}

/**
 * Выполняет CLI-прогон генератора аудиопака (`--dry-run` | `--pilot` | `--all`).
 * @param {readonly string[]} argv
 * @param {{
 *   rootDir?: string,
 *   env?: Record<string, string | undefined>,
 *   fetchFn?: typeof fetch,
 *   transcodeFn?: (wavBuffer: Buffer, outMp3Path: string, hintId: string) => void,
 *   log?: (msg: string) => void
 * }} [deps]
 */
export async function runVoicePackCli(argv, deps = {}) {
  const opts = parseVoicePackCliArgs(argv);
  const rootDir = deps.rootDir || DEFAULT_ROOT_DIR;
  const env = deps.env || process.env;
  const fetchFn = deps.fetchFn || fetch;
  const transcodeFn = deps.transcodeFn || defaultTranscodeWavToMp3;
  const log = deps.log || ((msg) => console.log(msg));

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
      `[voice-pack] dry-run: total=${allCatalogIds.length}, pilot=${pilotIds.length}, existing=${existingInOut.length}, missing=${missingIds.length}, voice=${VOICE_PASSPORT.voice}, target=${VOICE_PASSPORT.targetI_LUFS} LUFS / ${VOICE_PASSPORT.truePeakMax_dBTP} dBTP`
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
    const scope = (env.SALUTESPEECH_SCOPE || "SALUTE_SPEECH_PERS").trim();
    const token = await requestSaluteAccessToken({ authKey, scope, fetchFn });

    for (const hintId of targetIds) {
      const baseText =
        VOICE_PACK_RU_HINTS[/** @type {keyof typeof VOICE_PACK_RU_HINTS} */ (hintId)];
      const synthText = resolveSynthesisText(hintId, baseText);
      const wavBuffer = await synthesizeSaluteWav({ token, text: synthText, fetchFn });
      const outPath = path.join(outDir, `${hintId}.mp3`);
      transcodeFn(wavBuffer, outPath, hintId);
      generatedIds.push(hintId);
    }
  }

  if (opts.all) {
    const finalExisting = new Set(listExistingMp3Ids(outDir));
    const orderedAvailable = allCatalogIds.filter((id) => finalExisting.has(id));
    const manifestPath = path.join(rootDir, "src", "core", "voicePackManifest.js");
    const updated = rewriteManifestAvailableIds(
      fs.readFileSync(manifestPath, "utf8"),
      orderedAvailable
    );
    fs.writeFileSync(manifestPath, updated, "utf8");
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
    console.error(`[voice-pack] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
