/* global Response */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VOICE_PACK_RU_HINTS } from "../src/core/voicePackManifest.js";

const PASSPORT_PATH = "../scripts/voice-pack-passport.mjs";
const GENERATOR_PATH = "../scripts/generate-voice-pack.mjs";

/** @type {string[]} */
const tempDirs = [];

function makeTempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pozy-voice-gen-test-"));
  tempDirs.push(dir);
  const coreDir = path.join(dir, "src", "core");
  fs.mkdirSync(coreDir, { recursive: true });
  fs.copyFileSync(
    path.resolve(process.cwd(), "src/core/voicePackManifest.js"),
    path.join(coreDir, "voicePackManifest.js")
  );
  return dir;
}

/**
 * Returns undefined when real ffmpeg is available locally, or creates a portable
 * Node executable stub (POSIX shebang) so CI runners without ffmpeg still verify
 * real spawnSync invocation, `-f mp3` muxer args, WAV temp input, and atomic rename/cleanup.
 * @param {string} tmpRoot
 * @returns {string | undefined}
 */
function resolveTestFfmpegBin(tmpRoot) {
  const probe = spawnSync("ffmpeg", ["-version"], { encoding: "utf8", timeout: 5_000 });
  if (!probe.error && probe.status === 0) return undefined;
  if (process.platform === "win32") {
    const winHit = [
      "C:\\Program Files\\ShareX\\ffmpeg.exe",
      path.join(os.homedir(), "Documents", "ShareX", "Tools", "ffmpeg.exe")
    ].find((p) => fs.existsSync(p));
    if (winHit) return undefined;
  }
  const stubPath = path.join(tmpRoot, "stub-ffmpeg.mjs");
  const script = [
    "#!/usr/bin/env node",
    'import fs from "node:fs";',
    "const args = process.argv.slice(2);",
    'const iIdx = args.indexOf("-i");',
    'const fIdx = args.indexOf("-f");',
    'const afIdx = args.indexOf("-af");',
    "const outPath = args[args.length - 1] || '';",
    "if (iIdx < 0 || !fs.existsSync(args[iIdx + 1])) process.exit(2);",
    'if (fs.readFileSync(args[iIdx + 1]).subarray(0, 4).toString("ascii") !== "RIFF") process.exit(3);',
    'if (fIdx < 0 || args[fIdx + 1] !== "mp3") process.exit(4);',
    'if (afIdx < 0 || !String(args[afIdx + 1]).includes("loudnorm=I=-16")) process.exit(5);',
    'if (!outPath.endsWith(".tmp")) process.exit(6);',
    "const buf = Buffer.alloc(256);",
    'buf.write("ID3", 0, "ascii");',
    "fs.writeFileSync(outPath, buf);",
    ""
  ].join("\n");
  fs.writeFileSync(stubPath, script, { encoding: "utf8", mode: 0o755 });
  fs.chmodSync(stubPath, 0o755);
  return stubPath;
}

