// Checks the translated message files against the English one: same keys, same placeholders, same tags,
// plural forms that parse. Run by `npm run messages:check` and by the unit tests.
//
//   node scripts/messages-check.mjs            check messages/*.json
//   node scripts/messages-check.mjs --import sk path/to/sk.flat.txt
//                                              build messages/sk.json from a flat "key => text" list first
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const dir = path.join(root, "messages");

export function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "object" && v !== null) flatten(v, key, out);
    else out[key] = String(v);
  }
  return out;
}

/** Rebuilds the nested shape of `shape` (arrays included) from a flat map. */
function unflatten(flat, shape, prefix = "") {
  if (Array.isArray(shape)) return shape.map((v, i) => (typeof v === "object" && v !== null ? unflatten(flat, v, `${prefix}.${i}`) : flat[`${prefix}.${i}`]));
  const out = {};
  for (const [k, v] of Object.entries(shape)) {
    const key = prefix ? `${prefix}.${k}` : k;
    out[k] = typeof v === "object" && v !== null ? unflatten(flat, v, key) : flat[key];
  }
  return out;
}

/**
 * What a text refers to: {name}, the argument of {count, plural, …}, rich-text tags <link>, and for each
 * plural the categories it spells out ("count:plural:one,other"). Reads the ICU syntax properly, so the words
 * inside a plural branch ("{Cart, # engine}") are not mistaken for arguments.
 */
export function placeholders(text) {
  const names = new Set();
  let i = 0;
  const fail = () => {
    names.add("!malformed");
    i = text.length;
  };
  // A message: literal text and arguments, up to the "}" that closes the enclosing branch (or the end).
  const message = (nested) => {
    while (i < text.length) {
      const c = text[i];
      if (c === "}") {
        if (!nested) return fail();
        return;
      }
      if (c === "{") argument();
      else i++;
    }
    if (nested) fail();
  };
  const argument = () => {
    i++; // {
    const head = text.slice(i).match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*/);
    if (!head) return fail();
    const name = head[1];
    i += head[0].length;
    if (text[i] === "}") {
      names.add(name);
      i++;
      return;
    }
    if (text[i] !== ",") return fail();
    i++;
    const kind = text.slice(i).match(/^\s*([a-z]+)\s*/);
    if (!kind) return fail();
    i += kind[0].length;
    if (text[i] === "}") {
      names.add(name);
      i++;
      return;
    }
    if (text[i] !== ",") return fail();
    i++;
    if (!["plural", "select", "selectordinal"].includes(kind[1])) {
      // {when, date, short}: a format with a style; nothing nested.
      const end = text.indexOf("}", i);
      if (end < 0) return fail();
      names.add(name);
      i = end + 1;
      return;
    }
    const categories = [];
    for (;;) {
      const sel = text.slice(i).match(/^\s*(=\d+|[A-Za-z]+)\s*\{/);
      if (!sel) break;
      categories.push(sel[1]);
      i += sel[0].length;
      message(true);
      if (text[i] !== "}") return fail();
      i++;
    }
    const tail = text.slice(i).match(/^\s*\}/);
    if (!tail || !categories.length) return fail();
    i += tail[0].length;
    names.add(name);
    names.add(
      name +
        ":" +
        kind[1] +
        ":" +
        categories
          .filter((c) => !c.startsWith("="))
          .sort()
          .join(","),
    );
  };
  message(false);
  for (const m of text.matchAll(/<\/?([A-Za-z][A-Za-z0-9]*)>/g)) names.add("<" + m[1] + ">");
  return [...names].sort();
}

/** The same, without the plural categories: what must be identical in every language. */
const references = (text) => placeholders(text).filter((n) => !/:(plural|select|selectordinal):/.test(n));

/** Plural categories each language needs, beyond explicit "=0" cases. */
const PLURALS = { en: ["one", "other"], de: ["one", "other"], sk: ["one", "few", "other"], cs: ["one", "few", "other"] };

export function problems(locale, en, tr) {
  const out = [];
  const a = flatten(en);
  const b = flatten(tr);
  for (const key of Object.keys(a)) {
    if (!(key in b)) {
      out.push(`${locale}: missing ${key}`);
      continue;
    }
    const want = references(a[key]).join(" ");
    const got = references(b[key]).join(" ");
    if (want !== got) out.push(locale + ": " + key + " refers to [" + got + "], English to [" + want + "]");
    if (!b[key].trim() && a[key].trim()) out.push(locale + ": " + key + " is empty");
    for (const p of placeholders(b[key])) {
      const m = p.match(/^(\w+):plural:(.*)$/);
      if (!m) continue;
      const have = m[2].split(",");
      for (const cat of PLURALS[locale] ?? ["other"]) if (!have.includes(cat)) out.push(locale + ": " + key + ' has no "' + cat + '" form for ' + m[1]);
    }
  }
  for (const key of Object.keys(b)) if (!(key in a)) out.push(`${locale}: ${key} does not exist in English`);
  return out;
}

const read = (l) => JSON.parse(fs.readFileSync(path.join(dir, `${l}.json`), "utf8"));

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))) {
  const en = read("en");
  const i = process.argv.indexOf("--import");
  if (i > 0) {
    const [locale, file] = process.argv.slice(i + 1);
    const flat = {};
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const at = line.indexOf(" => ");
      if (at < 0) throw new Error(`no " => " in: ${line.slice(0, 60)}`);
      flat[line.slice(0, at).trim()] = line.slice(at + 4);
    }
    const enFlat = flatten(en);
    // What is not translated yet stays out of the file: the site shows the English text for it.
    const known = Object.fromEntries(Object.entries(flat).filter(([k]) => k in enFlat));
    const unknown = Object.keys(flat).filter((k) => !(k in enFlat));
    if (unknown.length) console.error(`${locale}: ${unknown.length} key(s) not in English, ignored: ${unknown.slice(0, 5).join(", ")}`);
    const complete = { ...enFlat, ...known };
    fs.writeFileSync(path.join(dir, `${locale}.json`), `${JSON.stringify(unflatten(complete, en), null, 2)}\n`);
    const untranslated = Object.keys(enFlat).filter((k) => !(k in known));
    console.log(
      `${locale}: wrote ${Object.keys(known).length} of ${Object.keys(enFlat).length} texts${untranslated.length ? `; still English: ${untranslated.slice(0, 8).join(", ")}` : ""}`,
    );
  }
  const all = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== "en.json")
    .map((f) => f.replace(".json", ""));
  const found = all.flatMap((l) => problems(l, en, read(l)));
  if (found.length) {
    console.error(found.slice(0, 60).join("\n"));
    console.error(`${found.length} problem(s)`);
    process.exit(1);
  }
  console.log(`messages: ${all.join(", ")} match English (${Object.keys(flatten(en)).length} texts each)`);
}
