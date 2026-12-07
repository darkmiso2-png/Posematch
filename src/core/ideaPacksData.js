import { EDITABLE_JOINTS, FRAMING_LABELS } from "./constants.js";
import { IDEA_PACK_SPECS_A } from "./ideaPacksCatalogA.js";
import { IDEA_PACK_SPECS_B } from "./ideaPacksCatalogB.js";
import { buildFullPose, cloneLandmarks } from "./poseMath.js";

/** @type {readonly [import("./ideasTypes.js").IdeaFilter, string][]} */
export const IDEA_FILTERS = [
  ["all", "Все"],
  ["street", "Улица"],
  ["cafe", "Кофейня"],
  ["portrait", "Портрет"],
  ["home", "Дома"],
  ["couple", "Вдвоём"]
];

/**
 * Преобразует плоские 13 пар координат [0..100] в 33 точки MediaPipe PoseLandmarker.
 * @param {string} coords
 * @returns {import("./types.js").JointPoint[]}
 */
function buildLandmarksFromCoords(coords) {
  const nums = coords.split(",").map(Number);
  /** @type {Record<number, [number, number, number?]>} */
  const pts = {};
  for (let i = 0; i < EDITABLE_JOINTS.length; i += 1) {
    const jointIdx = EDITABLE_JOINTS[i];
    const x = (Number.isFinite(nums[i * 2]) ? nums[i * 2] : 50) / 100;
    const y = (Number.isFinite(nums[i * 2 + 1]) ? nums[i * 2 + 1] : 50) / 100;
    pts[jointIdx] = [x, y, 1];
  }
  return buildFullPose(pts);
}

/**
 * Собирает объект PoseReference из компактной спецификации идеи/демо-позы.
 * @param {import("./ideasTypes.js").IdeaPoseSpec} spec
 * @returns {import("./types.js").PoseReference}
 */
function buildIdeaPose(spec) {
  const landmarks = buildLandmarksFromCoords(spec.coords);
  const category =
    spec.framing === "closeup" ? "portrait" : spec.framing === "waist" ? "portrait" : "fullbody";
  return {
    id: spec.id,
    name: spec.title,
    source: "preset",
    category,
    framing: spec.framing,
    framingLabel: FRAMING_LABELS[spec.framing] || FRAMING_LABELS.full,
    favorite: false,
    isCustom: false,
    imageDataUrl: "",
    ...(spec.photoUrl ? { photoUrl: spec.photoUrl } : {}),
    bg: spec.bg,
    aspect: 0.75,
    landmarks,
    autoLandmarks: cloneLandmarks(landmarks),
    autoDetected: true,
    createdAt: 0
  };
}

/**
 * Собирает подборку IdeaPack и синхронизирует `poseCount` с реальным числом превью в `poses`.
 * @param {import("./ideasTypes.js").IdeaPackSpec} spec
 * @returns {import("./ideasTypes.js").IdeaPack}
 */
function buildIdeaPack(spec) {
  const poses = spec.poses.map(buildIdeaPose);
  return {
    id: spec.id,
    title: spec.title,
    poseCount: poses.length,
    framingSummary: spec.framingSummary,
    description: spec.description,
    author: spec.author,
    ...(spec.authorHandle ? { authorHandle: spec.authorHandle } : {}),
    ...(spec.authorStyle ? { authorStyle: spec.authorStyle } : {}),
    priceRub: spec.priceRub,
    ...(spec.isHero ? { isHero: spec.isHero } : {}),
    ...(spec.heroBadge ? { heroBadge: spec.heroBadge } : {}),
    tags: [...spec.tags],
    accentBg: spec.accentBg,
    ...(spec.coverPhotoUrl ? { coverPhotoUrl: spec.coverPhotoUrl } : {}),
    ...(spec.photoPosition ? { photoPosition: spec.photoPosition } : {}),
    poses
  };
}

/** @type {readonly import("./ideasTypes.js").IdeaPack[]} */
export const IDEA_PACKS = [...IDEA_PACK_SPECS_A, ...IDEA_PACK_SPECS_B].map(buildIdeaPack);

/** @type {readonly import("./ideasTypes.js").IdeaPoseSpec[]} */
const DEMO_REFERENCE_SPECS = [
  {
    id: "demo-window",
    title: "У окна",
    framing: "waist",
    photoUrl: "./assets/images/pose-chair-sit.webp",
    bg: "radial-gradient(circle at 78% 20%, rgba(253,230,138,0.18), transparent 46%), radial-gradient(circle at 20% 78%, rgba(199,210,254,0.20), transparent 52%), linear-gradient(158deg,#222836,#10131A)",
    coords: "51,16,34,33,66,35,24,50,74,52,40,44,63,66,39,68,62,68,38,86,63,86,38,96,63,96"
  },
  {
    id: "demo-soft-tilt",
    title: "Мягкий наклон",
    framing: "closeup",
    photoUrl: "./assets/images/pose-closeup-portrait.webp",
    bg: "radial-gradient(circle at 30% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 76% 78%, rgba(153,246,228,0.18), transparent 50%), linear-gradient(156deg,#242A39,#10131B)",
    coords: "54,24,28,46,73,49,21,71,80,71,43,38,63,76,35,82,66,82,35,93,66,93,35,98,66,98"
  },
  {
    id: "demo-light-step",
    title: "Лёгкий шаг",
    framing: "full",
    photoUrl: "./assets/images/pose-in-motion.webp",
    bg: "radial-gradient(circle at 70% 22%, rgba(153,246,228,0.20), transparent 46%), radial-gradient(circle at 26% 76%, rgba(199,210,254,0.22), transparent 52%), linear-gradient(162deg,#212736,#10131A)",
    coords: "49,13,36,27,62,28,28,41,71,40,26,54,74,51,42,52,57,52,36,72,64,71,30,92,71,90"
  }
];

/** @type {readonly import("./types.js").PoseReference[]} */
export const DEMO_REFERENCE_POSES = DEMO_REFERENCE_SPECS.map(buildIdeaPose);
