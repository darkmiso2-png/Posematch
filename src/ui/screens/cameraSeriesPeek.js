import { BONE_CONNECTIONS, JOINT_VISIBILITY_THRESHOLD } from "../../core/constants.js";
import { findPoseById } from "../../core/poseCatalogLogic.js";
import { resolvePosePhotoSrc } from "../poseRefMedia.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const PEEK_DRAG_START_PX = 8;
const PEEK_FULL_DRAG_PX = 130;

/**
 * @param {string} tag
 * @param {Record<string, string>} attrs
 */
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Рисует нейтральный (без #34D399) SVG-силуэт предпросмотра следующей/предыдущей позы.
 * @param {readonly import("../../core/types.js").JointPoint[] | undefined} landmarks
 * @returns {SVGSVGElement}
 */
function buildPeekSilhouetteSvg(landmarks) {
  const svg = /** @type {SVGSVGElement} */ (
    svgEl("svg", {
      viewBox: "0 0 100 120",
      preserveAspectRatio: "xMidYMid meet",
      "aria-hidden": "true"
    })
  );
  if (!landmarks || landmarks.length < 29) return svg;

  /** @param {number} idx */
  const isVis = (idx) => {
    const pt = landmarks[idx];
    return Boolean(pt) && (pt.visibility ?? 1) >= JOINT_VISIBILITY_THRESHOLD;
  };
  /** @param {number} idx */
  const pt = (idx) => ({
    x: (landmarks[idx]?.x ?? 0.5) * 100,
    y: (landmarks[idx]?.y ?? 0.5) * 112 + 4
  });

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
        stroke: "#F8FAFC",
        "stroke-opacity": "0.86",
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
        fill: "rgba(248, 250, 252, 0.16)",
        stroke: "#F8FAFC",
        "stroke-opacity": "0.86",
        "stroke-width": "2"
      })
    );
  }
  return svg;
}

/**
 * Управляет живым предпросмотром `.cam-peek-pose` при горизонтальном свайпе серии.
 * @param {HTMLElement} viewportBox
 */
export function createCameraSeriesPeek(viewportBox) {
  const peekEl = document.createElement("div");
  peekEl.id = "cam-peek-pose";
  peekEl.className = "cam-peek-pose";
  peekEl.setAttribute("aria-hidden", "true");
  peekEl.hidden = true;
  viewportBox.appendChild(peekEl);

  let renderedPoseId = "";

  /** @param {import("../../core/types.js").PoseReference} pose */
  function renderPosePreview(pose) {
    if (renderedPoseId === pose.id) return;
    renderedPoseId = pose.id;
    const src = resolvePosePhotoSrc(pose);
    if (!src) {
      peekEl.replaceChildren(buildPeekSilhouetteSvg(pose.landmarks));
      return;
    }
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      if (renderedPoseId === pose.id) {
        peekEl.replaceChildren(buildPeekSilhouetteSvg(pose.landmarks));
      }
    });
    peekEl.replaceChildren(img);
  }

  function reset() {
    peekEl.classList.remove("is-dragging", "is-side-left", "is-side-right");
    peekEl.style.opacity = "0";
    peekEl.style.transform = "";
    peekEl.hidden = true;
  }

  /**
   * @param {number} dx
   * @param {number} dy
   * @param {import("../../core/types.js").AppState} state
   */
  function update(dx, dy, state) {
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (absX <= PEEK_DRAG_START_PX || absX <= absY) {
      reset();
      return;
    }
    const dir = dx < 0 ? 1 : -1;
    const queue = state.poseQueue;
    if (!Array.isArray(queue) || queue.length < 2) {
      reset();
      return;
    }
    const curIdx = Math.max(0, Math.min(queue.length - 1, state.poseQueueIndex));
    const targetIdx = curIdx + dir;
    if (targetIdx < 0 || targetIdx >= queue.length) {
      reset();
      return;
    }
    const targetPose = findPoseById(queue[targetIdx], state);
    if (!targetPose) {
      reset();
      return;
    }
    renderPosePreview(targetPose);
    const clampedDx = Math.max(-180, Math.min(180, dx));
    const progress = Math.min(1, Math.abs(clampedDx) / PEEK_FULL_DRAG_PX);
    peekEl.hidden = false;
    peekEl.classList.add("is-dragging");
    peekEl.classList.toggle("is-side-right", dir === 1);
    peekEl.classList.toggle("is-side-left", dir === -1);
    peekEl.style.opacity = (progress * 0.72).toFixed(3);
    peekEl.style.transform = `translateX(${(clampedDx * 0.55).toFixed(1)}px)`;
  }

  function cleanup() {
    renderedPoseId = "";
    reset();
    peekEl.replaceChildren();
  }

  return { el: peekEl, update, reset, cleanup };
}
