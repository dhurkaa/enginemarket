import { CAR_FITMENTS, type CarFitment } from "@/content/cars.en";
import { ENGINE_REFERENCE, type EngineReference } from "@/content/engines.en";

export type CarHit = { car: CarFitment; id: string; family: EngineReference; searchCode: string; score: number };

const GENERIC = new Set(["series", "class", "coupe", "convertible", "saloon", "touring", "models", "and", "xdrive", "sdrive", "rex"]);
const MAKE_WORDS = new Set(["bmw", "mercedes", "benz", "mercedesbenz", "amg", "mercedesamg", "toyota", "morgan", "ineos", "rolls", "royce", "rollsroyce"]);

export const compact = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const words = (s: string) =>
  s
    .split(/[\s/,–-]+/)
    .map(compact)
    .filter(Boolean);

function queryWords(q: string): string[] {
  const out: string[] = [];
  for (const w of words(q)) {
    if (w === "d" && out.length && /\d$/.test(out[out.length - 1])) out[out.length - 1] += "d";
    else out.push(w);
  }
  return out;
}

const boundaryPrefix = (q: string, key: string) => key.length > q.length && key.startsWith(q) && !(/\d/.test(q[q.length - 1]) && /\d/.test(key[q.length]));

type Keys = { phrases: Set<string>; words: Set<string>; chassis: Set<string> };

function keysOf(c: CarFitment): Keys {
  const phrases = new Set<string>();
  const ws = new Set<string>();
  const addPhrase = (parts: string[]) => {
    for (let i = 1; i <= parts.length; i++) phrases.add(parts.slice(0, i).join(""));
  };
  const series = words(c.series);
  for (const w of [...words(c.make), ...series]) ws.add(w);
  if (series.length) addPhrase(series);
  for (const m of c.models) {
    const mw = words(m);
    mw.forEach((w) => ws.add(w));
    addPhrase(mw);
    if (series.length) addPhrase([...series, ...mw]);
  }
  if (c.label) words(c.label).forEach((w) => ws.add(w));
  const chassis = new Set(c.chassis.map(compact));
  chassis.forEach((k) => ws.add(k));
  return { phrases, words: ws, chassis };
}

const familyByName = new Map(ENGINE_REFERENCE.map((f) => [f.name, f]));

export function familySearchCode(f: EngineReference): string {
  return f.match.source.replace(/\(\w+\\s\*\)\?/g, "").replace(/[^A-Za-z0-9]/g, "");
}

export function carId(c: CarFitment): string {
  return compact([c.make, c.series, c.models[0] ?? "", c.chassis[0] ?? ""].join(" ")) + "-" + compact(c.family);
}

export const carYears = (c: CarFitment) => (c.years && !c.chassisText.includes(c.years) ? c.years : null);

export function carName(c: CarFitment): string {
  if (c.label) return `${c.make} ${c.label}`;
  return [c.make, c.series, c.models.join(" / ")].filter(Boolean).join(" ");
}

const INDEX = CAR_FITMENTS.map((car) => ({ car, id: carId(car), keys: keysOf(car), family: familyByName.get(car.family) })).filter(
  (x): x is { car: CarFitment; id: string; keys: Keys; family: EngineReference } => x.family != null,
);

export function carById(id: string): CarHit | null {
  const x = INDEX.find((i) => i.id === id);
  return x ? { car: x.car, id: x.id, family: x.family, searchCode: familySearchCode(x.family), score: 0 } : null;
}

export function matchCars(q: string, limit = 6): CarHit[] {
  const whole = compact(q);
  const qw = queryWords(q);
  if (whole.length < 2 || qw.every((w) => MAKE_WORDS.has(w))) return [];
  const hits: CarHit[] = [];
  for (const { car, id, keys, family } of INDEX) {
    let score = 0;
    if (keys.chassis.has(whole) || keys.phrases.has(whole)) score = 3;
    else if (whole.length >= 3 && [...keys.phrases].some((k) => boundaryPrefix(whole, k))) score = 2;
    else {
      const meaningful = qw.filter((w) => !MAKE_WORDS.has(w));
      const each = (w: string) => keys.words.has(w) || keys.phrases.has(w) || (w.length >= 2 && [...keys.words, ...keys.phrases].some((k) => boundaryPrefix(w, k)));
      const specific = meaningful.length > 1 || (meaningful.length === 1 && meaningful[0].length >= 3 && !GENERIC.has(meaningful[0]));
      if (specific && meaningful.every(each)) score = 1;
    }
    if (score) hits.push({ car, id, family, searchCode: familySearchCode(family), score });
  }
  const best = Math.max(0, ...hits.map((h) => h.score));
  return hits.filter((h) => h.score === best).slice(0, limit);
}

/** Every car in the fitted-at-the-factory data, for the step-by-step finder. */
export function allCars(): CarHit[] {
  return INDEX.map((x) => ({ car: x.car, id: x.id, family: x.family, searchCode: familySearchCode(x.family), score: 0 }));
}
