import { formatRoleCameraHint } from "../core/cameraRoleLogic.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import { resolveFrameHudAndSpeech } from "./cameraFrameOverlayDraw.js";
import { isCameraPanelOpen } from "./cameraPanelWatch.js";

/**
 * Обрабатывает кадр в не-трекинговом состоянии (`silhouette` / `waiting`):
 * сбрасывает гейты/парктроник и обновляет HUD.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   feedback: ReturnType<import("./cameraFrameFeedback.js").createCameraFrameFeedback>,
 *   gates: ReturnType<import("./cameraFrameGates.js").createCameraFrameGates>,
 *   state: import("../core/types.js").AppState,
 *   decision: any,
 *   mirrorCamera: boolean
 * }} input
 */
export function applyNonTrackingCameraFrame(input) {
  const { cameraView, feedback, gates, state: st, decision, mirrorCamera } = input;
  feedback.reset(Boolean(decision.shouldResetProximity));
  if (decision.mode === "silhouette") {
    gates.resetForFree();
  } else {
    gates.resetForWaiting();
    cameraView.evaluateSpotAnchorFrame?.({ userLandmarks: null, mirrorCamera });
  }
  const waitingHint =
    decision.mode === "waiting"
      ? formatRoleCameraHint(decision.hint, st.settings.shootingRole, "waiting")
      : "";
  cameraView.updateHud(0, waitingHint, 0, decision.mode === "waiting" ? "waiting" : "free");
}

/**
 * Применяет финальный HUD, парктроник и вычисляет реплику для голосового канала.
 * @param {{
 *   cameraView: ReturnType<import("./screens/cameraScreen.js").createCameraScreen>,
 *   feedback: ReturnType<import("./cameraFrameFeedback.js").createCameraFrameFeedback>,
 *   state: import("../core/types.js").AppState,
 *   decision: any,
 *   resolvedHint: { hint: string, hintId: string, isPitchHint: boolean },
 *   shouldSpeakHint: boolean,
 *   gazeVoiceHint: { hint: string, hintId: "gaze_look_lens" } | null,
 *   anchorDrift: import("../core/spotAnchorLogic.js").SpotAnchorDriftState | null,
 *   gateBlocked: boolean,
 *   suppressFeedback: boolean
 * }} input
 */
export function applyCameraFrameHudAndFeedback(input) {
  const {
    cameraView,
    feedback,
    state: st,
    decision,
    resolvedHint,
    shouldSpeakHint,
    gazeVoiceHint,
    anchorDrift,
    gateBlocked,
    suppressFeedback
  } = input;

  const { displayHint, activeSpeech } = resolveFrameHudAndSpeech({
    anchorDrift,
    gateBlocked,
    resolvedHint,
    shouldSpeakHint,
    gazeVoiceHint,
    hasVoicePresence: Boolean(decision.hasVoicePresence),
    suppressFeedback
  });

  const roleHint = resolvedHint.isPitchHint
    ? displayHint
    : formatRoleCameraHint(displayHint, st.settings.shootingRole, decision.trackingState);
  cameraView.updateHud(decision.score, roleHint, st.runtime.holdMs, decision.trackingState);

  feedback.applyFrameFeedback({
    suppressFeedback,
    score: decision.score,
    threshold: st.settings.threshold,
    parktronic: st.settings.parktronic,
    shouldPingProximity: decision.shouldPingProximity
  });

  const speechBlocked = st.currentScreen !== "camera" || isCameraPanelOpen(cameraView);
  if (speechBlocked) cancelSpeech();
  return { speechBlocked, activeSpeech };
}
