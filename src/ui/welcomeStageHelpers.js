/**
 * Вспомогательные UI-хелперы сцены онбординга: тихий прогрев фото и SVG-рендер Шага 5 (0 emerald в JS).
 */
import { WELCOME_TRAINER_POSE as POSE } from "../core/welcomeContentData.js";
import { P } from "./welcomeExploreViews.js";
import { W } from "./welcomeFinishView.js";

/**
 * Создаёт тихий предзагрузчик изображений с безопасной отпиской колбэков.
 * @param {readonly string[]} urls
 */
export function createImagePreloader(urls) {
  /** @type {HTMLImageElement[]} */
  let imgs = [];

  function clear() {
    imgs.forEach((img) => {
      img.onload = img.onerror = null;
    });
    imgs = [];
  }

  function start() {
    clear();
    if (typeof Image !== "function") return;
    imgs = urls.map((url) => {
      const img = new Image();
      img.onload = null;
      img.onerror = () => {};
      img.src = url;
      return img;
    });
  }

  return { start, clear };
}

/**
 * Рисует неподвижный эталон и живой скелет Шага 5 на SVG-слое видоискателя.
 * @param {SVGElement} skelSvgEl
 * @param {{ wt: number, ht: number, matchScore: number, dx: number, dy: number, deg: number }} opts
 */
export function renderStep5TrainerSvg(skelSvgEl, { wt, ht, matchScore, dx, dy, deg }) {
  const { s } = W;
  const { line, circ, ell } = P;
  skelSvgEl.setAttribute("viewBox", `0 0 ${wt} ${ht}`);
  const { cal, sc, pts, at } = P.projectCal(POSE.photoUrl, wt, ht);
  const hs = POSE.head;
  const hp = at(hs.cx, hs.cy);
  const [hrx, hry] = [hs.rxN * cal.w * sc * 0.92, hs.ryN * cal.h * sc * 0.9];
  const lk = matchScore >= 85;
  const htTier = !lk && matchScore >= 45;
  const hasSh = Boolean(pts[11] && pts[12]);
  const piv = hasSh
    ? { x: (pts[11].x + pts[12].x) * 0.5, y: (pts[11].y + pts[12].y) * 0.5 }
    : { x: wt * 0.5, y: ht * 0.3 };
  const ambB = lk
    ? null
    : new Set(htTier ? ["12-14", "14-16"] : ["11-12", "11-13", "13-15", "12-14", "14-16"]);
  const ambJ = lk ? null : new Set(htTier ? [14, 16] : [11, 12, 13, 14, 15, 16]);
  /** @type {Record<string, string | number>} */
  const dash = lk ? {} : { "stroke-dasharray": "6 5" };
  const refG = s("g", { opacity: lk ? 0.45 : 0.9 });
  /** @type {Record<string, string | number>} */
  const lTr = lk ? {} : { transform: `translate(${dx} ${dy}) rotate(${deg} ${piv.x} ${piv.y})` };
  const liveG = s("g", lTr);
  const baseCol = htTier ? "#f8fafce0" : "#e2e8f0b8";
  const refEx = { class: "wb-skel-ref-bone", ...dash };
  P.bones(pts, (pa, pb, a, b) => {
    refG.appendChild(line(pa, pb, "#f8fafc70", lk ? 3.2 : 2.2, refEx));
    const amb = Boolean(ambB?.has(`${a}-${b}`));
    const glA = { opacity: amb ? 0.34 : 0.24, class: "wb-skel-live-glow" };
    const l1 = line(pa, pb, amb ? "#fde68acc" : "#e2e8f059", amb ? 9 : 8, glA);
    liveG.append(l1, line(pa, pb, amb ? "#F59E0B" : baseCol, 3, "wb-skel-live-bone"));
  });
  refG.appendChild(ell(hp, hrx, hry, hs.rollDeg, "#f8fafc70", lk ? 3.2 : 2.2, refEx));
  const hdEx = { opacity: 0.9, class: "wb-skel-live-head" };
  liveG.appendChild(ell(hp, hrx, hry, hs.rollDeg, baseCol, 3, hdEx));
  P.joints(pts, (p, id) => {
    const amb = Boolean(ambJ?.has(id));
    const [jf, js] = [amb ? "#FEF3C7" : "#fff", amb ? "#F59E0B" : baseCol];
    liveG.appendChild(circ(p, lk ? 4.8 : 4.2, jf, js, 2, "wb-skel-live-joint"));
  });
  skelSvgEl.replaceChildren(refG, liveG);
}
