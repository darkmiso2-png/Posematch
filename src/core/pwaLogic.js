const CACHE_PREFIX = "posematch-";
export const SHELL_CACHE_NAME = "posematch-shell-v2";
export const CDN_CACHE_NAME = "posematch-cdn-v1";

/** @type {readonly string[]} */
export const ACTIVE_CACHE_NAMES = [SHELL_CACHE_NAME, CDN_CACHE_NAME];

/** @type {readonly string[]} */
const MEDIAPIPE_CDN_HOSTS = ["cdn.jsdelivr.net", "storage.googleapis.com"];

/** @type {readonly string[]} */
const EXCLUDED_PROTOCOLS = [
  "chrome-extension:",
  "moz-extension:",
  "blob:",
  "data:",
  "file:",
  "about:"
];

/** @type {readonly string[]} */
export const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./styles/tokens.css",
  "./styles/glass.css",
  "./styles/controls.css",
  "./styles/tabBar.css",
  "./styles/tabBarArmed.css",
  "./styles/squircle.css",
  "./styles/layout.css",
  "./styles/poses.css",
  "./styles/posesCards.css",
  "./styles/posesParity.css",
  "./styles/posesHeartFx.css",
  "./styles/posesSheets.css",
  "./styles/poseQrSheet.css",
  "./styles/ideas.css",
  "./styles/ideasHeroShelves.css",
  "./styles/ideasCards.css",
  "./styles/ideasParity.css",
  "./styles/ideasSheets.css",
  "./styles/posesMyPacks.css",
  "./styles/calibration.css",
  "./styles/calibrationTools.css",
  "./styles/calibrationParity.css",
  "./styles/camera.css",
  "./styles/cameraHeader.css",
  "./styles/cameraDock.css",
  "./styles/cameraStyleOverlay.css",
  "./styles/cameraFx.css",
  "./styles/cameraGuides.css",
  "./styles/cameraNoPose.css",
  "./styles/cameraParity.css",
  "./styles/cameraOverlays.css",
  "./styles/gallery.css",
  "./styles/galleryStage.css",
  "./styles/galleryXray.css",
  "./styles/settings.css",
  "./styles/settingsCards.css",
  "./styles/sheet.css",
  "./styles/mistLoader.css",
  "./assets/images/pose-stand-straight.webp",
  "./assets/images/pose-half-turn.webp",
  "./assets/images/pose-wall-lean.webp",
  "./assets/images/pose-chair-sit.webp",
  "./assets/images/pose-in-motion.webp",
  "./assets/images/pose-closeup-portrait.webp",
  "./assets/images/pose-idea-business-portrait.webp",
  "./assets/images/pose-idea-cafe-daylight.webp",
  "./assets/images/pose-idea-cinema-90s.webp",
  "./assets/images/pose-idea-couple-cafe.webp",
  "./assets/images/pose-idea-couple-frames.webp",
  "./assets/images/pose-idea-couple-home.webp",
  "./assets/images/pose-idea-editorial-closeup.webp",
  "./assets/images/pose-idea-espresso-minimal.webp",
  "./assets/images/pose-idea-golden-hour.webp",
  "./assets/images/pose-idea-home-mirror.webp",
  "./assets/images/pose-idea-home-morning.webp",
  "./assets/images/pose-idea-street-style.webp",
  "./assets/images/pose-idea-sub-cafe-sip.webp",
  "./assets/images/pose-idea-sub-cinema-coat.webp",
  "./assets/images/pose-idea-sub-couple-hug.webp",
  "./assets/images/pose-idea-sub-couple-walk.webp",
  "./assets/images/pose-idea-sub-golden-wind.webp",
  "./assets/images/pose-idea-sub-home-book.webp",
  "./src/core/anatomyChecks.js",
  "./src/core/anatomyValidator.js",
  "./src/core/blinkBlurGateLogic.js",
  "./src/core/bodyRatioRetargeting.js",
  "./src/core/cameraConstraintsLogic.js",
  "./src/core/calibrationFramingLogic.js",
  "./src/core/cameraFramePipeline.js",
  "./src/core/cameraFreeShotLogic.js",
  "./src/core/engineProfileLogic.js",
  "./src/core/engineTypes.js",
  "./src/core/faceExpressionAnalyzer.js",
  "./src/core/frameLightAnalyzer.js",
  "./src/core/ideaPacksCatalogA.js",
  "./src/core/ideaPacksCatalogB.js",
  "./src/core/ideaPacksData.js",
  "./src/core/ideasScreenLogic.js",
  "./src/core/ideasTypes.js",
  "./src/core/imageBorderCropLogic.js",
  "./src/core/legacyMigrationLogic.js",
  "./src/core/mistLoaderLogic.js",
  "./src/core/myPacksLogic.js",
  "./src/core/orientationSweepLogic.js",
  "./src/core/overlayGeometryLogic.js",
  "./src/core/photobomberGateLogic.js",
  "./src/core/pose3dAnalyzer.js",
  "./src/core/poseAutoTagger.js",
  "./src/core/poseNamingLogic.js",
  "./src/core/videoPreRotateLogic.js",
  "./src/core/visibilityMasking.js",
  "./src/core/voiceHintsCatalog.js",
  "./src/core/voiceHintsEn.js",
  "./src/services/cameraFlashService.js",
  "./src/services/cameraVideoAttach.js",
  "./src/services/faceLandmarkerService.js",
  "./src/services/frameLightSamplerService.js",
  "./src/services/imagePreprocessService.js",
  "./src/services/mediapipeOpQueue.js",
  "./src/services/mistLoaderAudio.js",
  "./src/services/myPacksService.js",
  "./src/services/shutterQualityGateService.js",
  "./src/services/speechUtteranceRunner.js",
  "./src/services/videoPreRotateService.js",
  "./src/state/myPacksActions.js",
  "./src/ui/cameraBurstRunner.js",
  "./src/ui/cameraFrameGates.js",
  "./src/ui/cameraShotCapture.js",
  "./src/ui/floatingTabBarArmed.js",
  "./src/ui/ghostSilhouetteRenderer.js",
  "./src/ui/ideasSheetHandlers.js",
  "./src/ui/ideasSheetViews.js",
  "./src/ui/mistLoader.js",
  "./src/ui/posesOptionsSheetView.js",
  "./src/ui/posesUploadSheetView.js",
  "./src/ui/screens/calibrationLoupeOverlay.js",
  "./src/ui/screens/calibrationScreenBindings.js",
  "./src/ui/screens/calibrationSilhouetteHelper.js",
  "./src/ui/screens/cameraFreeShotView.js",
  "./src/ui/screens/cameraHeaderHud.js",
  "./src/ui/screens/cameraNoPoseCard.js",
  "./src/ui/screens/cameraPointerBinder.js",
  "./src/ui/screens/cameraScreenBindings.js",
  "./src/ui/screens/cameraSeriesPeek.js",
  "./src/ui/screens/galleryScreenBindings.js",
  "./src/ui/screens/ideasDomBuilder.js",
  "./src/ui/screens/ideasMediaHelper.js",
  "./src/ui/screens/ideasScreen.js",
  "./src/ui/screens/ideasShelfBuilder.js",
  "./src/ui/screens/posesCardFx.js",
  "./src/ui/screens/posesMyPacksShelf.js",
  "./src/ui/screens/posesSeriesDock.js",
  "./src/ui/screens/posesShelfHelpers.js",
  "./src/ui/screens/settingsDataHelpers.js"
];

