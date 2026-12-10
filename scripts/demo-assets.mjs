// Draws the pictures of the demo listings (public/demo/*.webp) from data/demo.seed.json.
//
// A demo listing is invented, so there is no photograph of it, and a photograph of a real engine would be a
// false statement. Each demo listing gets a card that says what it is: the word DEMO, its invented code, and
// "Fictional listing". Run again after changing the demo listings:  node scripts/demo-assets.mjs
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const out = path.join(root, "public", "demo");
fs.mkdirSync(out, { recursive: true });
const { engines } = JSON.parse(fs.readFileSync(path.join(root, "data", "demo.seed.json"), "utf8"));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const W = 1200;
const H = 900;

for (const e of engines) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="stage" cx="50%" cy="46%" r="72%">
      <stop offset="0%" stop-color="#2b3035"/><stop offset="58%" stop-color="#1b1f23"/><stop offset="100%" stop-color="#14171a"/>
    </radialGradient>
    <pattern id="hatch" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="28" stroke="#ffffff" stroke-opacity="0.045" stroke-width="10"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#stage)"/>
  <rect width="${W}" height="${H}" fill="url(#hatch)"/>
  <rect x="90" y="90" width="${W - 180}" height="${H - 180}" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="14 12"/>
  <text x="${W / 2}" y="400" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="210" font-weight="700" letter-spacing="24" fill="#ffffff" fill-opacity="0.92">DEMO</text>
  <text x="${W / 2}" y="520" text-anchor="middle" font-family="Consolas, 'Courier New', monospace" font-size="64" font-weight="700" fill="#f4505f">${esc(e.code)}</text>
  <text x="${W / 2}" y="610" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="38" fill="#a7afb6">Fictional listing · not a real engine</text>
</svg>`;
  const file = path.join(out, `${e.id}.webp`);
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 86 }).toBuffer();
  fs.writeFileSync(file, buf);
  console.log(`${path.relative(root, file)}  ${Math.round(buf.length / 1024)} KB`);
}
