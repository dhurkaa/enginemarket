#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(path.join(root, "data/media-manifest.json"), "utf8"));
const only = process.argv[2];

const BACKDROP_MIN = 226;
const BACKDROP_MAX_SPREAD = 34;
const SHADOW_MIN = 176;
const SHADOW_STEP = 3;
const BORDER_WHITE_SHARE = 0.9;
const EDGE_SOLID = 170;
const LONG_EDGE = 1600;

async function cut(file) {
  const img = sharp(file).rotate();
  const meta = await img.metadata();
  const scale = Math.min(1, LONG_EDGE / Math.max(meta.width, meta.height));
  const { data, info } = await img
    .resize(Math.round(meta.width * scale), Math.round(meta.height * scale))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const N = W * H;

  const minc = new Uint8Array(N);
  const spread = new Uint8Array(N);
  const isBack = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 3],
      g = data[i * 3 + 1],
      b = data[i * 3 + 2];
    const lo = Math.min(r, g, b);
    const hi = Math.max(r, g, b);
    minc[i] = lo;
    spread[i] = hi - lo;
    isBack[i] = lo >= BACKDROP_MIN && hi - lo <= BACKDROP_MAX_SPREAD ? 1 : 0;
  }

  let border = 0;
  let white = 0;
  const edge = (i) => {
    border++;
    if (isBack[i]) white++;
  };
  for (let x = 0; x < W; x++) {
    edge(x);
    edge((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    edge(y * W);
    edge(y * W + W - 1);
  }
  if (white / border < BORDER_WHITE_SHARE) return null;

  const bg = new Uint8Array(N);
  const stack = new Int32Array(N);
  let sp = 0;
  const seed = (i) => {
    if (isBack[i] && !bg[i]) {
      bg[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < W; x++) {
    seed(x);
    seed((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    seed(y * W);
    seed(y * W + W - 1);
  }
  const grow = (i, j) => {
    if (bg[j] || minc[j] < SHADOW_MIN || spread[j] > BACKDROP_MAX_SPREAD) return;
    if (!isBack[j] && Math.abs(minc[j] - minc[i]) > SHADOW_STEP) return;
    bg[j] = 1;
    stack[sp++] = j;
  };
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % W;
    if (x > 0) grow(i, i - 1);
    if (x < W - 1) grow(i, i + 1);
    if (i >= W) grow(i, i - W);
    if (i < N - W) grow(i, i + W);
  }

  const label = new Int32Array(N).fill(-1);
  const sizes = [];
  for (let s = 0; s < N; s++) {
    if (bg[s] || label[s] !== -1) continue;
    const id = sizes.length;
    let n = 0;
    sp = 0;
    stack[sp++] = s;
    label[s] = id;
    while (sp > 0) {
      const i = stack[--sp];
      n++;
      const x = i % W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
      for (const j of nb) {
        if (j >= 0 && !bg[j] && label[j] === -1) {
          label[j] = id;
          stack[sp++] = j;
        }
      }
    }
    sizes.push(n);
  }
  const minIsland = Math.max(40, Math.round(N * 0.0002));

  const alpha = new Uint8Array(N);
  for (let i = 0; i < N; i++) alpha[i] = bg[i] || sizes[label[i]] < minIsland ? 0 : 255;
  for (let ring = 0; ring < 2; ring++) {
    const next = alpha.slice();
    for (let i = 0; i < N; i++) {
      if (alpha[i] === 0) continue;
      const x = i % W;
      const touches = (x > 0 && alpha[i - 1] === 0) || (x < W - 1 && alpha[i + 1] === 0) || (i >= W && alpha[i - W] === 0) || (i < N - W && alpha[i + W] === 0);
      if (!touches) continue;
      const a = Math.max(0, Math.min(1, (255 - minc[i]) / (255 - EDGE_SOLID)));
      next[i] = Math.round(255 * Math.max(a, ring === 0 ? 0.12 : 0.35));
    }
    alpha.set(next);
  }

  const out = Buffer.alloc(N * 4);
  let x0 = W,
    y0 = H,
    x1 = 0,
    y1 = 0;
  for (let i = 0; i < N; i++) {
    const a = alpha[i] / 255;
    for (let c = 0; c < 3; c++) {
      const v = data[i * 3 + c];
      out[i * 4 + c] = a > 0 && a < 1 ? Math.max(0, Math.min(255, Math.round((v - 255 * (1 - a)) / a))) : v;
    }
    out[i * 4 + 3] = alpha[i];
    if (alpha[i] > 24) {
      const x = i % W;
      const y = (i - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 <= x0 || y1 <= y0) return null;
  const pad = Math.round(Math.max(W, H) * 0.01);
  const left = Math.max(0, x0 - pad);
  const top = Math.max(0, y0 - pad);
  const width = Math.min(W, x1 + pad + 1) - left;
  const height = Math.min(H, y1 + pad + 1) - top;

  const webp = await sharp(out, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left, top, width, height })
    .webp({ quality: 86, alphaQuality: 90, effort: 5 })
    .toBuffer();
  return { webp, width, height };
}

const result = {};
let made = 0;
for (const [listing, photos] of Object.entries(manifest.listings)) {
  if (only && listing !== only) continue;
  for (const [n, p] of photos.entries()) {
    const file = path.join(root, p.original);
    const c = await cut(file);
    if (!c) continue;
    const name = `${String(n + 1).padStart(2, "0")}.webp`;
    const dir = path.join(root, "public/cutouts", listing);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), c.webp);
    result[p.url] = { url: `/cutouts/${listing}/${name}`, width: c.width, height: c.height };
    made++;
    console.log(`${p.url} -> /cutouts/${listing}/${name} (${c.width}x${c.height}, ${Math.round(c.webp.length / 1024)} KB)`);
  }
}

const outFile = path.join(root, "data/cutouts.json");
let previous = {};
if (only) {
  try {
    previous = JSON.parse(await readFile(outFile, "utf8")).photos ?? {};
  } catch {}
}
await writeFile(
  outFile,
  JSON.stringify({ _doc: "Written by scripts/cutouts.mjs. Photo URL -> backdrop-free WebP for dark stages.", photos: { ...previous, ...result } }, null, 1) + "\n",
);
console.log(`${made} cut-outs written`);
