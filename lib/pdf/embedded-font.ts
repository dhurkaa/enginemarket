import "server-only";
import fs from "node:fs";
import path from "node:path";
import { parseFont, type PdfFont } from "./font";

// The font order documents are set in: Geist Regular, shipped with the application (assets/fonts, SIL Open
// Font Licence 1.1). Read and parsed once per process.

let font: PdfFont | null = null;

export function documentFont(): PdfFont {
  font ??= parseFont(fs.readFileSync(path.join(process.cwd(), "assets", "fonts", "Geist-Regular.ttf")));
  return font;
}
