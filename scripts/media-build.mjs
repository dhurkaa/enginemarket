/**
 * Media pipeline for the client's engine photographs.
 *
 *   node scripts/media-build.mjs [--import <folder of the client's unzipped photo folders>]
 *
 * --import  copies every photograph once (exact duplicates by SHA-256 are skipped and recorded) into
 *           media/originals/<folder slug>/<short name>.jpg, byte for byte. Originals are never edited.
 * Always    builds the web copies listed in media/assignments.json into public/engines/<id>/NN.jpg and
 *           public/brand/<name>.jpg (EXIF orientation applied, metadata stripped, long edge at most
 *           1600 px, never enlarged) and writes data/media-manifest.json.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const ORIG = path.join(root, "media/originals");
const args = process.argv.slice(2);
const importDir = args.includes("--import") ? path.resolve(args[args.indexOf("--import") + 1]) : null;
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const short = (f) => f.replace(/^WhatsApp Image \d{4}-\d{2}-\d{2} at /, "").replace(/\.jpe?g$/i, "");

const indexFile = path.join(ORIG, "index.json");
let index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, "utf8")) : { files: {}, duplicates: [] };

if (importDir) {
  const folders = JSON.parse(fs.readFileSync(path.join(root, "media/folders.json"), "utf8"));
  const seen = new Map(Object.entries(index.files).map(([k, v]) => [v.sha256, k]));
  for (const [folder, slug] of Object.entries(folders)) {
    if (folder.startsWith("_")) continue;
    const dir = path.join(importDir, folder);
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort();
    if (!files.length) index.emptyFolders = [...new Set([...(index.emptyFolders ?? []), folder])];
    for (const f of files) {
      const buf = fs.readFileSync(path.join(dir, f));
      const h = sha(buf);
      const key = `${slug}/${short(f)}`;
      if (seen.has(h) && seen.get(h) !== key) {
        index.duplicates.push({ source: `${folder}/${f}`, sameAs: seen.get(h) });
        continue;
      }
      seen.set(h, key);
      fs.mkdirSync(path.join(ORIG, slug), { recursive: true });
      fs.writeFileSync(path.join(ORIG, `${key}.jpg`), buf);
      const m = await sharp(buf).metadata();
      index.files[key] = { sha256: h, source: `${folder}/${f}`, width: m.width, height: m.height, bytes: buf.length };
    }
  }
  const uniq = new Map();
  for (const d of index.duplicates) uniq.set(d.source, d);
  index.duplicates = [...uniq.values()];
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 1) + "\n");
  console.log(`imported ${Object.keys(index.files).length} originals, ${index.duplicates.length} duplicates skipped`);
}

const a = JSON.parse(fs.readFileSync(path.join(root, "media/assignments.json"), "utf8"));
const need = (src) => {
  const meta = index.files[src];
  if (!meta) throw new Error(`media/assignments.json names ${src}, which is not in media/originals (a duplicate or a typo?)`);
  return meta;
};

async function web(src, out) {
  const input = path.join(ORIG, `${src}.jpg`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const info = await sharp(input)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile(out);
  return { width: info.width, height: info.height, bytes: info.size };
}

const manifest = { generatedAt: new Date().toISOString(), listings: {}, site: {}, unassigned: [], unused: [] };
fs.rmSync(path.join(root, "public/engines"), { recursive: true, force: true });
fs.rmSync(path.join(root, "public/brand"), { recursive: true, force: true });
const used = new Set();
for (const [id, photos] of Object.entries(a.listings)) {
  manifest.listings[id] = [];
  let n = 0;
  for (const p of photos) {
    const meta = need(p.src);
    if (used.has(p.src)) throw new Error(`${p.src} is assigned twice`);
    used.add(p.src);
    n++;
    const rel = `/engines/${id}/${String(n).padStart(2, "0")}.jpg`;
    const w = await web(p.src, path.join(root, "public", rel));
    manifest.listings[id].push({ url: rel, alt: p.alt, role: p.role ?? "view", original: `media/originals/${p.src}.jpg`, source: meta.source, sha256: meta.sha256, ...w });
  }
}
for (const s of a.site ?? []) {
  const meta = need(s.src);
  used.add(s.src);
  const rel = `/brand/${s.name}.jpg`;
  const w = await web(s.src, path.join(root, "public", rel));
  manifest.site[s.name] = { url: rel, alt: s.alt, original: `media/originals/${s.src}.jpg`, source: meta.source, ...w };
}
const noted = new Set((a.unassigned ?? []).map((u) => u.src));
manifest.unassigned = a.unassigned ?? [];
manifest.unused = Object.keys(index.files).filter((k) => !used.has(k) && !noted.has(k));
manifest.duplicates = index.duplicates;
manifest.emptyFolders = index.emptyFolders ?? [];
fs.writeFileSync(path.join(root, "data/media-manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
const count = Object.values(manifest.listings).reduce((s, l) => s + l.length, 0);
console.log(`built ${count} listing photos for ${Object.keys(manifest.listings).length} listings, ${Object.keys(manifest.site).length} brand photos; ${manifest.unused.length} originals not selected, ${manifest.unassigned.length} held back with a reason`);
