/** Оркестратор пост-скоринга серии (`[2.2]`) и автоперехода плейлиста (`[3.1]`). */
import { selectBestBurstShot } from "../core/burstPostScoreLogic.js";
import { BURST_SHOT_COUNT } from "../core/constants.js";
import { t } from "../core/i18n.js";
import {
  buildPlaylistUiSnapshot,
  PLAYLIST_AUTO_ADVANCE_MS,
  resolvePlaylistPostShotAction
} from "../core/playlistSessionLogic.js";
import { resolveEffectiveVoiceLang } from "../core/settingsLogic.js";
import { isSilhouetteTrackingMode } from "../core/trackingModeLogic.js";
import { PLAYLIST_HINT_DICTIONARY, resolveVoiceHintText } from "../core/voiceHintsCatalog.js";
import {
  playBurstBestChime,
  playPlaylistAdvanceStep,
  playPlaylistCompleteChord
} from "../services/audioFxV13.js";
import { speakRussianHint } from "../services/audioVoiceService.js";
import { sampleVideoBurstSharpness } from "../services/burstSharpnessService.js";
import { annotateBurstGroup, getState, setPoseQueueIndex } from "../state/store.js";

/**
 * @typedef {"capturing" | "scoring" | "result" | "all_failed"} BurstPillPhase
 * @typedef {{ phase: BurstPillPhase, completed: number, total: number, bestBurstIndex?: number | null }} BurstPillStatus
 * @typedef {{ phase: "advancing" | "completed", text: string, nextIndex?: number }} PlaylistBannerState
 * @typedef {"off" | "idle" | "capturing" | "done"} BurstRingMode
 * @typedef {{
 *   isCameraViewActive: () => boolean,
 *   getState?: typeof getState,
 *   setPoseQueueIndex?: typeof setPoseQueueIndex,
 *   annotateBurstGroup?: typeof annotateBurstGroup,
 *   setBurstStatus?: (status: BurstPillStatus | null) => void,
 *   setBurstRingState?: (mode: BurstRingMode, completedCount?: number) => void,
 *   setBurstThumbCount?: (count: number) => void,
 *   setPlaylistBanner?: (banner: PlaylistBannerState | null) => void,
 *   onAutoAdvancePose?: (nextIndex: number, dir: 1 | -1) => void,
 *   speakHint?: (text: string, hintId: import("../core/voiceHintsCatalog.js").PlaylistBurstHintId) => void
 * }} CameraBurstPlaylistFlowDeps
 */

export const BURST_RESULT_PILL_MS = 2400;
const PLAYLIST_VOICE_DELAY_SINGLE_MS = 240;
export const PLAYLIST_VOICE_DELAY_BURST_MS = 580;

