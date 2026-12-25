/**
 * Turns a recipe's ingredient slots into the list on the counter, says how
 * much of each in grams first and a measuring-cup amount after, and works out
 * what a changed amount does to the macros.
 */
import { estimateIngredient, toGrams, type EstimateInput, type Macros } from "@/lib/nutrition";
import { lookupFood } from "@/lib/food-data";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { formatMeasure, formatQuantity, formatUnit, normalizeUnit, toBase, unitFamily } from "@/lib/units";
import { cupGrams, speakable, spokenUnit } from "@/lib/voice/intents";
import type { PlanMacros } from "@/lib/plan/types";
import type { CookIngredient, CookSlot } from "./types";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The parser hands names back lowercased; take the same words from the line as written. */
function asWritten(name: string, line: string): string {
  const at = line.toLowerCase().indexOf(name.toLowerCase());
  return at >= 0 ? line.slice(at, at + name.length) : name;
}

export function nameOfLine(line: string): string {
  const parsed = (parseIngredientLine(line).name || line).trim();
  return cap(asWritten(parsed, line));
}

/** Mid-sentence form: drop the sentence-start capital, keep "Greek", "BBQ". */
const midSentence = (name: string) =>
  /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;

/** The chosen option of every slot (a slot can have several chosen). */
export function buildIngredients(slots: CookSlot[]): CookIngredient[] {
  const out: CookIngredient[] = [];
  for (const slot of slots) {
    const options = slot.options.map((o) => o.line);
    slot.options.forEach((o, i) => {
      if (!o.selected) return;
      const p = parseIngredientLine(o.line);
      out.push({
        id: `${slot.name}#${i}`,
        name: nameOfLine(o.line),
        line: o.line,
        quantity: p.quantity,
        unit: p.unit,
        options,
        base: o.line,
        original: { line: o.line, quantity: p.quantity, unit: p.unit },
        written: { line: o.line, options },
        size: 1,
      });
    });
  }
  return out;
}

export const swapsOf = (ing: CookIngredient) => ing.options.filter((l) => l !== ing.base);

/**
 * `written` is the line the name came from: when given, the name keeps that line's casing,
 * except a capital that only starts the line ("Salt, to taste"), which drops mid-sentence.
 */
export function lineFor(name: string, quantity: number | null, unit: string | null, written?: string): string {
  const from = written?.trimStart() ?? "";
  const at = from ? from.toLowerCase().indexOf(name.toLowerCase()) : -1;
  const asWrote = at >= 0 ? from.slice(at, at + name.length) : name;
  const shown = at > 0 ? asWrote : midSentence(asWrote);
  return `${formatMeasure(quantity, unit)} ${shown}`.trim();
}

const asInput = (ing: Pick<CookIngredient, "name" | "line" | "quantity" | "unit">): EstimateInput => ({
  quantity: ing.quantity,
  unit: ing.unit,
  name: ing.name,
  raw: ing.line,
});

export type Amount = {
  /** Big text: "200 g", "2", "1 tbsp" or "–" when the line has no amount. */
  primary: string;
  /** Smaller, after: the measure a cook would reach for. */
  secondary: string;
  spoken: string;
  /** Spoken without the measure: "170 grams". */
  brief: string;
};

/** What one of something weighs, for spoken answers about foods the table doesn't count. */
const ONE_G: [RegExp, number][] = [
  [/\b(clementine|mandarin|tangerine)s?\b/i, 75],
  [/\bpears?\b/i, 180],
  [/\brice cakes?\b/i, 9],
  [/\b(medjool )?dates?\b/i, 24],
];

const BRACKETS = /\(([^)]*)\)/g;

/**
 * The other measure a line gives in brackets, for one of whatever the line counts: "1 Oikos cup (150 g)" is 150 g each,
 * "30 g oats (1/3 cup)" is 1/90 of a cup per gram. `want` picks the unit, or the kind of unit.
 */
function writtenEach(line: string, want: (unit: string | null) => boolean): { quantity: number; unit: string } | null {
  const p = parseIngredientLine(line);
  if (!p.quantity) return null;
  for (const m of line.matchAll(BRACKETS)) {
    const text = m[1].replace(/^\s*(?:about|scant|heaping|~)\s*/i, "");
    // One measure and nothing else, so not "(40 g grated, 80 g sliced)" or "(8 in)".
    const found = text.match(/^([\d\s./¼½¾⅓⅔⅛⅜⅝⅞]+?)\s*-?\s*([a-z]+)\.?(\s+each)?$/i);
    const unit = found ? normalizeUnit(found[2]) : null;
    if (!found || !unit || !want(unit)) continue;
    const quantity = parseIngredientLine(`${found[1]} ${unit} x`).quantity;
    if (!quantity) continue;
    // "2 (15 oz) cans" and "2 cans (15 oz each)" give the measure of one.
    const each = found[3] !== undefined || /^\s*[\d\s./¼½¾⅓⅔⅛]+$/.test(line.slice(0, m.index));
    return { quantity: each ? quantity : quantity / p.quantity, unit };
  }
  return null;
}

