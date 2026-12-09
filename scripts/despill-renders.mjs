// Removes the red rim from the studio renders (public/renders/studio-*.webp).
//
// The renders came with a thin, saturated red outline along the engine's edge. Red is the brand's colour for
// actions, and on the product it reads as a generation artefact. This takes the red out of pixels that are
// pure red (red far above both green and blue) and leaves every other colour alone: copper, orange and warm
// metal have much more green than a pure red and are not touched.
//
//   node scripts/despill-renders.mjs            rewrites the three files in place
//   node scripts/despill-renders.mjs --check    reports how much pure red each file holds, changes nothing
//
// Run it once on new renders; running it again changes nothing more (there is no pure red left to remove).
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { despill, redness } from "./despill-rule.mjs";

const dir = path.join(process.cwd(), "public", "renders");
const check = process.argv.includes("--check");

for (const file of fs.readdirSync(dir).filter((f) => /^studio-.*\.webp$/.test(f))) {
  const full = path.join(dir, file);
  // Read through a buffer: on Windows an image opened by path stays locked and cannot be rewritten in place.
  const { data, info } = await sharp(fs.readFileSync(full)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let touched = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const next = despill(r, data[i + 1], data[i + 2]);
    if (next !== r) {
      if (redness(r, data[i + 1], data[i + 2]) > 0.5) touched++;
      data[i] = next;
    }
  }
  const share = ((touched / (info.width * info.height)) * 100).toFixed(3);
  if (check) {
    console.log(`${file}: ${touched} pure-red pixels (${share} %)`);
    continue;
  }
  const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .webp({ quality: 90, effort: 6 })
    .toBuffer();
  fs.writeFileSync(full, out);
  console.log(`${file}: ${touched} pure-red pixels neutralised (${share} %), ${Math.round(out.length / 1024)} KB`);
}