/** @param {CameraBurstPlaylistFlowDeps} deps */
export function createCameraBurstPlaylistFlow(deps) {
  const [readState, applyIdx, annotate] = [
    deps.getState || getState,
    deps.setPoseQueueIndex || setPoseQueueIndex,
    deps.annotateBurstGroup || annotateBurstGroup
  ];
  let advanceToken = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let advanceTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let voiceTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let burstPillTimer = null;
  /** @type {import("../core/playlistSessionLogic.js").PlaylistPhase} */
  let playlistPhase = "active";

  const clearBurstTimer = () => {
    if (burstPillTimer !== null) clearTimeout(burstPillTimer);
    burstPillTimer = null;
  };
  const clearBurstStatus = (resetRing = true) => {
    clearBurstTimer();
    deps.setBurstStatus?.(null);
    if (resetRing) {
      const st = readState();
      const ringMode =
        st.settings.captureMode === "burst" && Boolean(st.activeReference) ? "idle" : "off";
      deps.setBurstRingState?.(ringMode, 0);
    }
  };
  const cancelPlaylistAdvance = (clearBanner = true) => {
    advanceToken += 1;
    if (advanceTimer !== null) clearTimeout(advanceTimer);
    advanceTimer = null;
    if (voiceTimer !== null) clearTimeout(voiceTimer);
    voiceTimer = null;
    playlistPhase = "active";
    if (clearBanner) deps.setPlaylistBanner?.(null);
  };

  /** @param {string} text @param {import("../core/voiceHintsCatalog.js").PlaylistBurstHintId} hintId */
  const emitVoice = (text, hintId) => {
    if (deps.speakHint) return void deps.speakHint(text, hintId);
    const st = readState();
    if (!st.settings.voiceHints && !st.settings.voice) return;
    const lang = resolveEffectiveVoiceLang(st.settings);
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const spoken = lang === "RU" ? "" : resolveVoiceHintText(hintId, text, lang);
    speakRussianHint(spoken, true, now, 0, hintId, true, lang);
  };

  /** @param {string} text @param {import("../core/voiceHintsCatalog.js").PlaylistBurstHintId} hintId @param {number} token @param {number} delayMs */
  const schedulePlaylistVoice = (text, hintId, token, delayMs) => {
    if (voiceTimer !== null) clearTimeout(voiceTimer);
    voiceTimer = setTimeout(() => {
      voiceTimer = null;
      if (token !== advanceToken || !deps.isCameraViewActive()) return;
      emitVoice(text, hintId);
    }, delayMs);
  };

  const scheduleBurstHide = () => {
    clearBurstTimer();
    burstPillTimer = setTimeout(() => {
      burstPillTimer = null;
      clearBurstStatus(true);
    }, BURST_RESULT_PILL_MS);
  };

  /** @param {boolean} [isBurst] @returns {boolean} */
  function schedulePlaylistPostShot(isBurst = false) {
    if (!deps.isCameraViewActive()) return false;
    const st = readState();
    if (!st.activeReference || st.runtime.cameraError) return false;
    const act = resolvePlaylistPostShotAction(st.poseQueue, st.poseQueueIndex);
    if (act.action === "none") return false;
    cancelPlaylistAdvance(false);
    const token = ++advanceToken;
    const voiceDelayMs = isBurst ? PLAYLIST_VOICE_DELAY_BURST_MS : PLAYLIST_VOICE_DELAY_SINGLE_MS;
    if (act.action === "complete") {
      playlistPhase = "completed";
      deps.setPlaylistBanner?.({ phase: "completed", text: t("pl.complete", st.settings.lang) });
      playPlaylistCompleteChord(false);
      schedulePlaylistVoice(
        PLAYLIST_HINT_DICTIONARY.playlist_complete,
        "playlist_complete",
        token,
        voiceDelayMs
      );
      return true;
    }
    const snap = buildPlaylistUiSnapshot({
      poseQueue: st.poseQueue,
      poseQueueIndex: st.poseQueueIndex,
      poses: [...(st.savedCalibrations || []), ...(st.presets || [])],
      myPacks: st.myPacks,
      phase: "advancing",
      activeRef: st.activeReference,
      lang: st.settings.lang
    });
    playlistPhase = "advancing";
    deps.setPlaylistBanner?.({
      phase: "advancing",
      text: snap.bannerText,
      nextIndex: act.nextIndex
    });
    playPlaylistAdvanceStep(false);
    schedulePlaylistVoice(
      PLAYLIST_HINT_DICTIONARY.playlist_next_pose,
      "playlist_next_pose",
      token,
      voiceDelayMs
    );
    advanceTimer = setTimeout(() => {
      advanceTimer = null;
      if (token !== advanceToken || !deps.isCameraViewActive()) return;
      clearBurstStatus(true);
      playlistPhase = "active";
      deps.setPlaylistBanner?.(null);
      applyIdx(act.nextIndex);
      deps.onAutoAdvancePose?.(act.nextIndex, 1);
    }, PLAYLIST_AUTO_ADVANCE_MS);
    return true;
  }

  /** @param {number} savedCount @param {readonly import("./cameraBurstRunner.js").BurstCapturedFrameInfo[] | undefined} [frames] @param {string} [groupIdArg] */
  function handleBurstFinished(savedCount, frames = [], groupIdArg = "") {
    clearBurstTimer();
    const valid = Array.isArray(frames)
      ? frames.filter((f) => Boolean(f && f.saved && f.shotId))
      : [];
    if (savedCount >= 2 && valid.length >= 2) {
      const sel = selectBestBurstShot(
        groupIdArg || valid[0].burstGroupId || "",
        valid.map((f) => ({ ...f, shotId: /** @type {string} */ (f.shotId) }))
      );
      const count = sel.frames.length;
      if (sel.bestShotId && sel.burstGroupId) {
        annotate(sel.burstGroupId, sel.bestShotId, count, sel.scoreByShotId);
      }
      deps.setBurstThumbCount?.(count);
      deps.setBurstRingState?.("done", count);
      if (sel.allFailed) {
        deps.setBurstStatus?.({ phase: "all_failed", completed: count, total: count });
        scheduleBurstHide();
        return { selection: sel, playlistScheduled: false };
      }
      playBurstBestChime(false);
      deps.setBurstStatus?.({
        phase: "result",
        completed: count,
        total: count,
        bestBurstIndex: sel.bestBurstIndex
      });
      scheduleBurstHide();
      return { selection: sel, playlistScheduled: schedulePlaylistPostShot(true) };
    }
    deps.setBurstThumbCount?.(0);
    clearBurstStatus(true);
    return {
      selection: null,
      playlistScheduled: savedCount > 0 ? schedulePlaylistPostShot(false) : false
    };
  }

  const deactivate = () => {
    cancelPlaylistAdvance(true);
    clearBurstTimer();
    deps.setBurstStatus?.(null);
    deps.setBurstRingState?.("off", 0);
    deps.setBurstThumbCount?.(0);
  };

  return {
    onBurstProgress: (completed, total = BURST_SHOT_COUNT) => {
      clearBurstTimer();
      cancelPlaylistAdvance(true);
      deps.setBurstRingState?.("capturing", completed);
      deps.setBurstStatus?.({ phase: "capturing", completed, total });
    },
    onBurstScoringStart: (saved, total = BURST_SHOT_COUNT) => {
      clearBurstTimer();
      deps.setBurstStatus?.({ phase: "scoring", completed: saved, total });
    },
    handleBurstFinished,
    handleSingleShotFinished: () => (deps.setBurstThumbCount?.(0), schedulePlaylistPostShot()),
    schedulePlaylistPostShot,
    onManualPoseStep: () => (cancelPlaylistAdvance(true), clearBurstStatus(true)),
    cancelPlaylistAdvance,
    clearBurstStatus,
    deactivate,
    cleanup: deactivate,
    getPlaylistPhase: () => playlistPhase
  };
}

