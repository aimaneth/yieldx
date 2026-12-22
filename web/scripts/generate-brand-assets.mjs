import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const srcPath = path.join(webRoot, "public", "images", "elysium-mythology.jpg");
const iconSvgPath = path.join(webRoot, "public", "icons", "icon.svg");
const bannerOutPath = path.join(webRoot, "public", "banner.png");
const xBannerOutPath = path.join(webRoot, "public", "x-banner.png");
const ogOutPath = path.join(webRoot, "public", "og-image.png");
const icon192Path = path.join(webRoot, "public", "icons", "icon-192.png");
const icon512Path = path.join(webRoot, "public", "icons", "icon-512.png");

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function clamp01(v) {
  return v > 1 ? 1 : v < 0 ? 0 : v;
}

const BG_R = 9;
const BG_G = 9;
const BG_B = 11;

async function buildColoredDitherBuffer({ cols, rows, outW, outH, position = "center", sat = 1.28, gain = 1.08, edgeBoost = 0.34, baseDensity = 0.42 }) {
  const { data: src } = await sharp(srcPath)
    .resize(cols, rows, { fit: "cover", position })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const total = cols * rows;
  const luma = new Float32Array(total);
  const edge = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 3;
    const raw = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
    const stretched = clamp01((raw - 0.06) / 0.86);
    const sCurve = stretched * stretched * (3 - 2 * stretched);
    luma[i] = Math.pow(sCurve, 0.9);
  }

  for (let y = 1; y < rows - 1; y++) {
    const rowOff = y * cols;
    for (let x = 1; x < cols - 1; x++) {
      const tl = luma[rowOff - cols + x - 1];
      const tc = luma[rowOff - cols + x];
      const tr = luma[rowOff - cols + x + 1];
      const ml = luma[rowOff + x - 1];
      const mr = luma[rowOff + x + 1];
      const bl = luma[rowOff + cols + x - 1];
      const bc = luma[rowOff + cols + x];
      const br = luma[rowOff + cols + x + 1];
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      edge[rowOff + x] = Math.min(1, Math.hypot(gx, gy) * 0.9);
    }
  }

  const out = Buffer.alloc(total * 3);
  const LEVELS = 5;

  for (let y = 0; y < rows; y++) {
    const by = (y & 3) * 4;
    const rowOff = y * cols;

    for (let x = 0; x < cols; x++) {
      const idx = rowOff + x;
      const p = idx * 3;
      const lum = luma[idx];
      const edg = edge[idx];

      const threshold = (BAYER_4X4[by + (x & 3)] + 0.5) / 16;
      const density = baseDensity + lum * 0.62 + edg * edgeBoost;

      if (density > threshold) {
        const sr = src[p] / 255;
        const sg = src[p + 1] / 255;
        const sb = src[p + 2] / 255;
        const gray = 0.299 * sr + 0.587 * sg + 0.114 * sb;

        const gr = clamp01((gray + (sr - gray) * sat) * gain);
        const gg = clamp01((gray + (sg - gray) * sat) * gain);
        const gb = clamp01((gray + (sb - gray) * sat) * gain);

        const bNorm = threshold - 0.5;
        const qr = Math.round(clamp01(gr + bNorm / LEVELS) * LEVELS) / LEVELS;
        const qg = Math.round(clamp01(gg + bNorm / LEVELS) * LEVELS) / LEVELS;
        const qb = Math.round(clamp01(gb + bNorm / LEVELS) * LEVELS) / LEVELS;

        const alpha = Math.min(0.92, 0.42 + lum * 0.45 + edg * 0.16);
        out[p] = Math.round(BG_R * (1 - alpha) + qr * 255 * alpha);
        out[p + 1] = Math.round(BG_G * (1 - alpha) + qg * 255 * alpha);
        out[p + 2] = Math.round(BG_B * (1 - alpha) + qb * 255 * alpha);
      } else {
        out[p] = BG_R;
        out[p + 1] = BG_G;
        out[p + 2] = BG_B;
      }
    }
  }

  return sharp(out, { raw: { width: cols, height: rows, channels: 3 } })
    .resize(cols * 3, rows * 3, { kernel: sharp.kernel.nearest })
    .extract({ left: 0, top: 0, width: outW, height: outH })
    .png()
    .toBuffer();
}

