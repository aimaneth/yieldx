import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const srcPath = path.join(webRoot, "public", "images", "elysium-mythology.jpg");
const outPath = path.join(webRoot, "public", "og-image.png");

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function clamp01(v) {
  return v > 1 ? 1 : v < 0 ? 0 : v;
}

const COLS = 400;
const ROWS = 210;
const OUT_W = 1200;
const OUT_H = 630;
const BG_R = 9;
const BG_G = 9;
const BG_B = 11;

async function main() {
  const { data: src } = await sharp(srcPath)
    .resize(COLS, ROWS, { fit: "cover", position: "center" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const total = COLS * ROWS;
  const luma = new Float32Array(total);
  const edge = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 3;
    const raw = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
    const stretched = clamp01((raw - 0.08) / 0.84);
    const sCurve = stretched * stretched * (3 - 2 * stretched);
    luma[i] = Math.pow(sCurve, 0.92);
  }

  for (let y = 1; y < ROWS - 1; y++) {
    const rowOff = y * COLS;
    for (let x = 1; x < COLS - 1; x++) {
      const tl = luma[rowOff - COLS + x - 1];
      const tc = luma[rowOff - COLS + x];
      const tr = luma[rowOff - COLS + x + 1];
      const ml = luma[rowOff + x - 1];
      const mr = luma[rowOff + x + 1];
      const bl = luma[rowOff + COLS + x - 1];
      const bc = luma[rowOff + COLS + x];
      const br = luma[rowOff + COLS + x + 1];
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      edge[rowOff + x] = Math.min(1, Math.hypot(gx, gy) * 0.9);
    }
  }

  const out = Buffer.alloc(total * 3);
  const LEVELS = 5;
  const sat = 1.26;
  const gain = 1.06;

  for (let y = 0; y < ROWS; y++) {
    const ny = y / ROWS;
    const by = (y & 3) * 4;
    const rowOff = y * COLS;
    // Soft top & bottom fade
    const vEdge = Math.min(1, ny / 0.14, (1 - ny) / 0.16);

    for (let x = 0; x < COLS; x++) {
      const nx = x / COLS;
      const idx = rowOff + x;
      const p = idx * 3;
      const lum = luma[idx];
      const edg = edge[idx];

      // Elliptical center fade so typography breathes cleanly over classical framing temples
      const cd = Math.hypot((nx - 0.5) * 1.38, (ny - 0.49) * 1.72);
      const centerAtten = clamp01((cd - 0.18) / 0.46);
      const atten = Math.max(0.04, centerAtten * (0.45 + 0.55 * vEdge));

      const threshold = (BAYER_4X4[by + (x & 3)] + 0.5) / 16;
      const density = (0.3 + lum * 0.68 + edg * 0.36) * atten;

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

        const alpha = Math.min(0.86, centerAtten * (0.34 + lum * 0.44 + edg * 0.2)) * vEdge;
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

  const ditherUpscaled = await sharp(out, { raw: { width: COLS, height: ROWS, channels: 3 } })
    .resize(OUT_W, OUT_H, { kernel: sharp.kernel.nearest })
    .png()
    .toBuffer();

  const overlaySvg = `
  <svg width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${OUT_W} ${OUT_H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="centerFade" cx="50%" cy="49%" rx="44%" ry="46%">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0.95"/>
        <stop offset="55%" stop-color="#09090b" stop-opacity="0.76"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="vignetteBottom" x1="0" y1="0.78" x2="0" y2="1">
        <stop offset="0%" stop-color="#09090b" stop-opacity="0"/>
        <stop offset="100%" stop-color="#09090b" stop-opacity="0.88"/>
      </linearGradient>
    </defs>

    <!-- Soft radial center fade & subtle bottom anchor -->
    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#centerFade)"/>
    <rect width="${OUT_W}" height="${OUT_H}" fill="url(#vignetteBottom)"/>

    <!-- Centered Minimal Brand Lockup: Squircle X + YieldX -->
    <g transform="translate(508, 178)">
      <rect x="0" y="0" width="52" height="52" rx="13" fill="#fafafa"/>
      <path d="M15 15L37 37" stroke="#09090b" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M37 15L15 37" stroke="#09090b" stroke-width="6.5" stroke-linecap="round" stroke-opacity="0.45"/>
      <text x="68" y="38" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="38" font-weight="700" letter-spacing="-1">YieldX</text>
    </g>

    <!-- Minimal Two-Line Hero Headline -->
    <text x="600" y="318" text-anchor="middle" fill="#fafafa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="48" font-weight="600" letter-spacing="-1.2">Earn 24/7 Yield on Tokenized Stocks.</text>
    <text x="600" y="378" text-anchor="middle" fill="#a1a1aa" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="44" font-weight="500" letter-spacing="-1">Zero Price Risk.</text>

    <!-- Quiet Editorial Footer Line -->
    <text x="600" y="576" text-anchor="middle" fill="#a1a1aa" fill-opacity="0.88" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="16" font-weight="500" letter-spacing="2.2">ELYSIUM PRECOMPILES  ·  HYPERCORE  ·  COINGECKO</text>
  </svg>`;

  await sharp(ditherUpscaled)
    .composite([{ input: Buffer.from(overlaySvg), top: 0, left: 0 }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);

  console.log(`OG_GENERATED: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