/**
 * @typedef {"network-first" | "cache-first" | "bypass"} CacheStrategy
 *
 * @typedef {Object} FetchClassification
 * @property {CacheStrategy} strategy
 * @property {string | null} cacheName
 */

/**
 * Классифицирует HTTP-запрос для Service Worker.
 * @param {{ method: string, url: string, appOrigin: string }} input
 * @returns {FetchClassification}
 */
export function classifyFetchRequest({ method, url, appOrigin }) {
  if (!method || method.toUpperCase() !== "GET") {
    return { strategy: "bypass", cacheName: null };
  }
  if (!url) {
    return { strategy: "bypass", cacheName: null };
  }

  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(url, appOrigin);
  } catch {
    return { strategy: "bypass", cacheName: null };
  }

  if (EXCLUDED_PROTOCOLS.includes(parsed.protocol)) {
    return { strategy: "bypass", cacheName: null };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { strategy: "bypass", cacheName: null };
  }
  if (parsed.origin === appOrigin) {
    return { strategy: "network-first", cacheName: SHELL_CACHE_NAME };
  }
  if (MEDIAPIPE_CDN_HOSTS.includes(parsed.hostname)) {
    return { strategy: "cache-first", cacheName: CDN_CACHE_NAME };
  }
  return { strategy: "bypass", cacheName: null };
}

/**
 * Возвращает только устаревшие кэши PoseMatch для удаления при activate.
 * @param {readonly string[]} cacheNames
 * @returns {string[]}
 */
export function getObsoleteCacheNames(cacheNames) {
  return cacheNames.filter(
    (name) => name.startsWith(CACHE_PREFIX) && !ACTIVE_CACHE_NAMES.includes(name)
  );
}

/**
 * Проверяет допустимость кэширования HTTP-ответа (без редиректов и opaque-ответов).
 * @param {{ status: number, redirected?: boolean, type?: string } | null | undefined} response
 * @returns {boolean}
 */
export function isCacheableResponse(response) {
  if (!response || response.status !== 200 || response.redirected) {
    return false;
  }
  return response.type === "basic" || response.type === "cors";
}

/**
 * Проверяет безопасность и допустимость регистрации Service Worker.
 * @param {{
 *   hasServiceWorker: boolean,
 *   isSecureContext: boolean,
 *   protocol: string,
 *   hostname: string
 * }} env
 * @returns {boolean}
 */
export function canRegisterServiceWorker(env) {
  if (!env.hasServiceWorker || !env.isSecureContext) {
    return false;
  }
  if (env.protocol === "https:") {
    return true;
  }
  if (env.protocol === "http:") {
    return env.hostname === "localhost" || env.hostname === "127.0.0.1" || env.hostname === "[::1]";
  }
  return false;
}
