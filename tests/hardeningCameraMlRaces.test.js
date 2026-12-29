import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CAMERA_HAL_RELEASE_DELAY_MS,
  CAMERA_START_TIMEOUT_MS
} from "../src/core/cameraConstraintsLogic.js";
import { createDefaultSkeleton } from "../src/core/poseMath.js";
import { startCameraStream, stopCameraStream } from "../src/services/cameraService.js";
import { createAbortableVideoAttach } from "../src/services/cameraVideoAttach.js";

const mockForVisionTasks = vi.fn();
const mockCreateFromOptions = vi.fn();

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: (...args) => mockForVisionTasks(...args)
  },
  PoseLandmarker: {
    createFromOptions: (...args) => mockCreateFromOptions(...args)
  }
}));

/** @template T @returns {{ promise: Promise<T>, resolve: (v: T) => void, reject: (e: unknown) => void }} */
function deferred() {
  /** @type {(v: T) => void} */
  let resolve = () => {};
  /** @type {(e: unknown) => void} */
  let reject = () => {};
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 3; i += 1) await Promise.resolve();
};

/** @param {{ deviceId: string, facingMode: string }} opts */
function makeTrackedStream(opts) {
  /** @type {Set<() => void>} */
  const endedListeners = new Set();
  const stop = vi.fn();
  const track = {
    stop,
    label: opts.deviceId,
    onended: null,
    addEventListener: vi.fn((/** @type {string} */ ev, /** @type {() => void} */ fn) => {
      if (ev === "ended") endedListeners.add(fn);
    }),
    removeEventListener: vi.fn((/** @type {string} */ ev, /** @type {() => void} */ fn) => {
      if (ev === "ended") endedListeners.delete(fn);
    }),
    getSettings: () => ({ deviceId: opts.deviceId, facingMode: opts.facingMode })
  };
  const stream = /** @type {MediaStream} */ (
    /** @type {unknown} */ ({ getTracks: () => [track], getVideoTracks: () => [track] })
  );
  return {
    stream,
    track,
    stop,
    endedListeners,
    emitEnded: () => Array.from(endedListeners).forEach((fn) => fn())
  };
}

function makeEventedVideo(initialReadyState = 0) {
  /** @type {Record<string, Set<() => void>>} */
  const listeners = { loadedmetadata: new Set(), error: new Set() };
  let readyState = initialReadyState;
  const video = /** @type {HTMLVideoElement} */ (
    /** @type {unknown} */ ({
      srcObject: null,
      get readyState() {
        return readyState;
      },
      videoWidth: 720,
      videoHeight: 1280,
      pause: vi.fn(),
      load: vi.fn(),
      play: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn((/** @type {string} */ ev, /** @type {() => void} */ fn) => {
        listeners[ev]?.add(fn);
      }),
      removeEventListener: vi.fn((/** @type {string} */ ev, /** @type {() => void} */ fn) => {
        listeners[ev]?.delete(fn);
      })
    })
  );
  return {
    video,
    listeners,
    setReadyState: (/** @type {number} */ next) => {
      readyState = next;
    },
    emit: (/** @type {string} */ ev) => {
      for (const fn of Array.from(listeners[ev] || [])) fn();
    }
  };
}

const makeReadyVideo = () =>
  /** @type {HTMLVideoElement} */ (
    /** @type {unknown} */ ({ readyState: 4, videoWidth: 720, videoHeight: 1280 })
  );

