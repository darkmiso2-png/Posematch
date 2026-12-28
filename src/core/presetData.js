import { FRAMING_LABELS } from "./constants.js";
import {
  decodeStockPhotoLandmarks,
  getStockPhotoAspect,
  getStockPhotoFaceData
} from "./stockPhotoCatalog.js";

/**
 * Собирает встроенный пресет с точными Heavy+FlipTTA координатами и реальным aspect из каталога.
 * @param {Omit<import("./types.js").PresetDefinition, "aspect" | "framingLabel" | "landmarks">} spec
 * @returns {import("./types.js").PresetDefinition}
 */
function buildPresetDefinition(spec) {
  return {
    ...spec,
    framingLabel: FRAMING_LABELS[spec.framing],
    aspect: getStockPhotoAspect(spec.photoUrl),
    landmarks: decodeStockPhotoLandmarks(spec.photoUrl, spec.framing)
  };
}

/** @type {readonly import("./types.js").PresetDefinition[]} */
export const PRESET_DEFINITIONS = [
  buildPresetDefinition({
    id: "stand-straight",
    name: "Стоя прямо",
    badge: "Пресет 1",
    category: "fullbody",
    framing: "full",
    favorite: false,
    bg: "radial-gradient(circle at 72% 20%, rgba(199,210,254,0.22), transparent 45%), radial-gradient(circle at 22% 78%, rgba(153,246,228,0.16), transparent 52%), linear-gradient(160deg,#202633,#10131A)",
    photoUrl: "./assets/images/pose-stand-straight.webp",
    photoPosition: "50% 18%",
    accent: "#99f6e4"
  }),
  buildPresetDefinition({
    id: "half-turn",
    name: "Полоборота",
    badge: "Пресет 2",
    category: "fullbody",
    framing: "full",
    favorite: false,
    bg: "radial-gradient(circle at 26% 22%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 78% 74%, rgba(253,230,138,0.11), transparent 50%), linear-gradient(164deg,#222735,#11141B)",
    photoUrl: "./assets/images/pose-half-turn.webp",
    photoPosition: "50% 16%",
    accent: "#c7d2fe",
    targetPitchDeg: -15
  }),
  buildPresetDefinition({
    id: "wall-lean",
    name: "Опора на стену",
    badge: "Пресет 3",
    category: "fullbody",
    framing: "full",
    favorite: false,
    bg: "radial-gradient(circle at 74% 22%, rgba(153,246,228,0.20), transparent 44%), radial-gradient(circle at 22% 76%, rgba(199,210,254,0.20), transparent 50%), linear-gradient(156deg,#1F2634,#10131A)",
    photoUrl: "./assets/images/pose-wall-lean.webp",
    photoPosition: "50% 18%",
    accent: "#99f6e4",
    targetPitchDeg: -15
  }),
  buildPresetDefinition({
    id: "chair-sit",
    name: "Сидя на стуле",
    badge: "Пресет 4",
    category: "portrait",
    framing: "waist",
    favorite: false,
    bg: "radial-gradient(circle at 30% 24%, rgba(153,246,228,0.20), transparent 46%), radial-gradient(circle at 74% 80%, rgba(199,210,254,0.18), transparent 50%), linear-gradient(158deg,#1E2632,#101319)",
    photoUrl: "./assets/images/pose-chair-sit.webp",
    photoPosition: "50% 20%",
    accent: "#fde68a",
    targetPitchDeg: 15
  }),
  buildPresetDefinition({
    id: "in-motion",
    name: "В движении",
    badge: "Пресет 5",
    category: "dynamic",
    framing: "full",
    favorite: false,
    bg: "radial-gradient(circle at 28% 20%, rgba(199,210,254,0.22), transparent 46%), radial-gradient(circle at 76% 74%, rgba(153,246,228,0.18), transparent 52%), linear-gradient(160deg,#232836,#11141B)",
    photoUrl: "./assets/images/pose-in-motion.webp",
    photoPosition: "50% 18%",
    accent: "#c7d2fe",
    targetPitchDeg: -15
  }),
  buildPresetDefinition({
    id: "closeup-portrait",
    name: "Крупный портрет",
    badge: "Пресет 6",
    category: "portrait",
    framing: "closeup",
    favorite: false,
    bg: "radial-gradient(circle at 70% 24%, rgba(199,210,254,0.24), transparent 46%), radial-gradient(circle at 24% 80%, rgba(153,246,228,0.18), transparent 50%), linear-gradient(155deg,#232938,#11141B)",
    photoUrl: "./assets/images/pose-closeup-portrait.webp",
    photoPosition: "50% 24%",
    accent: "#fda4af",
    targetPitchDeg: 0,
    recommendedTrackingMode: "face",
    faceGuideStyle: "oval",
    faceData: getStockPhotoFaceData("./assets/images/pose-closeup-portrait.webp")
  })
];