/**
 * Выполняет один кадр серии `burst`: синхронно замеряет резкость (`96×96`),
 * читает кэш blendshapes, вызывает `takeShot` и возвращает `BurstCapturedFrameInfo` или `boolean`.
 * @param {{
 *   video?: HTMLVideoElement | null,
 *   cameraAdapter?: import("../core/cameraAdapterTypes.js").CameraSessionAdapter | null,
 *   getUserLandmarks: () => import("../core/types.js").JointPoint[] | null,
 *   getLastFaceBlendshapes: (now?: number) => { blendshapes: import("../core/faceTypes.js").FaceBlendshapeCategory[] | null, timestampMs: number } | null,
 *   takeShot: ReturnType<import("./cameraShotCapture.js").createCameraShotCapture>["takeShot"],
 *   buildFlashContext: (skipFlash: boolean) => import("./cameraShotCapture.js").ShotFlashContext
 * }} deps
 * @returns {import("./cameraBurstRunner.js").CameraBurstRunnerDeps["capture"]}
 */
export function createBurstFrameCapture(deps) {
  return async (s, m, g, skip, burstMeta) => {
    const sharpness = deps.cameraAdapter
      ? deps.cameraAdapter.sampleBurstSharpness(deps.getUserLandmarks())
      : sampleVideoBurstSharpness(deps.video, deps.getUserLandmarks());
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const blendshapes = deps.getLastFaceBlendshapes(now)?.blendshapes ?? null;
    let capturedShotId = "";
    const saved = await deps.takeShot(s, m, g, deps.buildFlashContext(skip), {
      burstMeta: burstMeta ?? null,
      onShotRecord: (shot) => {
        capturedShotId = shot.id;
      }
    });
    if (!burstMeta) return saved;
    const activeRef = getState().activeReference;
    return {
      saved,
      shotId: capturedShotId || undefined,
      burstGroupId: burstMeta.burstGroupId,
      burstIndex: burstMeta.burstIndex,
      poseScore: s,
      hasPoseScore: Boolean(activeRef && !isSilhouetteTrackingMode(activeRef)),
      sharpness,
      blendshapes
    };
  };
}