describe("Hardening #2a: cameraService attach abort & stream2 protection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    stopCameraStream();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("aborts pending createAbortableVideoAttach immediately, removes listeners and clears timer", async () => {
    const { video, listeners } = makeEventedVideo(0);
    const s1 = makeTrackedStream({ deviceId: "cam-1", facingMode: "user" });
    const attach = createAbortableVideoAttach(video, s1.stream, 6000);

    expect(video.srcObject).toBe(s1.stream);
    expect(listeners.loadedmetadata.size).toBe(1);
    expect(listeners.error.size).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    attach.abort();
    await expect(attach.promise).rejects.toMatchObject({ name: "AbortError" });
    expect(listeners.loadedmetadata.size).toBe(0);
    expect(listeners.error.size).toBe(0);
    expect(video.removeEventListener).toHaveBeenCalledWith("loadedmetadata", expect.any(Function));
    expect(video.removeEventListener).toHaveBeenCalledWith("error", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels hung request #1 immediately when #2 starts and protects stream2 srcObject & ended listener", async () => {
    const s1 = makeTrackedStream({ deviceId: "front-1", facingMode: "user" });
    const s2 = makeTrackedStream({ deviceId: "rear-2", facingMode: "environment" });
    const getUserMedia = vi.fn().mockResolvedValueOnce(s1.stream).mockResolvedValueOnce(s2.stream);
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia, enumerateDevices: vi.fn().mockResolvedValue([]) }
    });

    const { video, listeners, setReadyState, emit } = makeEventedVideo(0);
    const onEnded1 = vi.fn();
    const onEnded2 = vi.fn();

    const p1 = startCameraStream(video, "", onEnded1, "user");
    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    expect(video.srcObject).toBe(s1.stream);
    expect(listeners.loadedmetadata.size).toBe(1);

    const p2 = startCameraStream(video, "", onEnded2, "environment");
    await expect(p1).resolves.toMatchObject({ ok: false, aborted: true });
    expect(listeners.loadedmetadata.size).toBe(0);
    expect(listeners.error.size).toBe(0);
    expect(s1.stop).toHaveBeenCalled();
    expect(s1.endedListeners.size).toBe(0);

    await vi.advanceTimersByTimeAsync(CAMERA_HAL_RELEASE_DELAY_MS);
    expect(video.srcObject).toBe(s2.stream);
    setReadyState(4);
    emit("loadedmetadata");
    await expect(p2).resolves.toMatchObject({ ok: true, deviceId: "rear-2" });

    await vi.advanceTimersByTimeAsync(CAMERA_START_TIMEOUT_MS + 1000);
    expect(video.srcObject).toBe(s2.stream);
    expect(s2.stop).not.toHaveBeenCalled();
    expect(s2.endedListeners.size).toBe(1);

    s2.emitEnded();
    expect(onEnded2).toHaveBeenCalledTimes(1);
    expect(onEnded1).not.toHaveBeenCalled();
  });
});

