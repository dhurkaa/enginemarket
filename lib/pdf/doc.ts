import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { PdfFont } from "./font";

// A small PDF writer: A4 pages of text, lines and filled rectangles in one embedded font. It exists so that
// order documents can be produced without a PDF library (the brief: add a dependency only when it removes
// real risk). What it does is deliberately little; what it writes is plain PDF 1.7:
//
//   one Type0 font with the whole TrueType file embedded (Identity-H, so any character the font has can be
//   written), its widths, and a ToUnicode map so that text can be selected, searched and read aloud;
//   page content compressed; document title, author, language and dates.
//
// Coordinates are in points from the top left corner of the page, y downwards, because that is how a
// document is laid out; the writer turns them into PDF's bottom-up coordinates.

export type Rgb = readonly [number, number, number];
export interface TextOptions {
  size?: number;
  /** Drawn with a thin outline in the same colour: the font file has one weight. */
  bold?: boolean;
  color?: Rgb;
  align?: "left" | "right" | "center";
}
export interface PdfMeta {
  title: string;
  author: string;
  subject?: string;
  /** BCP 47, for screen readers. */
  lang?: string;
  created: Date;
}

export const A4 = { width: 595.28, height: 841.89 } as const;
const BLACK: Rgb = [0, 0, 0];

/** Characters with no outline of their own that Intl formatting produces: all are drawn as a space. */
const SPACES = new Set([0x00a0, 0x202f, 0x2009, 0x2007, 0x200a, 0x2002, 0x2003]);

const num = (n: number) => {
  const s = (Math.round(n * 1000) / 1000).toFixed(3).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
};
const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");

export class PdfDoc {
  readonly width = A4.width;
  readonly height = A4.height;
  private pages: string[][] = [[]];
  /** The page being drawn on. */
  private cursor = 0;
  /** glyph → the character it was used for, for the ToUnicode map. */
  private used = new Map<number, number>();
  private readonly space: number;
  private readonly fallback: number;

  private readonly font: PdfFont;
  private readonly meta: PdfMeta;

  constructor(font: PdfFont, meta: PdfMeta) {
    this.font = font;
    this.meta = meta;
    this.space = font.glyphOf(0x20);
    this.fallback = font.glyphOf(0x3f) || 0;
  }

  get pageCount() {
    return this.pages.length;
  }

  addPage() {
    this.pages.push([]);
    this.cursor = this.pages.length - 1;
  }

  /** Runs `draw` once per page, drawing on that page: for footers that need the page count. */
  eachPage(draw: (page: number, pages: number) => void) {
    const back = this.cursor;
    this.pages.forEach((_, i) => {
      this.cursor = i;
      draw(i + 1, this.pages.length);
    });
    this.cursor = back;
  }

