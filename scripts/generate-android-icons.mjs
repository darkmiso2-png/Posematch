/**
 * Детерминированный генератор Android-иконок Пози (Вариант Б, r_max = 31.95dp < 33dp safe zone)
 * и иконки тёмного SplashScreen (192dp внутри 288dp холста) через установленный Playwright Chromium.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RES_DIR = path.join(ROOT, "android", "app", "src", "main", "res");

// Утверждённая с Codex и PM геометрия Варианта Б (108dp канва, центр 54,54, safe zone r=33dp)
const VARIANT_B = Object.freeze({
  scale: 0.93,
  tx: 54 - 33.0 * 0.93,
  ty: 54 - 30.9 * 0.93,
  rimWidth: 2.38,
  sparkX: 55.8,
  sparkY: 9.0,
  sparkScale: 0.68,
  safeRadiusDp: 33
});

const BODY_PATH =
  "M 32 13.6 C 37.4 13.6 42.4 10.2 46.8 6.4 C 49.4 4.1 53.0 5.3 53.4 9.5 C 53.8 13.5 53.3 17.6 53.8 21.8 C 55.6 25.4 56.6 29.8 56.6 34.8 C 56.6 48.2 45.6 58.2 32 58.2 C 18.4 58.2 7.4 48.2 7.4 34.8 C 7.4 29.8 8.4 25.4 10.2 21.8 C 10.7 17.6 10.2 13.5 10.6 9.5 C 11.0 5.3 14.6 4.1 17.2 6.4 C 21.6 10.2 26.6 13.6 32 13.6 Z";

function assertSafeZoneGeometry() {
  const half = 5.4 * VARIANT_B.sparkScale;
  const pts = [
    [VARIANT_B.sparkX + half, VARIANT_B.sparkY],
    [VARIANT_B.sparkX, VARIANT_B.sparkY - half],
    [11.0, 5.3],
    [53.4, 5.3],
    [32, 60.8]
  ];
  let maxRadius = 0;
  for (const [x, y] of pts) {
    const cx = VARIANT_B.tx + x * VARIANT_B.scale - 54;
    const cy = VARIANT_B.ty + y * VARIANT_B.scale - 54;
    const r = Math.hypot(cx, cy);
    if (r > maxRadius) maxRadius = r;
  }
  if (maxRadius >= VARIANT_B.safeRadiusDp) {
    throw new Error(`Icon geometry exceeds 66dp safe zone: maxRadius=${maxRadius.toFixed(2)} >= 33`);
  }
  return maxRadius;
}

/** @param {{ withBackground: boolean, mask: "none" | "rounded" | "circle", splashMode?: boolean }} opts */
function buildPozySvg(opts) {
  const isSplash = Boolean(opts.splashMode);
  const scale = isSplash ? 0.96 : VARIANT_B.scale;
  const tx = isSplash ? 54 - 32.0 * scale : VARIANT_B.tx;
  const ty = isSplash ? 54 - 31.2 * scale : VARIANT_B.ty;
  const sparkTr = isSplash
    ? "translate(56.6 7.4) scale(0.92)"
    : `translate(${VARIANT_B.sparkX} ${VARIANT_B.sparkY}) scale(${VARIANT_B.sparkScale})`;
  const clipDef =
    opts.mask === "circle"
      ? '<clipPath id="m-clip"><circle cx="54" cy="54" r="54" /></clipPath>'
      : opts.mask === "rounded"
        ? '<clipPath id="m-clip"><rect x="0" y="0" width="108" height="108" rx="24" /></clipPath>'
        : "";
  const outerWrapStart = opts.mask === "none" ? "" : '<g clip-path="url(#m-clip)">';
  const outerWrapEnd = opts.mask === "none" ? "" : "</g>";
  const viewBox = opts.mask === "none" ? "0 0 108 108" : "18 18 72 72";
  const maskClip =
    opts.mask === "circle"
      ? '<clipPath id="m-clip"><circle cx="54" cy="54" r="36" /></clipPath>'
      : opts.mask === "rounded"
        ? '<clipPath id="m-clip"><rect x="18" y="18" width="72" height="72" rx="18" /></clipPath>'
        : clipDef;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none">
  <defs>
    ${maskClip}
    <radialGradient id="bg-tile" cx="34%" cy="24%" r="78%">
      <stop offset="0%" stop-color="#22293d" />
      <stop offset="68%" stop-color="#0e1014" />
      <stop offset="100%" stop-color="#080a0f" />
    </radialGradient>
    <radialGradient id="bg-glow" cx="28%" cy="22%" r="58%">
      <stop offset="0%" stop-color="#fbcfe8" stop-opacity="0.28" />
      <stop offset="52%" stop-color="#c7d2fe" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="bg-halo" cx="50%" cy="54%" r="36%">
      <stop offset="0%" stop-color="#c7d2fe" stop-opacity="0.22" />
      <stop offset="62%" stop-color="#fbcfe8" stop-opacity="0.1" />
      <stop offset="100%" stop-color="#0e1014" stop-opacity="0" />
    </radialGradient>
    <clipPath id="body-clip"><path d="${BODY_PATH}" /></clipPath>
    <radialGradient id="body" cx="38%" cy="22%" r="76%">
      <stop offset="0%" stop-color="#293148" />
      <stop offset="46%" stop-color="#141822" />
      <stop offset="86%" stop-color="#0d1017" />
      <stop offset="100%" stop-color="#090b10" />
    </radialGradient>
    <radialGradient id="sheen" cx="24%" cy="16%" r="66%">
      <stop offset="0%" stop-color="#fbcfe8" stop-opacity="0.33" />
      <stop offset="44%" stop-color="#fde68a" stop-opacity="0.12" />
      <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="chin" cx="50%" cy="95%" r="48%">
      <stop offset="0%" stop-color="#c7d2fe" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="cab" x1="32" y1="15" x2="32" y2="31" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.28" />
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="lens" x1="16" y1="16" x2="48" y2="54" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.56" />
      <stop offset="35%" stop-color="#fbcfe8" stop-opacity="0.48" />
      <stop offset="72%" stop-color="#fde68a" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0.5" />
    </linearGradient>
    <linearGradient id="ear" x1="32" y1="7" x2="32" y2="20" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#fbcfe8" stop-opacity="0.62" />
      <stop offset="56%" stop-color="#fde68a" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0.06" />
    </linearGradient>
    <linearGradient id="rim" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.94" />
      <stop offset="22%" stop-color="#fbcfe8" />
      <stop offset="52%" stop-color="#fde68a" />
      <stop offset="78%" stop-color="#f5b8d4" />
      <stop offset="100%" stop-color="#c7d2fe" />
    </linearGradient>
    <linearGradient id="eye" x1="0" y1="30" x2="0" y2="41" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="72%" stop-color="#f8fafc" />
      <stop offset="100%" stop-color="#fbcfe8" />
    </linearGradient>
    <radialGradient id="cheek" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fde68a" stop-opacity="0.95" />
      <stop offset="100%" stop-color="#fde68a" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="nose" x1="32" y1="42" x2="32" y2="45" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="100%" stop-color="#fbcfe8" />
    </linearGradient>
    <radialGradient id="sp" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="58%" stop-color="#ffffff" />
      <stop offset="84%" stop-color="#fef3c7" />
      <stop offset="100%" stop-color="#fde68a" />
    </radialGradient>
  </defs>
  ${outerWrapStart}
  ${
    opts.withBackground
      ? '<rect width="108" height="108" fill="url(#bg-tile)" /><rect width="108" height="108" fill="url(#bg-glow)" /><rect width="108" height="108" fill="url(#bg-halo)" />'
      : ""
  }
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale})">
    <g transform="translate(0 2.4)"><path d="${BODY_PATH}" fill="#05070c" opacity="0.88" /></g>
    <path d="${BODY_PATH}" fill="url(#body)" />
    <path d="${BODY_PATH}" fill="url(#sheen)" />
    <path d="${BODY_PATH}" fill="url(#chin)" />
    <g opacity="0.95">
      <path d="M 21.2 14.8 C 18.8 12.1 16.3 9.7 14.8 8.9 C 13.3 8.2 12.6 9.6 12.9 12.1 C 13.2 14.7 13.4 17.0 13.7 18.9 C 16.3 17.4 18.9 16.0 21.2 14.8 Z" fill="url(#ear)" stroke="#fbcfe8" stroke-opacity="0.32" stroke-width="0.75" />
      <path d="M 42.8 14.8 C 45.2 12.1 47.7 9.7 49.2 8.9 C 50.7 8.2 51.4 9.6 51.1 12.1 C 50.8 14.7 50.6 17.0 50.3 18.9 C 47.7 17.4 45.1 16.0 42.8 14.8 Z" fill="url(#ear)" stroke="#fbcfe8" stroke-opacity="0.32" stroke-width="0.75" />
    </g>
    <g clip-path="url(#body-clip)">
      <circle cx="32" cy="35.6" r="19.6" fill="none" stroke="url(#lens)" stroke-width="1.05" opacity="0.52" />
      <path d="M 12.6 30.8 C 14.2 20.6 22.0 15.6 32 15.6 C 42.0 15.6 49.8 20.6 51.4 30.8 C 46.4 25.0 39.8 22.8 32 22.8 C 24.2 22.8 17.6 25.0 12.6 30.8 Z" fill="url(#cab)" />
      <path d="M 11.4 24.4 C 14.6 18.2 22.6 15.2 32 15.2 C 41.4 15.2 49.4 18.2 52.6 24.4" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="0.85" stroke-linecap="round" />
      <ellipse cx="16.4" cy="43.8" rx="5.2" ry="2.8" fill="url(#cheek)" opacity="0.18" />
      <ellipse cx="47.6" cy="43.8" rx="5.2" ry="2.8" fill="url(#cheek)" opacity="0.18" />
    </g>
    <path d="${BODY_PATH}" fill="none" stroke="url(#rim)" stroke-width="${VARIANT_B.rimWidth}" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M 10.7 11.6 C 11.1 5.9 14.5 4.6 17.2 6.4 C 21.6 10.2 26.6 13.6 32 13.6 C 37.4 13.6 42.4 10.2 46.8 6.4 C 49.1 4.8 52.0 5.5 53.0 9.0" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity="0.68" />
    <path d="M 32 42.1 Q 32.7 42.9 33.8 43.5 Q 32.7 44.1 32 44.9 Q 31.3 44.1 30.2 43.5 Q 31.3 42.9 32 42.1 Z" fill="url(#nose)" />
    <g>
      <path d="M 16.4 33.8 C 18.0 30.6 24.5 30.5 26.7 35.6 C 27.0 38.4 23.4 40.3 20.1 39.8 C 17.1 39.3 15.7 36.6 16.4 33.8 Z" fill="url(#eye)" />
      <ellipse cx="21.55" cy="35.4" rx="1.85" ry="3.0" transform="rotate(-5 21.55 35.4)" fill="#0e1118" opacity="0.88" />
      <circle cx="20.2" cy="33.5" r="1.5" fill="#ffffff" />
      <circle cx="23.1" cy="37.35" r="0.65" fill="#ffffff" opacity="0.92" />
      <path d="M 47.6 33.8 C 46.0 30.6 39.5 30.5 37.3 35.6 C 37.0 38.4 40.6 40.3 43.9 39.8 C 46.9 39.3 48.3 36.6 47.6 33.8 Z" fill="url(#eye)" />
      <ellipse cx="42.45" cy="35.4" rx="1.85" ry="3.0" transform="rotate(5 42.45 35.4)" fill="#0e1118" opacity="0.88" />
      <circle cx="41.1" cy="33.5" r="1.5" fill="#ffffff" />
      <circle cx="44.0" cy="37.35" r="0.65" fill="#ffffff" opacity="0.92" />
    </g>
    <g transform="${sparkTr}">
      <path d="M 0 -5.4 C 0.32 -1.19 1.19 -0.32 5.4 0 C 1.19 0.32 0.32 1.19 0 5.4 C -0.32 1.19 -1.19 0.32 -5.4 0 C -1.19 -0.32 -0.32 -1.19 0 -5.4 Z" fill="url(#sp)" />
    </g>
  </g>
  ${outerWrapEnd}
