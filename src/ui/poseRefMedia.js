import { BONE_CONNECTIONS, JOINT_VISIBILITY_THRESHOLD } from "../core/constants.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** @type {readonly number[]} */
const VISIBLE_KEYPOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/**
 * @param {string} tag
 * @param {Record<string, string>} attrs
 */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, v);
  }
  return node;
}

/**
 * Рисует компактный SVG-силуэт позы (без #34D399) при отсутствии фото или ошибке загрузки.
 * @param {readonly import("../core/types.js").JointPoint[] | undefined} landmarks
 * @param {boolean} [selected]
 * @returns {SVGSVGElement}
 */
function buildPoseSilhouetteSvg(landmarks, selected = false) {
  const svg = /** @type {SVGSVGElement} */ (
    svgEl("svg", {
      viewBox: "0 0 100 110",
      preserveAspectRatio: "xMidYMid meet",
      class: "pose-fallback-svg",
      "aria-hidden": "true"
    })
  );

  if (!landmarks || landmarks.length < 29) {
    return svg;
  }

  const strokeColor = selected ? "#FFFFFF" : "#F8FAFC";
  const boneOpacity = selected ? "0.92" : "0.66";
  const fillOpacity = selected ? "0.26" : "0.14";

  /** @param {number} idx */
  const isVis = (idx) => {
    const pt = landmarks[idx];
    return Boolean(pt) && (pt.visibility ?? 1) >= JOINT_VISIBILITY_THRESHOLD;
  };
  /** @param {number} idx */
  const pt = (idx) => ({
    x: (landmarks[idx]?.x ?? 0.5) * 100,
    y: (landmarks[idx]?.y ?? 0.5) * 105 + 2
  });

  if (isVis(11) && isVis(12) && isVis(23) && isVis(24)) {
    const lSh = pt(11);
    const rSh = pt(12);
    const rHip = pt(24);
    const lHip = pt(23);
    svg.appendChild(
      svgEl("polygon", {
        points: `${lSh.x.toFixed(1)},${lSh.y.toFixed(1)} ${rSh.x.toFixed(1)},${rSh.y.toFixed(1)} ${rHip.x.toFixed(1)},${rHip.y.toFixed(1)} ${lHip.x.toFixed(1)},${lHip.y.toFixed(1)}`,
        fill: strokeColor,
        "fill-opacity": fillOpacity
      })
    );
  }

  for (const { a, b } of BONE_CONNECTIONS) {
    if (!isVis(a) || !isVis(b)) continue;
    const p1 = pt(a);
    const p2 = pt(b);
    svg.appendChild(
      svgEl("line", {
        x1: p1.x.toFixed(1),
        y1: p1.y.toFixed(1),
        x2: p2.x.toFixed(1),
        y2: p2.y.toFixed(1),
        stroke: strokeColor,
        "stroke-opacity": boneOpacity,
        "stroke-width": "2.6",
        "stroke-linecap": "round"
      })
    );
  }

  if (isVis(0)) {
    const head = pt(0);
    svg.appendChild(
      svgEl("circle", {
        cx: head.x.toFixed(1),
        cy: head.y.toFixed(1),
        r: "6.5",
        fill: strokeColor,
        "fill-opacity": fillOpacity,
        stroke: strokeColor,
        "stroke-opacity": boneOpacity,
        "stroke-width": "1.8"
      })
    );
  }

  for (const idx of VISIBLE_KEYPOINTS) {
    if (!isVis(idx)) continue;
    const p = pt(idx);
    svg.appendChild(
      svgEl("circle", {
        cx: p.x.toFixed(1),
        cy: p.y.toFixed(1),
        r: "2.1",
        fill: selected ? "#FFFFFF" : "#DCE5F8",
        "fill-opacity": boneOpacity
      })
    );
  }

  return svg;
}

/**
 * Разрешает URL фото-референса (photoUrl -> imageUrl -> imageDataUrl).
 * @param {Pick<import("../core/types.js").PoseReference, "photoUrl" | "imageDataUrl"> & { imageUrl?: string }} pose
 * @returns {string}
 */
export function resolvePosePhotoSrc(pose) {
  return pose.photoUrl || pose.imageUrl || pose.imageDataUrl || "";
}

/**
 * @typedef {Object} PoseRefMediaOptions
 * @property {string} [src]
 * @property {string} alt
 * @property {import("../core/types.js").PoseFraming} [framing]
 * @property {string} [photoPosition]
 * @property {readonly import("../core/types.js").JointPoint[]} [landmarks]
 * @property {boolean} [selected]
 * @property {boolean} [scrim]
 * @property {boolean} [eager]
 */

/**
 * Создаёт живую фото-карточку с object-position, защитной вуалью и бесшовным fallback на силуэт.
 * @param {PoseRefMediaOptions} options
 * @returns {DocumentFragment}
 */
export function createPoseRefMedia(options) {
  const {
    src = "",
    alt,
    framing = "full",
    photoPosition,
    landmarks,
    selected = false,
    scrim = true,
    eager = false
  } = options;

  const frag = document.createDocumentFragment();
  if (!src) {
    frag.appendChild(buildPoseSilhouetteSvg(landmarks, selected));
    return frag;
  }

  const wrap = document.createElement("span");
  wrap.className = "pose-ref-media-slot";

  const img = document.createElement("img");
  img.className = "pose-ref-photo";
  img.dataset.framing = framing;
  if (photoPosition) img.style.objectPosition = photoPosition;
  img.src = src;
  img.alt = alt;
  img.loading = eager ? "eager" : "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";

  img.addEventListener("error", () => {
    const parent = wrap.parentElement;
    if (parent) parent.classList.remove("has-photo");
    wrap.replaceChildren(buildPoseSilhouetteSvg(landmarks, selected));
  });

  wrap.appendChild(img);
  if (scrim) {
    const scrimEl = document.createElement("span");
    scrimEl.className = "pose-photo-scrim";
    scrimEl.setAttribute("aria-hidden", "true");
    wrap.appendChild(scrimEl);
  }

  frag.appendChild(wrap);
  return frag;
}
