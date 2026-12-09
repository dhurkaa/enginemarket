// Reads what a PDF needs from a TrueType font file: which glyph draws each character, how wide each glyph
// is, and the handful of measurements a PDF font descriptor asks for.
//
// Why a font is embedded at all: the fonts every PDF reader has built in cover Western European letters
// only. An invoice to "Čadca" or "Nováková" set in them prints wrong letters. The documents therefore carry
// their own font (assets/fonts/Geist-Regular.ttf, SIL Open Font Licence), whole.

export interface PdfFont {
  /** The font file, embedded as it is. */
  data: Buffer;
  name: string;
  unitsPerEm: number;
  /** In 1/1000 of the font size, as PDF measures glyphs. */
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  italicAngle: number;
  numGlyphs: number;
  /** Advance width of each glyph, in 1/1000 of the font size. */
  widths: number[];
  /** The glyph for a character, or 0 (the font's "missing" box) when it has none. */
  glyphOf(codePoint: number): number;
}

export class FontError extends Error {}

export function parseFont(data: Buffer): PdfFont {
  const need = (ok: boolean, what: string) => {
    if (!ok) throw new FontError(`not a usable TrueType font: ${what}`);
  };
  need(data.length > 12, "file too short");
  const scaler = data.readUInt32BE(0);
  need(scaler === 0x00010000 || scaler === 0x74727565, "outlines are not TrueType");
  const tables = new Map<string, { off: number; len: number }>();
  const count = data.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const o = 12 + i * 16;
    need(o + 16 <= data.length, "table directory runs past the file");
    tables.set(data.toString("latin1", o, o + 4), { off: data.readUInt32BE(o + 8), len: data.readUInt32BE(o + 12) });
  }
  const table = (tag: string) => {
    const t = tables.get(tag);
    need(!!t && t.off + t.len <= data.length, `table ${tag} is missing`);
    return t!;
  };
  for (const tag of ["glyf", "loca", "head", "hhea", "hmtx", "maxp", "cmap"]) table(tag);

  const head = table("head").off;
  const unitsPerEm = data.readUInt16BE(head + 18);
  need(unitsPerEm > 0, "unitsPerEm is zero");
  const k = 1000 / unitsPerEm;
  const scale = (v: number) => Math.round(v * k);
  const bbox: [number, number, number, number] = [
    scale(data.readInt16BE(head + 36)),
    scale(data.readInt16BE(head + 38)),
    scale(data.readInt16BE(head + 40)),
    scale(data.readInt16BE(head + 42)),
  ];

  const hhea = table("hhea").off;
  const ascent = scale(data.readInt16BE(hhea + 4));
  const descent = scale(data.readInt16BE(hhea + 6));
  const numHMetrics = data.readUInt16BE(hhea + 34);
  const numGlyphs = data.readUInt16BE(table("maxp").off + 4);
  need(numHMetrics > 0 && numHMetrics <= numGlyphs, "horizontal metrics do not match the glyph count");

  const hmtx = table("hmtx");
  need(hmtx.len >= numHMetrics * 4, "hmtx is too short");
  const widths: number[] = new Array(numGlyphs);
  let lastWidth = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < numHMetrics) lastWidth = scale(data.readUInt16BE(hmtx.off + g * 4));
    widths[g] = lastWidth;
  }

  // Cap height comes from OS/2 version 2 and later; without it, a fraction of the ascent is close enough.
  let capHeight = Math.round(ascent * 0.7);
  const os2 = tables.get("OS/2");
  if (os2 && os2.len >= 90 && data.readUInt16BE(os2.off) >= 2) capHeight = scale(data.readInt16BE(os2.off + 88));

  let italicAngle = 0;
  const post = tables.get("post");
  if (post && post.len >= 8) italicAngle = data.readInt32BE(post.off + 4) / 65536;

  // The font's name for the PDF: its PostScript name (name id 6), reduced to what a PDF name may hold.
  let name = "EmbeddedFont";
  const nameT = tables.get("name");
  if (nameT) {
    const n = data.readUInt16BE(nameT.off + 2);
    const strings = nameT.off + data.readUInt16BE(nameT.off + 4);
    for (let i = 0; i < n; i++) {
      const r = nameT.off + 6 + i * 12;
      if (data.readUInt16BE(r) !== 3 || data.readUInt16BE(r + 6) !== 6) continue;
      const len = data.readUInt16BE(r + 8);
      const off = strings + data.readUInt16BE(r + 10);
      let s = "";
      for (let j = 0; j + 1 < len; j += 2) s += String.fromCharCode(data.readUInt16BE(off + j));
      const clean = s.replace(/[^A-Za-z0-9-]/g, "");
      if (clean) name = clean;
      break;
    }
  }

  // Character map: a Unicode subtable, the full one (format 12) if there is one, else the 16-bit one (format 4).
  const cmap = table("cmap").off;
  const subtables = data.readUInt16BE(cmap + 2);
  let f4 = -1;
  let f12 = -1;
  for (let i = 0; i < subtables; i++) {
    const r = cmap + 4 + i * 8;
    const platform = data.readUInt16BE(r);
    const encoding = data.readUInt16BE(r + 2);
    const off = cmap + data.readUInt32BE(r + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = data.readUInt16BE(off);
    if (format === 4 && f4 < 0) f4 = off;
    if (format === 12 && f12 < 0) f12 = off;
  }
  need(f4 >= 0 || f12 >= 0, "no Unicode character map");

  const fromFormat4 = (cp: number): number => {
    if (f4 < 0 || cp > 0xffff) return 0;
    const segX2 = data.readUInt16BE(f4 + 6);
    const ends = f4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    let lo = 0;
    let hi = segX2 / 2 - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (data.readUInt16BE(ends + mid * 2) < cp) lo = mid + 1;
      else hi = mid;
    }
    const start = data.readUInt16BE(starts + lo * 2);
    if (cp < start || cp > data.readUInt16BE(ends + lo * 2)) return 0;
    const delta = data.readInt16BE(deltas + lo * 2);
    const rangeOffset = data.readUInt16BE(ranges + lo * 2);
    if (rangeOffset === 0) return (cp + delta) & 0xffff;
    const g = data.readUInt16BE(ranges + lo * 2 + rangeOffset + (cp - start) * 2);
    return g === 0 ? 0 : (g + delta) & 0xffff;
  };
  const fromFormat12 = (cp: number): number => {
    if (f12 < 0) return 0;
    const groups = data.readUInt32BE(f12 + 12);
    let lo = 0;
    let hi = groups - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const g = f12 + 16 + mid * 12;
      const start = data.readUInt32BE(g);
      const end = data.readUInt32BE(g + 4);
      if (cp < start) hi = mid - 1;
      else if (cp > end) lo = mid + 1;
      else return data.readUInt32BE(g + 8) + (cp - start);
    }
    return 0;
  };
  const cache = new Map<number, number>();
  const glyphOf = (cp: number) => {
    let g = cache.get(cp);
    if (g === undefined) {
      g = fromFormat12(cp) || fromFormat4(cp);
      if (g >= numGlyphs) g = 0;
      cache.set(cp, g);
    }
    return g;
  };

  return { data, name, unitsPerEm, ascent, descent, capHeight, bbox, italicAngle, numGlyphs, widths, glyphOf };
}