</svg>`;
}

const DENSITIES = [
  { dir: "mipmap-mdpi", legacy: 48, fg: 108 },
  { dir: "mipmap-hdpi", legacy: 72, fg: 162 },
  { dir: "mipmap-xhdpi", legacy: 96, fg: 216 },
  { dir: "mipmap-xxhdpi", legacy: 144, fg: 324 },
  { dir: "mipmap-xxxhdpi", legacy: 192, fg: 432 }
];

async function renderSvgToPng(page, svgMarkup, size, outPath) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">${svgMarkup.replace(
      "<svg ",
      `<svg width="${size}" height="${size}" `
    )}</body></html>`
  );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, omitBackground: true });
}

async function main() {
  const maxR = assertSafeZoneGeometry();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const fgSvg = buildPozySvg({ withBackground: false, mask: "none" });
    const legacySqSvg = buildPozySvg({ withBackground: true, mask: "rounded" });
    const legacyRdSvg = buildPozySvg({ withBackground: true, mask: "circle" });
    const splashSvg = buildPozySvg({ withBackground: false, mask: "none", splashMode: true });

    for (const d of DENSITIES) {
      const target = path.join(RES_DIR, d.dir);
      await renderSvgToPng(page, fgSvg, d.fg, path.join(target, "ic_launcher_foreground.png"));
      await renderSvgToPng(page, legacySqSvg, d.legacy, path.join(target, "ic_launcher.png"));
      await renderSvgToPng(page, legacyRdSvg, d.legacy, path.join(target, "ic_launcher_round.png"));
    }
    await renderSvgToPng(
      page,
      splashSvg,
      576,
      path.join(RES_DIR, "drawable-nodpi", "ic_splash_pozy.png")
    );
    console.log(
      `[generate-android-icons] PASS (Variant B r_max=${maxR.toFixed(2)}dp < 33dp, 16 PNG assets generated)`
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[generate-android-icons] FAIL:", err);
  process.exitCode = 1;
});