// Origami split X emblem inline helper (exact match to web/public/icons/icon.svg)
function yxIconSvg(x, y, size, rx) {
  const pad = size * 0.1;
  const s = (size - pad * 2) / 100;
  const id = `yx_${x}_${y}`;
  return `
    <g transform="translate(${x}, ${y})">
      <defs>
        <linearGradient id="${id}_tr" x1="96" y1="10" x2="50" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#e4e4e7"/>
          <stop offset="58%" stop-color="#a1a1aa"/>
          <stop offset="100%" stop-color="#52525b"/>
        </linearGradient>
        <linearGradient id="${id}_tl" x1="22" y1="28" x2="57" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#a1a1aa"/>
          <stop offset="55%" stop-color="#e4e4e7"/>
          <stop offset="100%" stop-color="#fafafa"/>
        </linearGradient>
        <linearGradient id="${id}_bl" x1="4" y1="90" x2="50" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fafafa"/>
          <stop offset="60%" stop-color="#d4d4d8"/>
          <stop offset="100%" stop-color="#a1a1aa"/>
        </linearGradient>
        <linearGradient id="${id}_br" x1="43" y1="52" x2="78" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#fafafa"/>
          <stop offset="50%" stop-color="#e4e4e7"/>
          <stop offset="100%" stop-color="#a1a1aa"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${size}" height="${size}" rx="${rx}" fill="#000000" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1"/>
      <g transform="translate(${pad.toFixed(2)}, ${pad.toFixed(2)}) scale(${s.toFixed(4)})">
        <path d="M96 10L57.2 48.3L50.1 41.2Z" fill="url(#${id}_tr)"/>
        <path d="M4 90L42.8 51.7L49.9 58.8Z" fill="url(#${id}_bl)"/>
        <path d="M50.1 41.2L57.2 48.3L48.6 48.3Z" fill="#09090b" fill-opacity="0.42"/>
        <path d="M49.9 58.8L42.8 51.7L51.4 51.7Z" fill="#09090b" fill-opacity="0.34"/>
        <path d="M21.8 27.6H36.4L57.2 48.3H42.6Z" fill="url(#${id}_tl)"/>
        <path d="M42.8 51.7H57.4L78.2 72.4H63.6Z" fill="url(#${id}_br)"/>
      </g>
    </g>`;
}

async function generateBanner() {
  const OUT_W = 1360;
  const OUT_H = 255;
  const dithered = await buildColoredDitherBuffer({
    cols: Math.ceil(OUT_W / 3), // 454
    rows: Math.ceil(OUT_H / 3), // 85
    outW: OUT_W,
    outH: OUT_H,
    position: "center",
    sat: 1.32,
    gain: 1.08,
    baseDensity: 0.44,
  });

  // Asymmetric left-to-right editorial fade — right 60% shines unobstructed!
  const overlaySvg = `
  <svg width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${OUT_W} ${OUT_H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="leftFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.96"/>
        <stop offset="28%" stop-color="#09090b" stop-opacity="0.82"/>
        <stop offset="48%" stop-color="#09090b" stop-opacity="0.32"/>
        <stop offset="62%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="topBottomSoft" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.22"/>
        <stop offset="18%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="82%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0.36"/>
      </linearGradient>
    </defs>

    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#leftFade)"/>
    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#topBottomSoft)"/>

    ${yxIconSvg(64, 62, 54, 14)}
    <text x="136" y="103" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="44" font-weight="700" letter-spacing="-1.2">YieldX</text>

    <text x="64" y="158" fill="#e4e4e7" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="20" font-weight="500" letter-spacing="-0.2">24/7 Delta Neutral Basis Vaults on Elysium</text>
    <text x="64" y="192" fill="#a1a1aa" fill-opacity="0.92" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="12" font-weight="600" letter-spacing="2.2">EL1READ  ·  HYPERCORE  ·  COINGECKO</text>
  </svg>`;

  await sharp(dithered)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .png({ compressionLevel: 9 })
    .toFile(bannerOutPath);

  console.log(`BANNER_GENERATED: ${bannerOutPath} (${OUT_W}x${OUT_H})`);
}