/** The same, for this ingredient at its current amount. A changed amount loses its brackets, so the recipe's own words count too. */
function writtenMeasure(ing: CookIngredient, want: (unit: string | null) => boolean) {
  for (const line of [ing.line, ing.base, ing.written?.line, ...(ing.written?.options ?? [])]) {
    if (!line || nameOfLine(line).toLowerCase() !== ing.name.toLowerCase() || parseIngredientLine(line).unit !== ing.unit) continue;
    const each = writtenEach(line, want);
    if (each) return { quantity: each.quantity * ing.quantity!, unit: each.unit };
  }
  return null;
}

/** Grams the recipe itself gives: said as they are, never rounded to the nearest 5. */
const saidGrams = (g: number) => {
  const n = Math.round(g * 10) / 10;
  return `${n} ${n === 1 ? "gram" : "grams"}`;
};

/** The weight the recipe gives in brackets, spoken: "150 grams" for "1 yogurt cup (150 g)". Null when it gives none. */
export function weightInLine(ing: CookIngredient): string | null {
  const written = ing.quantity === null ? null : writtenMeasure(ing, (u) => unitFamily(u) === "weight");
  return written ? saidGrams(toBase(written.quantity, written.unit)!) : null;
}

/** What some amount of a food weighs, or null when that isn't known. */
export function gramsOfFood(name: string, quantity: number, unit: string | null): number | null {
  const family = unitFamily(unit);
  if (family === "weight") return toBase(quantity, unit);
  if (family === "volume") {
    const cup = cupGrams(name);
    return cup ? (toBase(quantity, unit)! / 236.588) * cup : null;
  }
  const known = toGrams({ quantity, unit, name, raw: name });
  if (known !== null || unit) return known;
  const one = ONE_G.find(([pattern]) => pattern.test(name));
  return one ? one[1] * quantity : null;
}

/** What an ingredient weighs: its own weight, the one its line gives in brackets, or what the food usually does. */
export function gramsOf(ing: CookIngredient): number | null {
  if (ing.quantity === null) return null;
  if (unitFamily(ing.unit) === "weight") return toBase(ing.quantity, ing.unit);
  const written = writtenMeasure(ing, (u) => unitFamily(u) === "weight");
  return written ? toBase(written.quantity, written.unit) : gramsOfFood(ing.name, ing.quantity, ing.unit);
}

/** Says an amount given in the smallest measure (g or ml), stepping down from a cup or spoon it wouldn't fill. */
function sayMeasure(base: number, unit: string): string {
  const spoon = unit === "cup" && base < 45 ? "tbsp" : unit;
  const use = spoon === "tbsp" && base < 11 ? "tsp" : spoon;
  const said = speakable(base / toBase(1, use)!, spokenUnit(use));
  return use === unit ? said : `only about ${said}`;
}

/**
 * The amount in the unit that was asked for ("150 grams"), or null when it can't be worked out. `part` asks about
 * some of it: 0.5 for "half the yogurt".
 */
export function amountIn(whole: CookIngredient, asked: string, part = 1): string | null {
  const to = normalizeUnit(asked);
  if (!to || whole.quantity === null) return null;
  const ing = { ...whole, quantity: whole.quantity * part };
  // The recipe's own number, not rounded.
  if (to === "g" && ing.unit === "g") return saidGrams(ing.quantity);
  if (to === ing.unit) return unitFamily(to) === "count" ? countOf(ing.quantity, to) : speakable(ing.quantity, spokenUnit(to));

  if (unitFamily(to) === "count") {
    const written = writtenMeasure(ing, (u) => u === to);
    if (written) return countOf(written.quantity, to);
    const one = lookupFood(ing.name)?.gramsPerUnit?.[to];
    const grams = one ? gramsOf(ing) : null;
    return one && grams !== null ? `${countOf(Math.max(0.5, Math.round((grams / one) * 2) / 2), to)}` : null;
  }
  if (unitFamily(ing.unit) === unitFamily(to)) return sayMeasure(toBase(ing.quantity, ing.unit)!, to);
  const written = writtenMeasure(ing, (u) => unitFamily(u) === unitFamily(to));
  if (written) {
    const base = toBase(written.quantity, written.unit)!;
    return to === "g" ? saidGrams(base) : sayMeasure(base, to);
  }
  const grams = gramsOf(ing);
  if (grams === null) return null;
  if (unitFamily(to) === "weight") return sayMeasure(grams, to);
  const cup = cupGrams(ing.name);
  return cup ? sayMeasure((grams / cup) * 236.588, to) : null;
}

