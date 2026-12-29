import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDEA_CONDITIONS } from "../src/core/ideasConditions.js";
import { IDEA_PACKS } from "../src/core/ideaPacksData.js";
import { AudioFX } from "../src/services/audioFx.js";
import { surpriseCardFlick } from "../src/services/audioFxV13.js";
import {
  addIdeaSetPose,
  clearIdeaSet,
  clearPoseQueue,
  findPoseByIdInState,
  getState,
  removeIdeaSetPose,
  startPoseQueue,
  toggleIdeaSetPose
} from "../src/state/store.js";
import { createInteractiveConditionCoach } from "../src/ui/ideasCoachView.js";
import { mountCameraFreeShotView } from "../src/ui/screens/cameraFreeShotView.js";
import { installPosesMinimalDom } from "./posesDomMock.js";

const ROOT = resolve(process.cwd());

describe("IDEAS-V13 Part 1 — Frozen UI, State, Audio & SW Acceptance Cases", () => {
  beforeEach(() => {
    installPosesMinimalDom();
    clearIdeaSet();
    clearPoseQueue();
  });

  afterEach(() => {
    clearIdeaSet();
    clearPoseQueue();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("AC-5: interactive condition coach pills toggle aria-pressed, coachRu, warmup, cleanup", () => {
    vi.useFakeTimers();
    const coach = createInteractiveConditionCoach({
      conditionIds: ["no_props", "low_angle", "acrobatics"],
      defaultText: "Общий совет пака",
      lang: "RU"
    });
    const chips = /** @type {HTMLButtonElement[]} */ (
      Array.from(coach.row.querySelectorAll(".idea-cond-chip"))
    );
    expect(chips).toHaveLength(3);
    for (const chip of chips) {
      expect(chip.tagName).toBe("BUTTON");
      expect(chip.type).toBe("button");
      expect(chip.disabled).toBe(false);
      expect(chip.getAttribute("aria-pressed")).toBe("false");
    }
    expect(coach.warmupNote).toBeTruthy();

    chips[1].click();
    expect(chips[1].getAttribute("aria-pressed")).toBe("true");
    expect(chips[1].classList.contains("is-active")).toBe(true);
    expect(coach.strip.classList.contains("is-explaining")).toBe(true);
    expect(coach.strip.textContent || coach.strip.innerHTML).toContain(
      IDEA_CONDITIONS.low_angle.coachRu
    );

    chips[1].click();
    expect(chips[1].getAttribute("aria-pressed")).toBe("false");
    expect(coach.strip.classList.contains("is-explaining")).toBe(false);
    expect(coach.strip.textContent || coach.strip.innerHTML).toContain("Общий совет пака");

    chips[2].click();
    expect(coach.strip.classList.contains("is-warmup")).toBe(true);

    expect(() => coach.cleanup()).not.toThrow();
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });

  it("AC-8: ideaSetIds add/remove/toggle, Undo only removes didAddToSet, queue without myPacks", () => {
    const pose = IDEA_PACKS[0].poses[0];
    const myPacksBefore = getState().myPacks.length;

    const first = addIdeaSetPose(pose.id);
    expect(first.added).toBe(true);
    expect(getState().ideaSetIds).toEqual([pose.id]);

    const second = addIdeaSetPose(pose.id);
    expect(second.added).toBe(false);
    expect(getState().ideaSetIds).toEqual([pose.id]);

    if (second.added) removeIdeaSetPose(pose.id);
    expect(getState().ideaSetIds).toEqual([pose.id]);

    if (first.added) removeIdeaSetPose(pose.id);
    expect(getState().ideaSetIds).toEqual([]);

    expect(toggleIdeaSetPose(pose.id).inSet).toBe(true);
    startPoseQueue(getState().ideaSetIds || [], 0);
    expect(findPoseByIdInState(pose.id)?.id).toBe(pose.id);
    expect(getState().activeReference?.id).toBe(pose.id);
    expect(getState().myPacks).toHaveLength(myPacksBefore);
  });

  it("AC-9: surpriseCardFlick C-major pentatonic, 2 voices, 90ms debounce, NaN-safe, 0 on mute", () => {
    vi.useFakeTimers();
    const origEnabled = AudioFX.audioFxEnabled;
    const origProfile = AudioFX.soundProfile;
    const burstSpy = vi.spyOn(AudioFX.engine, "playHighPassedBurst").mockImplementation(() => {});
    const toneSpy = vi.spyOn(AudioFX.engine, "playTone").mockImplementation(() => {});
    const withCtxSpy = vi
      .spyOn(AudioFX.engine, "withContext")
      .mockImplementation((_g, fn) => fn(/** @type {any} */ ({ currentTime: 0 })));
    vi.spyOn(AudioFX.engine, "now").mockReturnValue(0);

    try {
      AudioFX.setEnabled(false);
      surpriseCardFlick(0, true);
      expect(withCtxSpy).not.toHaveBeenCalled();

      AudioFX.setEnabled(true);
      AudioFX.setSoundProfile("kalimba");
      vi.advanceTimersByTime(200);
      surpriseCardFlick(0, true);
      expect(burstSpy).toHaveBeenCalledTimes(1);
      expect(toneSpy).toHaveBeenCalledTimes(1);
      expect([659.25, 783.99, 880.0, 587.33]).toContain(toneSpy.mock.calls[0][2]);

      surpriseCardFlick(1, true);
      expect(toneSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(100);
      AudioFX.setSoundProfile("studio");
      surpriseCardFlick(Number.NaN, true);
      surpriseCardFlick(-2, true);
      expect(toneSpy).toHaveBeenCalledTimes(2);
      expect(burstSpy).toHaveBeenCalledTimes(2);
    } finally {
      AudioFX.setEnabled(origEnabled);
      AudioFX.setSoundProfile(origProfile);
    }
  });

  it("AC-10: main.js wires cameraView.onOpenIdeas directly to ideaSurprise BottomSheet", () => {
    const mainSrc = readFileSync(resolve(ROOT, "src/main.js"), "utf8");
    expect(mainSrc).toMatch(
      /onOpenIdeas:\s*\(\)\s*=>\s*bottomSheet\?\.open\(["']ideaSurprise["']\)/
    );

    const onOpenIdeas = vi.fn();
    const view = mountCameraFreeShotView({
      onOpenIdeas,
      onChoosePose: vi.fn(),
      onUploadPhoto: vi.fn()
    });
    view.btnIdeas.click();
    expect(onOpenIdeas).toHaveBeenCalledTimes(1);
    view.cleanup();
  });

  it("AC-12: sw.js handleCacheFirst caches valid packs offline and isolates cache/quota errors", async () => {
    vi.resetModules();
    /** @type {Record<string, (e: any) => void>} */
    const handlers = {};
    const packUrl = "https://user.github.io/assets/packs/sig-01/02.webp";
    const cachedResp = /** @type {any} */ ({ ok: true, status: 200, fromCache: true });
    const cachePutSpy = vi.fn(async () => {});
    const cacheMatchSpy = vi.fn(async () => cachedResp);
    const cachesOpenSpy = vi.fn(async () => ({ match: cacheMatchSpy, put: cachePutSpy }));
    const fetchSpy = vi.fn(
      async () =>
        /** @type {any} */ ({
          status: 200,
          redirected: false,
          type: "basic",
          clone() {
            return { ...this };
          }
        })
    );

    vi.stubGlobal("self", {
      location: { origin: "https://user.github.io", href: "https://user.github.io/" },
      registration: { scope: "https://user.github.io/" },
      addEventListener: (/** @type {string} */ t, /** @type {(e: any) => void} */ fn) => {
        handlers[t] = fn;
      },
      skipWaiting: vi.fn(async () => {}),
      clients: { claim: vi.fn(async () => {}) }
    });
    vi.stubGlobal("caches", {
      open: cachesOpenSpy,
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true)
    });
    vi.stubGlobal("fetch", fetchSpy);

    await import("../sw.js");

    /** @param {string} url @returns {Promise<any>} */
    const dispatchFetch = async (url) => {
      /** @type {Promise<any> | null} */
      let out = null;
      handlers.fetch({
        request: { method: "GET", url, mode: "no-cors" },
        respondWith: (/** @type {Promise<any>} */ p) => {
          out = p;
        }
      });
      return out;
    };

    expect(await dispatchFetch(packUrl)).toBe(cachedResp);
    expect(fetchSpy).not.toHaveBeenCalled();

    cacheMatchSpy.mockResolvedValueOnce(undefined);
    const missResp = await dispatchFetch(packUrl);
    expect(missResp?.status).toBe(200);
    expect(cachePutSpy).toHaveBeenCalledTimes(1);

    cacheMatchSpy.mockResolvedValueOnce(undefined);
    cachePutSpy.mockRejectedValueOnce(new Error("Quota"));
    expect((await dispatchFetch(packUrl))?.status).toBe(200);

    cachesOpenSpy.mockRejectedValueOnce(new Error("SecurityError"));
    expect((await dispatchFetch(packUrl))?.status).toBe(200);

    cacheMatchSpy.mockResolvedValueOnce(undefined);
    fetchSpy.mockRejectedValueOnce(new Error("Offline"));
    await expect(dispatchFetch(packUrl)).rejects.toThrow("Offline");
  });
});