describe("Hardening #2a: mediapipeService serialized op queue & init race", () => {
  beforeEach(() => {
    vi.resetModules();
    mockForVisionTasks.mockReset().mockResolvedValue({ wasm: true });
    mockCreateFromOptions.mockReset();
  });

  afterEach(() => vi.restoreAllMocks());

  it("serializes parallel setVideoEngineProfile calls and gates detectPosesOnVideo while busy", async () => {
    /** @type {number[]} */
    const setCalls = [];
    let inFlight = 0;
    let maxInFlight = 0;
    /** @type {Array<ReturnType<typeof deferred<void>>>} */
    const gates = [];

    const detectForVideo = vi.fn(() => ({ landmarks: [createDefaultSkeleton()] }));
    mockCreateFromOptions.mockResolvedValue({
      detectForVideo,
      setOptions: vi.fn((opts) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        setCalls.push(opts.numPoses);
        const g = deferred();
        gates.push(g);
        return g.promise.finally(() => {
          inFlight -= 1;
        });
      })
    });

    const loader = await import("../src/services/mediapipeTasksLoader.js");
    await loader.loadMediapipeTasksVision();
    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});
    const video = makeReadyVideo();

    const pAdv = mp.setVideoEngineProfile("advanced");
    expect(mp.detectPosesOnVideo(video, 100)).toEqual([]);
    expect(detectForVideo).not.toHaveBeenCalled();

    await flushMicrotasks();
    expect(setCalls).toEqual([3]);
    expect(inFlight).toBe(1);

    const pBasic = mp.setVideoEngineProfile("basic");
    await flushMicrotasks();
    expect(setCalls).toEqual([3]);
    expect(inFlight).toBe(1);

    gates[0].resolve(undefined);
    await flushMicrotasks();
    expect(setCalls).toEqual([3, 1]);
    expect(mp.detectPosesOnVideo(video, 200)).toEqual([]);
    expect(detectForVideo).not.toHaveBeenCalled();

    gates[1].resolve(undefined);
    await Promise.all([pAdv, pBasic]);
    expect(maxInFlight).toBe(1);
    expect(mp.detectPosesOnVideo(video, 300)).toHaveLength(1);
    expect(detectForVideo).toHaveBeenCalledTimes(1);
  });

  it("serializes detectPoseOnImage with parallel setVideoEngineProfile without conflicts", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    /** @type {Array<Record<string, unknown>>} */
    const opsLog = [];
    const liteGate = deferred();

    mockCreateFromOptions.mockImplementation(async (_vision, opts) => {
      if (opts.runningMode === "IMAGE") {
        return { detect: vi.fn(() => ({ landmarks: [createDefaultSkeleton()] })) };
      }
      return {
        detectForVideo: vi.fn(() => ({ landmarks: [createDefaultSkeleton()] })),
        detect: vi.fn(() => ({ landmarks: [createDefaultSkeleton()] })),
        setOptions: vi.fn(async (nextOpts) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          opsLog.push(nextOpts);
          if (nextOpts.runningMode === "IMAGE") await liteGate.promise;
          inFlight -= 1;
        })
      };
    });

    const loader = await import("../src/services/mediapipeTasksLoader.js");
    await loader.loadMediapipeTasksVision();
    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});

    const img = /** @type {HTMLImageElement} */ (
      /** @type {unknown} */ ({ naturalWidth: 400, naturalHeight: 500 })
    );
    const pImg = mp.detectPoseOnImage(img);
    const pProf = mp.setVideoEngineProfile("advanced");
    await flushMicrotasks();
    expect(opsLog.map((o) => o.runningMode)).toEqual(["IMAGE"]);

    liteGate.resolve(undefined);
    const [detected] = await Promise.all([pImg, pProf]);
    expect(detected).toHaveLength(33);
    expect(maxInFlight).toBe(1);
    expect(opsLog.map((o) => [o.runningMode, o.numPoses])).toEqual([
      ["IMAGE", 1],
      ["VIDEO", 3]
    ]);
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 400)).toHaveLength(1);
  });

  it("catches up profile changes during initPoseLandmarker before publishing landmarker", async () => {
    const initGate = deferred();
    const setGate1 = deferred();
    const setGate2 = deferred();
    /** @type {number[]} */
    const setCalls = [];
    const detectForVideo = vi.fn(() => ({ landmarks: [createDefaultSkeleton()] }));
    const created = {
      detectForVideo,
      setOptions: vi.fn((opts) => {
        setCalls.push(opts.numPoses);
        return setCalls.length === 1 ? setGate1.promise : setGate2.promise;
      })
    };
    mockCreateFromOptions.mockImplementation(() => initGate.promise);

    const loader = await import("../src/services/mediapipeTasksLoader.js");
    await loader.loadMediapipeTasksVision();
    const mp = await import("../src/services/mediapipeService.js");
    const statuses = /** @type {string[]} */ ([]);
    const pInit = mp.initPoseLandmarker((s) => statuses.push(s));
    await flushMicrotasks();

    await mp.setVideoEngineProfile("advanced");
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 50)).toEqual([]);

    initGate.resolve(created);
    await flushMicrotasks();
    expect(setCalls).toEqual([3]);
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 60)).toEqual([]);

    await mp.setVideoEngineProfile("basic");
    setGate1.resolve(undefined);
    await flushMicrotasks();
    expect(setCalls).toEqual([3, 1]);
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 70)).toEqual([]);

    setGate2.resolve(undefined);
    await pInit;
    expect(statuses).toEqual(["loading", "gpu"]);
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 80)).toHaveLength(1);
  });

  it("recovers queue and tracking after setOptions error and allows retrying same profile", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const setOptions = vi
      .fn()
      .mockRejectedValueOnce(new Error("setOptions boom"))
      .mockResolvedValueOnce(undefined);
    const detectForVideo = vi.fn(() => ({ landmarks: [createDefaultSkeleton()] }));
    mockCreateFromOptions.mockResolvedValue({ setOptions, detectForVideo });

    const loader = await import("../src/services/mediapipeTasksLoader.js");
    await loader.loadMediapipeTasksVision();
    const mp = await import("../src/services/mediapipeService.js");
    await mp.initPoseLandmarker(() => {});

    await mp.setVideoEngineProfile("advanced");
    expect(warnSpy).toHaveBeenCalled();
    expect(mp.getVideoEngineNumPoses()).toBe(1);
    expect(mp.detectPosesOnVideo(makeReadyVideo(), 100)).toHaveLength(1);

    await mp.setVideoEngineProfile("advanced");
    expect(setOptions).toHaveBeenCalledTimes(2);
    expect(mp.getVideoEngineNumPoses()).toBe(3);
  });
});