const countOf = (n: number, unit: string) => `${formatQuantity(n)} ${formatUnit(unit, n)}`;

const roundGrams = (g: number) => (g >= 100 ? Math.round(g / 5) * 5 : Math.round(g));

export function describeAmount(ing: CookIngredient): Amount {
  const { quantity: q, unit } = ing;
  if (q === null) return { primary: "–", secondary: "", spoken: "some", brief: "some" };
  const family = unitFamily(unit);
  const measure = formatMeasure(q, unit);
  const spokenMeasure = unit ? speakable(q, spokenUnit(unit)) : formatQuantity(q);

  if (family === "count") {
    const label = unit ? ` ${formatUnit(unit, q)}` : "";
    return { primary: `${formatQuantity(q)}${label}`, secondary: "", spoken: `${formatQuantity(q)}${label}`, brief: `${formatQuantity(q)}${label}` };
  }
  const ml = family === "volume" ? toBase(q, unit) : null;
  // Nobody weighs a teaspoon of salt: small spoonfuls stay as spoonfuls.
  if (ml !== null && ml < 30) return { primary: measure, secondary: "", spoken: spokenMeasure, brief: spokenMeasure };

  const grams = gramsOf(ing);
  if (grams === null) return { primary: measure, secondary: "", spoken: spokenMeasure, brief: spokenMeasure };
  // The recipe's own weight as written; only a weight worked out here is rounded.
  const given = unit === "g" || (family !== "weight" && writtenMeasure(ing, (u) => unitFamily(u) === "weight") !== null);
  const g = given ? Math.round(grams) : roundGrams(grams);
  const gSpoken = `${g} ${g === 1 ? "gram" : "grams"}`;
  if (unit === "g") return { primary: `${g} g`, secondary: "", spoken: gSpoken, brief: gSpoken };
  return {
    primary: `${g} g`,
    secondary: measure,
    spoken: `${gSpoken}, or ${spokenMeasure}`,
    brief: gSpoken,
  };
}


export type MacroResult = { macros: PlanMacros; approximate: boolean; changed: boolean };

/**
 * Per-serving macros for what's on the counter. Starts from the imported
 * numbers and adds the difference each changed ingredient makes (estimated
 * from the food table). Where the table doesn't know the food, the dish is
 * scaled by that ingredient's share of the change instead.
 */
export function computeMacros(base: PlanMacros, ings: CookIngredient[], servings: number): MacroResult {
  const per = Math.max(1, servings);
  const total: Record<"calories" | "proteinG" | "fatG" | "fiberG" | "carbsG", number> = {
    calories: base.calories,
    proteinG: base.proteinG,
    fatG: base.fatG,
    fiberG: base.fiberG,
    carbsG: base.carbsG ?? 0,
  };
  let scale = 1;
  let approximate = false;
  let changed = false;

  for (const ing of ings) {
    const o = ing.original;
    if (ing.line === o.line && ing.quantity === o.quantity && ing.unit === o.unit) continue;
    changed = true;
    const name = ing.name;
    const now = estimateIngredient(asInput(ing));
    const was = estimateIngredient({ quantity: o.quantity, unit: o.unit, name: nameOfLine(o.line), raw: o.line });
    const serving = (m: Macros, perServing: boolean) => (k: keyof Macros) => (m[k] ?? 0) / (perServing ? 1 : per);
    if (now.macros && was.macros) {
      const a = serving(now.macros, now.perServing);
      const b = serving(was.macros, was.perServing);
      total.calories += a("calories") - b("calories");
      total.proteinG += a("proteinG") - b("proteinG");
      total.fatG += a("fatG") - b("fatG");
      total.fiberG += a("fiberG") - b("fiberG");
      total.carbsG += a("carbsG") - b("carbsG");
      continue;
    }
    approximate = true;
    const from = toBase(o.quantity ?? NaN, o.unit);
    const to = toBase(ing.quantity ?? NaN, ing.unit);
    const sameLine = ing.line.toLowerCase().includes(name.toLowerCase()) && o.line.toLowerCase().includes(name.toLowerCase());
    let ratio: number | null = null;
    if (from && to && unitFamily(o.unit) === unitFamily(ing.unit)) ratio = to / from;
    else if (o.quantity && ing.quantity && o.unit === ing.unit) ratio = ing.quantity / o.quantity;
    if (ratio !== null && sameLine) scale *= 1 + (ratio - 1) / Math.max(1, ings.length);
  }

  const r = (n: number, d = 0) => Math.max(0, Math.round(n * scale * 10 ** d) / 10 ** d);
  return {
    macros: {
      calories: r(total.calories),
      proteinG: r(total.proteinG, 1),
      fatG: r(total.fatG, 1),
      fiberG: r(total.fiberG, 1),
      carbsG: base.carbsG === null && !changed ? null : r(total.carbsG, 1),
    },
    approximate,
    changed,
  };
}