  private glyphs(text: string): number[] {
    const out: number[] = [];
    for (const ch of text.normalize("NFC")) {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x20 || cp === 0x7f || cp === 0xad || cp === 0x200b) continue;
      let g = SPACES.has(cp) ? this.space : this.font.glyphOf(cp);
      let shown = cp;
      if (!g) {
        // A character the font cannot draw is shown as "?": visibly not right, never silently dropped.
        g = this.fallback;
        shown = 0x3f;
      }
      if (!this.used.has(g)) this.used.set(g, SPACES.has(cp) ? 0x20 : shown);
      out.push(g);
    }
    return out;
  }

  widthOf(text: string, size: number): number {
    let w = 0;
    for (const g of this.glyphs(text)) w += this.font.widths[g] ?? 1000;
    return (w * size) / 1000;
  }

  /** Breaks text into lines no wider than `maxWidth`: at spaces, and inside a word only when the word alone is too wide. */
  wrap(text: string, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (this.widthOf(next, size) <= maxWidth) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        line = word;
        while (this.widthOf(line, size) > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && this.widthOf(line.slice(0, cut), size) > maxWidth) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** One line of text; `y` is its baseline. Returns the width drawn. */
  text(text: string, x: number, y: number, o: TextOptions = {}): number {
    const size = o.size ?? 10;
    const color = o.color ?? BLACK;
    const glyphs = this.glyphs(text);
    if (!glyphs.length) return 0;
    const width = (glyphs.reduce((w, g) => w + (this.font.widths[g] ?? 1000), 0) * size) / 1000;
    const left = o.align === "right" ? x - width : o.align === "center" ? x - width / 2 : x;
    const rgb = color.map(num).join(" ");
    const ops = this.pages[this.cursor];
    ops.push(
      "BT",
      `${rgb} rg`,
      o.bold ? `${rgb} RG ${num(size * 0.032)} w 2 Tr` : "0 Tr",
      `/F1 ${num(size)} Tf`,
      `${num(left)} ${num(this.height - y)} Td`,
      `<${glyphs.map(hex4).join("")}> Tj`,
      "ET",
    );
    return width;
  }

  line(x1: number, y1: number, x2: number, y2: number, o: { width?: number; color?: Rgb } = {}) {
    const ops = this.pages[this.cursor];
    ops.push(`${(o.color ?? BLACK).map(num).join(" ")} RG ${num(o.width ?? 0.5)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`);
  }

  rect(x: number, y: number, w: number, h: number, fill: Rgb) {
    const ops = this.pages[this.cursor];
    ops.push(`${fill.map(num).join(" ")} rg ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  bytes(): Buffer {
    const f = this.font;
    const objects: Buffer[] = [];
    const add = (body: string | Buffer) => objects.push(typeof body === "string" ? Buffer.from(body, "latin1") : body);
    const stream = (dict: string, data: Buffer) => {
      const z = deflateSync(data, { level: 9 });
      return Buffer.concat([Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, "latin1"), z, Buffer.from("\nendstream", "latin1")]);
    };
    // Text for the document information: UTF-16 with a byte order mark, as hex, so any language is safe.
    const str = (s: string) => {
      let out = "FEFF";
      for (let i = 0; i < s.length; i++) out += hex4(s.charCodeAt(i));
      return `<${out}>`;
    };
    const d = this.meta.created;
    const p2 = (n: number) => String(n).padStart(2, "0");
    const date = `(D:${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z)`;
    const lang = this.meta.lang && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(this.meta.lang) ? ` /Lang (${this.meta.lang})` : "";

    const firstPage = 9;
    const kids = this.pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(" ");
    add(`<< /Type /Catalog /Pages 2 0 R${lang} /ViewerPreferences << /DisplayDocTitle true >> >>`); // 1
    add(`<< /Type /Pages /Kids [${kids}] /Count ${this.pages.length} >>`); // 2
    add(`<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>`); // 3
    add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /DW 1000 /W [0 [${f.widths.join(" ")}]] /CIDToGIDMap /Identity >>`,
    ); // 4
    add(
      `<< /Type /FontDescriptor /FontName /${f.name} /Flags 4 /FontBBox [${f.bbox.join(" ")}] /ItalicAngle ${num(f.italicAngle)} /Ascent ${f.ascent} /Descent ${f.descent} /CapHeight ${f.capHeight} /StemV 80 /FontFile2 6 0 R >>`,
    ); // 5
    add(stream(`/Length1 ${f.data.length}`, f.data)); // 6

    const pairs = [...this.used.entries()].sort((a, b) => a[0] - b[0]);
    const utf16 = (cp: number) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp));
    const chunks: string[] = [];
    for (let i = 0; i < pairs.length; i += 100) {
      const part = pairs.slice(i, i + 100);
      chunks.push(`${part.length} beginbfchar\n${part.map(([g, cp]) => `<${hex4(g)}> <${utf16(cp)}>`).join("\n")}\nendbfchar`);
    }
    const cmap = [
      "/CIDInit /ProcSet findresource begin",
      "12 dict begin",
      "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /Adobe-Identity-UCS def",
      "/CMapType 2 def",
      "1 begincodespacerange",
      "<0000> <FFFF>",
      "endcodespacerange",
      ...chunks,
      "endcmap",
      "CMapName currentdict /CMap defineresource pop",
      "end",
      "end",
    ].join("\n");
    add(stream("", Buffer.from(cmap, "latin1"))); // 7
    add(
      `<< /Title ${str(this.meta.title)} /Author ${str(this.meta.author)}${this.meta.subject ? ` /Subject ${str(this.meta.subject)}` : ""} /Producer ${str(this.meta.author)} /CreationDate ${date} /ModDate ${date} >>`,
    ); // 8
    this.pages.forEach((ops, i) => {
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${firstPage + i * 2 + 1} 0 R >>`);
      add(stream("", Buffer.from(ops.join("\n"), "latin1")));
    });

    const parts: Buffer[] = [Buffer.from("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n", "latin1")];
    const offsets: number[] = [];
    let at = parts[0].length;
    objects.forEach((body, i) => {
      offsets.push(at);
      const obj = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), body, Buffer.from("\nendobj\n", "latin1")]);
      parts.push(obj);
      at += obj.length;
    });
    const id = createHash("md5").update(Buffer.concat(parts)).digest("hex").toUpperCase();
    const xref = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `, ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `)].join("\n");
    parts.push(Buffer.from(`${xref}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 8 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
    return Buffer.concat(parts);
  }
}