async function generateXBanner() {
  const OUT_W = 1500;
  const OUT_H = 500;
  const dithered = await buildColoredDitherBuffer({
    cols: Math.ceil(OUT_W / 3), // 500
    rows: Math.ceil(OUT_H / 3), // 167
    outW: OUT_W,
    outH: OUT_H,
    position: "center",
    sat: 1.32,
    gain: 1.08,
    baseDensity: 0.44,
  });

  // Asymmetric left-to-right editorial fade; bottom-left (y = 320..500) kept clear for X avatar safe zone
  const overlaySvg = `
  <svg width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${OUT_W} ${OUT_H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="xLeftFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.95"/>
        <stop offset="26%" stop-color="#09090b" stop-opacity="0.82"/>
        <stop offset="46%" stop-color="#09090b" stop-opacity="0.36"/>
        <stop offset="62%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="xTopBottom" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.20"/>
        <stop offset="20%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="76%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0.38"/>
      </linearGradient>
    </defs>

    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#xLeftFade)"/>
    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#xTopBottom)"/>

    ${yxIconSvg(96, 86, 68, 17)}
    <text x="186" y="138" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="56" font-weight="700" letter-spacing="-1.4">YieldX</text>

    <text x="96" y="216" fill="#f4f4f5" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="30" font-weight="600" letter-spacing="-0.6">24/7 Delta Neutral Basis Vaults.</text>
    <text x="96" y="256" fill="#a1a1aa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="24" font-weight="500" letter-spacing="-0.4">Zero Price Risk on Elysium.</text>
    <text x="96" y="304" fill="#a1a1aa" fill-opacity="0.88" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="13" font-weight="600" letter-spacing="2.6">YXUSD  ·  CROSS VENUE ARB  ·  EL1READ  ·  COINGECKO</text>
  </svg>`;

  await sharp(dithered)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .png({ compressionLevel: 9 })
    .toFile(xBannerOutPath);

  console.log(`X_BANNER_GENERATED: ${xBannerOutPath} (${OUT_W}x${OUT_H})`);
}

async function generateOg() {
  const OUT_W = 1200;
  const OUT_H = 630;
  const dithered = await buildColoredDitherBuffer({
    cols: Math.ceil(OUT_W / 3), // 400
    rows: Math.ceil(OUT_H / 3), // 210
    outW: OUT_W,
    outH: OUT_H,
    position: "center",
    sat: 1.3,
    gain: 1.08,
    baseDensity: 0.44,
  });

  // Sleek bottom-left editorial fade — upper-right Elysium temples shine clearly!
  const overlaySvg = `
  <svg width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${OUT_W} ${OUT_H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="blFade" x1="0" y1="1" x2="0.78" y2="0.18">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.96"/>
        <stop offset="38%" stop-color="#09090b" stop-opacity="0.78"/>
        <stop offset="68%" stop-color="#09090b" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="leftEdge" x1="0" y1="0" x2="0.58" y2="0">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.64"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
      </linearGradient>
    </defs>

    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#leftEdge)"/>
    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#blFade)"/>

    ${yxIconSvg(72, 318, 52, 13)}
    <text x="142" y="357" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="700" letter-spacing="-1">YieldX</text>

    <text x="72" y="432" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="48" font-weight="600" letter-spacing="-1.3">Earn 24/7 Yield on Tokenized Stocks.</text>
    <text x="72" y="488" fill="#a1a1aa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="42" font-weight="500" letter-spacing="-1">Zero Price Risk.</text>

    <text x="72" y="566" fill="#a1a1aa" fill-opacity="0.92" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="15" font-weight="600" letter-spacing="2.4">ELYSIUM PRECOMPILES  ·  HYPERCORE  ·  COINGECKO</text>
  </svg>`;

  await sharp(dithered)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .png({ compressionLevel: 9 })
    .toFile(ogOutPath);

  console.log(`OG_GENERATED: ${ogOutPath} (${OUT_W}x${OUT_H})`);
}

async function generateIcons() {
  await Promise.all([
    sharp(iconSvgPath).resize(192, 192).png().toFile(icon192Path),
    sharp(iconSvgPath).resize(512, 512).png().toFile(icon512Path),
  ]);
  console.log("ICONS_GENERATED: 192x192 & 512x512");
}

async function main() {
  await Promise.all([generateBanner(), generateXBanner(), generateOg(), generateIcons()]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
