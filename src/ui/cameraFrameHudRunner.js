import { formatRoleCameraHint } from "../core/cameraRoleLogic.js";
import { t } from "../core/i18n.js";
import { resolveEffectiveVoiceLang } from "../core/legacyMigrationLogic.js";
import { VOICE_HINTS_CATALOG, resolveVoiceHintText } from "../core/voiceHintsCatalog.js";
import { cancelSpeech } from "../services/audioVoiceService.js";
import { resolveFrameHudAndSpeech } from "./cameraFrameOverlayDraw.js";
import { isCameraPanelOpen } from "./cameraPanelWatch.js";

/**
 * Локализует текст HUD-подсказки по `uiLang`, не затрагивая язык голосовой озвучки (`AC-514`).
 * @param {string} hintId
 * @param {string} rawHint
 * @param {import("../core/types.js").UiLang} uiLang
 * @returns {string}
 */
function localizeHudHint(hintId, rawHint, uiLang) {
  if (!rawHint && !hintId) return "";
  if (rawHint === "Снимок сохранён!" || rawHint === "Shot saved!") {
    return t("cam.shotSaved", uiLang);
  }
  if (hintId && Object.prototype.hasOwnProperty.call(VOICE_HINTS_CATALOG, hintId)) {
    return resolveVoiceHintText(
      /** @type {import("../core/voiceHintsCatalog.js").AnyVoiceHintId} */ (hintId),
      rawHint,
      uiLang
    );
  }
  if (rawHint === "Встань в кадр") return t("cam.hud.enterFrame", uiLang);
  return rawHint;
}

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
  const uiLang = st.settings.lang || "RU";
  feedback.reset(Boolean(decision.shouldResetProximity));
  if (decision.mode === "silhouette") {
    gates.resetForFree();
  } else {
    gates.resetForWaiting();
    cameraView.evaluateSpotAnchorFrame?.({ userLandmarks: null, mirrorCamera });
  }
  const waitingRaw =
    decision.mode === "waiting"
      ? localizeHudHint(decision.hintId || "", decision.hint || "", uiLang)
      : "";
  const waitingHint =
    decision.mode === "waiting"
      ? formatRoleCameraHint(waitingRaw, st.settings.shootingRole, "waiting", uiLang)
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

  const uiLang = st.settings.lang || "RU";
  const voiceLang = resolveEffectiveVoiceLang({
    lang: st.settings.lang,
    hintLang: st.settings.hintLang
  });
  const { displayHint, displayHintId, activeSpeech } = resolveFrameHudAndSpeech({
    anchorDrift,
    gateBlocked,
    resolvedHint,
    shouldSpeakHint,
    gazeVoiceHint,
    hasVoicePresence: Boolean(decision.hasVoicePresence),
    suppressFeedback
  });

  const localizedHint = localizeHudHint(displayHintId, displayHint, uiLang);
  const roleHint = resolvedHint.isPitchHint
    ? localizedHint
    : formatRoleCameraHint(localizedHint, st.settings.shootingRole, decision.trackingState, uiLang);
  cameraView.updateHud(decision.score, roleHint, st.runtime.holdMs, decision.trackingState);

  feedback.applyFrameFeedback({
    suppressFeedback,
    score: decision.score,
    threshold: st.settings.threshold,
    parktronic: st.settings.parktronic,
    shouldPingProximity: decision.shouldPingProximity
  });

  const canonicalRu =
    voiceLang === "RU" &&
    activeSpeech?.id &&
    Object.prototype.hasOwnProperty.call(VOICE_HINTS_CATALOG, activeSpeech.id)
      ? VOICE_HINTS_CATALOG[
          /** @type {import("../core/voiceHintsCatalog.js").AnyVoiceHintId} */ (activeSpeech.id)
        ]
      : "";
  const finalSpeech = activeSpeech
    ? {
        ...activeSpeech,
        text: canonicalRu || resolveVoiceHintText(activeSpeech.id, activeSpeech.text, voiceLang)
      }
    : null;

  const speechBlocked = st.currentScreen !== "camera" || isCameraPanelOpen(cameraView);
  if (speechBlocked) cancelSpeech();
  return { speechBlocked, activeSpeech: finalSpeech };
}