describe("[1.6] voice-pack-passport & generate-voice-pack CLI (SaluteSpeech Nec_24000)", () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = /** @type {string} */ (tempDirs.pop());
      fs.rmSync(dir, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  it("locks Natalia Nec_24000 LUFS passport, stress overrides, ffmpeg filter and manifest rewriter", async () => {
    const passportMod = /** @type {any} */ (await import(PASSPORT_PATH));
    const {
      VOICE_PASSPORT,
      STRESS_OVERRIDES,
      buildFfmpegVoiceFilter,
      computeMissingVoiceClipIds,
      resolveSynthesisText,
      rewriteManifestAvailableIds
    } = passportMod;

    expect(VOICE_PASSPORT).toMatchObject({
      provider: "SaluteSpeech",
      speaker: "Наталья",
      voice: "Nec_24000",
      sampleRateHz: 24000,
      channels: 1,
      bitrate: "40k",
      targetI_LUFS: -16,
      truePeakMax_dBTP: -1.5
    });
    expect(VOICE_PASSPORT.pilotIds).toEqual([
      "voice_prime",
      "t3",
      "light_backlight",
      "left_shoulder_back",
      "hold"
    ]);
    for (const id of [...VOICE_PASSPORT.pilotIds, ...Object.keys(STRESS_OVERRIDES)]) {
      expect(Object.prototype.hasOwnProperty.call(VOICE_PACK_RU_HINTS, id)).toBe(true);
    }

    expect(resolveSynthesisText("legs_narrower", "Ноги чуть уже")).toContain("+уже");
    expect(resolveSynthesisText("step_back", "Шаг назад")).toBe("Шаг назад");
    expect(computeMissingVoiceClipIds(["a", "b", "c"], new Set(["b"]))).toEqual(["a", "c"]);

    const filter = buildFfmpegVoiceFilter();
    expect(filter).toContain("start_threshold=-42dB");
    expect(filter).toContain("loudnorm=I=-16:TP=-1.5:LRA=7");
    expect(filter).toContain("afade=t=in:st=0:d=0.020");

    const origManifest = fs.readFileSync(
      path.resolve(process.cwd(), "src/core/voicePackManifest.js"),
      "utf8"
    );
    const withIds = rewriteManifestAvailableIds(origManifest, ["hold", "voice_prime"]);
    expect(withIds).toContain('"hold"');
    expect(withIds).toContain('"voice_prime"');
    const cleared = rewriteManifestAvailableIds(withIds, []);
    expect(cleared).toContain("AVAILABLE_VOICE_PACK_RU_IDS = Object.freeze(");
    expect(cleared).toContain("([])");
  });

  it("exits 0 on CLI --dry-run without SALUTESPEECH_AUTH_KEY and reports 65 total / 5 pilot", async () => {
    const genMod = /** @type {any} */ (await import(GENERATOR_PATH));
    const logs = /** @type {string[]} */ ([]);
    const tmpRoot = makeTempWorkspace();

    const dry = await genMod.runVoicePackCli(["--dry-run"], {
      rootDir: tmpRoot,
      env: {},
      log: (/** @type {string} */ m) => logs.push(m)
    });
    expect(dry).toEqual({
      mode: "dry-run",
      totalCount: 65,
      pilotCount: 5,
      existingCount: 0,
      missingCount: 65,
      generatedIds: []
    });
    expect(logs[0]).toContain("total=65, pilot=5");

    const cleanEnv = { ...process.env };
    delete cleanEnv.SALUTESPEECH_AUTH_KEY;
    const proc = spawnSync(
      process.execPath,
      [path.resolve(process.cwd(), "scripts/generate-voice-pack.mjs"), "--dry-run"],
      { encoding: "utf8", env: cleanEnv, timeout: 10000 }
    );
    expect(proc.status).toBe(0);
    expect(proc.stdout).toContain("total=65");
    expect(proc.stdout).toContain("pilot=5");
  });

  it("requires SALUTESPEECH_AUTH_KEY for live runs, generates incremental --pilot/--all and never logs secrets", async () => {
    const genMod = /** @type {any} */ (await import(GENERATOR_PATH));
    const tmpRoot = makeTempWorkspace();
    const secretKey = "SUPER_SECRET_SBER_BASIC_KEY_123";
    const secretToken = "SECRET_OAUTH_BEARER_999";
    const logs = /** @type {string[]} */ ([]);

    await expect(
      genMod.runVoicePackCli(["--pilot"], { rootDir: tmpRoot, env: {} })
    ).rejects.toThrow(/SALUTESPEECH_AUTH_KEY/);

    const fetchMock = vi.fn(async (/** @type {string} */ url) => {
      if (url.includes("/api/v2/oauth")) {
        return new Response(JSON.stringify({ access_token: secretToken }), { status: 200 });
      }
      return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]).buffer, { status: 200 });
    });
    const transcodeMock = vi.fn((/** @type {Buffer} */ buf, /** @type {string} */ outMp3) => {
      fs.mkdirSync(path.dirname(outMp3), { recursive: true });
      fs.writeFileSync(outMp3, buf);
    });

    // 1. Pilot generates 5 clips in .agents/handoff/voice-pilot/ without touching manifest
    const pilotRes = await genMod.runVoicePackCli(["--pilot"], {
      rootDir: tmpRoot,
      env: { SALUTESPEECH_AUTH_KEY: secretKey },
      fetchFn: fetchMock,
      transcodeFn: transcodeMock,
      log: (/** @type {string} */ m) => logs.push(m)
    });
    expect(pilotRes.generatedIds).toHaveLength(5);
    expect(
      fs.existsSync(path.join(tmpRoot, ".agents", "handoff", "voice-pilot", "voice_prime.mp3"))
    ).toBe(true);

    // 2. Re-running --pilot (--only-missing by default) skips all 5 with 0 network calls
    fetchMock.mockClear();
    const pilotSkip = await genMod.runVoicePackCli(["--pilot"], {
      rootDir: tmpRoot,
      env: {},
      fetchFn: fetchMock,
      transcodeFn: transcodeMock,
      log: (/** @type {string} */ m) => logs.push(m)
    });
    expect(pilotSkip.generatedIds).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // 3. --all pre-seeded with 63 clips generates only the 2 missing clips and updates manifest
    const outRu = path.join(tmpRoot, "assets", "voice", "ru");
    fs.mkdirSync(outRu, { recursive: true });
    const allIds = Object.keys(VOICE_PACK_RU_HINTS);
    for (const id of allIds.slice(0, 63)) {
      fs.writeFileSync(path.join(outRu, `${id}.mp3`), "mp3");
    }
    const allRes = await genMod.runVoicePackCli(["--all"], {
      rootDir: tmpRoot,
      env: { SALUTESPEECH_AUTH_KEY: secretKey },
      fetchFn: fetchMock,
      transcodeFn: transcodeMock,
      log: (/** @type {string} */ m) => logs.push(m)
    });
    expect(allRes.generatedIds).toEqual(allIds.slice(63));
    const updatedManifest = fs.readFileSync(
      path.join(tmpRoot, "src", "core", "voicePackManifest.js"),
      "utf8"
    );
    expect(updatedManifest).toContain('"voice_prime"');
    for (const line of logs) {
      expect(line).not.toContain(secretKey);
      expect(line).not.toContain(secretToken);
    }
  });

  it("rejects --pilot + --all together and never leaks malformed or failing SALUTESPEECH_AUTH_KEY", async () => {
    const genMod = /** @type {any} */ (await import(GENERATOR_PATH));
    const tmpRoot = makeTempWorkspace();
    const manifestPath = path.join(tmpRoot, "src", "core", "voicePackManifest.js");
    const manifestBefore = fs.readFileSync(manifestPath, "utf8");

    await expect(
      genMod.runVoicePackCli(["--pilot", "--all"], { rootDir: tmpRoot, env: {} })
    ).rejects.toThrow(/Cannot combine --pilot and --all/);
    expect(fs.readFileSync(manifestPath, "utf8")).toBe(manifestBefore);

    const badMarker = "CANARY_SECRET_HEADER_LEAK_777";
    const fetchSpy = vi.fn();
    let malformedErr = "";
    try {
      await genMod.runVoicePackCli(["--pilot"], {
        rootDir: tmpRoot,
        env: { SALUTESPEECH_AUTH_KEY: `${badMarker}\r\nX-Injected: 1` },
        fetchFn: fetchSpy
      });
    } catch (err) {
      malformedErr = err instanceof Error ? err.message : String(err);
    }
    expect(malformedErr).toMatch(/invalid format/i);
    expect(malformedErr).not.toContain(badMarker);
    expect(fetchSpy).not.toHaveBeenCalled();

    let networkErr = "";
    try {
      await genMod.runVoicePackCli(["--pilot"], {
        rootDir: tmpRoot,
        env: { SALUTESPEECH_AUTH_KEY: badMarker },
        fetchFn: vi.fn(async () => {
          throw new TypeError(`Invalid Authorization header: Basic ${badMarker}`);
        })
      });
    } catch (err) {
      networkErr = err instanceof Error ? err.message : String(err);
    }
    expect(networkErr).toContain("network request failed");
    expect(networkErr).not.toContain(badMarker);
  });

  it("transcodes real PCM WAV via default ffmpeg muxer (-f mp3) with atomic temp cleanup", async () => {
    const genMod = /** @type {any} */ (await import(GENERATOR_PATH));
    const tmpRoot = makeTempWorkspace();
    const sampleRate = 24_000;
    const sampleCount = Math.floor(sampleRate * 0.3);
    const dataBytes = sampleCount * 2;
    const wav = Buffer.alloc(44 + dataBytes);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(36 + dataBytes, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(sampleRate, 24);
    wav.writeUInt32LE(sampleRate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(dataBytes, 40);
    for (let i = 0; i < sampleCount; i += 1) {
      const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 16_000);
      wav.writeInt16LE(val, 44 + i * 2);
    }
    const fetchMock = vi.fn(async (/** @type {string} */ url) => {
      if (url.includes("/api/v2/oauth")) {
        return new Response(JSON.stringify({ access_token: "REAL_FFMPEG_TOK" }), { status: 200 });
      }
      return new Response(wav, { status: 200 });
    });

    const stubFfmpeg = resolveTestFfmpegBin(tmpRoot);
    const env = /** @type {Record<string, string>} */ ({
      SALUTESPEECH_AUTH_KEY: "VALID_TEST_BASIC_KEY_12345"
    });
    if (stubFfmpeg) env.FFMPEG_BIN = stubFfmpeg;
    const res = await genMod.runVoicePackCli(["--pilot"], {
      rootDir: tmpRoot,
      env,
      fetchFn: fetchMock,
      log: () => {}
    });
    expect(res.generatedIds).toHaveLength(5);
    const pilotDir = path.join(tmpRoot, ".agents", "handoff", "voice-pilot");
    const files = fs.readdirSync(pilotDir);
    expect(files.some((f) => f.endsWith(".tmp"))).toBe(false);
    for (const id of res.generatedIds) {
      const mp3Buf = fs.readFileSync(path.join(pilotDir, `${id}.mp3`));
      expect(mp3Buf.byteLength).toBeGreaterThan(200);
      const isId3 = mp3Buf.subarray(0, 3).toString("ascii") === "ID3";
      const isMpegSync = mp3Buf[0] === 0xff && (mp3Buf[1] & 0xe0) === 0xe0;
      expect(isId3 || isMpegSync).toBe(true);
    }
  });

  it("supports GigaPlatform AI Studio aisk_ keys via /v1/audio/speech with 429 retry and zero OAuth calls", async () => {
    const genMod = /** @type {any} */ (await import(GENERATOR_PATH));
    const tmpRoot = makeTempWorkspace();
    const aiKey = "aisk_test_gateway_key_1234567890";
    let firstCall = true;
    const sleeps = /** @type {number[]} */ ([]);
    const fetchMock = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init) => {
      expect(url).toBe("https://api.aistudio.giga.chat/v1/audio/speech");
      expect(init.headers.Authorization).toBe(`Bearer ${aiKey}`);
      const parsed = JSON.parse(init.body);
      expect(parsed).toMatchObject({
        model: "SaluteSpeech-Synthesis",
        voice: "Nec_24000",
        response_format: "wav"
      });
      if (firstCall) {
        firstCall = false;
        return new Response("rate limit", { status: 429, headers: { "Retry-After": "1" } });
      }
      return new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]).buffer, { status: 200 });
    });
    const transcodeMock = vi.fn((/** @type {Buffer} */ buf, /** @type {string} */ outMp3) => {
      fs.mkdirSync(path.dirname(outMp3), { recursive: true });
      fs.writeFileSync(outMp3, buf);
    });

    const res = await genMod.runVoicePackCli(["--pilot"], {
      rootDir: tmpRoot,
      env: { SALUTESPEECH_AUTH_KEY: aiKey },
      fetchFn: fetchMock,
      transcodeFn: transcodeMock,
      sleepFn: async (/** @type {number} */ ms) => {
        sleeps.push(ms);
      },
      delayMs: 0,
      log: () => {}
    });
    expect(res.generatedIds).toHaveLength(5);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(sleeps).toEqual([2000]);
  });
});
