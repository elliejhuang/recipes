/**
 * Turns a recipe's ingredient slots into the list on the counter, says how
 * much of each in grams first and a measuring-cup amount after, and works out
 * what a changed amount does to the macros.
 */
import { estimateIngredient, toGrams, type EstimateInput, type Macros } from "@/lib/nutrition";
import { lookupFood } from "@/lib/food-data";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { formatMeasure, formatQuantity, formatUnit, normalizeUnit, toBase, unitFamily } from "@/lib/units";
import { speakable, spokenUnit } from "@/lib/voice/intents";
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

/** A cup of yogurt, for brands the food table only knows by the container. */
const YOGURT_CUP_G = 245;

/** The weight a line gives in brackets, for one of whatever it counts: 150 for "1 Oikos cup (150 g)", 75 for "2 pitas (150 g)". */
function writtenGramsEach(line: string): number | null {
  const p = parseIngredientLine(line);
  const m = line.match(/\(\s*(?:about |~\s*)?(\d+(?:\.\d+)?)\s*-?\s*(kg|g|grams?|oz|ounces?|lbs?|pounds?)\b([^)]*)\)/i);
  if (!m || !p.quantity) return null;
  const grams = toBase(Number(m[1]), normalizeUnit(m[2]));
  if (grams === null) return null;
  // "2 (15 oz) cans" and "2 cans (15 oz each)" give the weight of one.
  const each = /\beach\b/i.test(m[3]) || /^\s*[\d\s./¼½¾⅓⅔⅛]+$/.test(line.slice(0, m.index));
  return each ? grams : grams / p.quantity;
}

/** What an ingredient weighs: its own weight, the one its line gives in brackets, or the food table's. Null when unknown. */
export function gramsOf(ing: CookIngredient): number | null {
  const { quantity: q, unit } = ing;
  if (q === null) return null;
  if (unitFamily(unit) === "weight") return toBase(q, unit);
  // A changed amount rewrites the line without its brackets, so look at the recipe's own words too.
  for (const line of [ing.line, ing.base, ing.written?.line, ...(ing.written?.options ?? [])]) {
    if (!line || nameOfLine(line).toLowerCase() !== ing.name.toLowerCase() || parseIngredientLine(line).unit !== unit) continue;
    const each = writtenGramsEach(line);
    if (each !== null) return each * q;
  }
  const known = toGrams(asInput(ing));
  if (known !== null) return known;
  const ml = unitFamily(unit) === "volume" ? toBase(q, unit) : null;
  return ml !== null && /\b(yogh?urt|oikos)\b/i.test(ing.name) ? (ml / 236.588) * YOGURT_CUP_G : null;
}

/** The amount in the unit that was asked for ("about 150 grams"), or null when it can't be worked out. */
export function amountIn(ing: CookIngredient, asked: string): string | null {
  const to = normalizeUnit(asked);
  const one = to ? toBase(1, to) : null;
  if (!to || one === null || ing.quantity === null) return null;
  const say = (n: number) => speakable(n, spokenUnit(to));
  if (unitFamily(ing.unit) === unitFamily(to)) {
    const same = say(toBase(ing.quantity, ing.unit)! / one);
    return ing.unit === to ? same : `about ${same}`;
  }
  const grams = gramsOf(ing);
  if (grams === null) return null;
  if (unitFamily(to) === "weight") return `about ${say(grams / one)}`;
  const cup = lookupFood(ing.name)?.gramsPerCup;
  return cup ? `about ${say(((grams / cup) * 236.588) / one)}` : null;
}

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

  const grams = toGrams(asInput(ing));
  if (grams === null) return { primary: measure, secondary: "", spoken: spokenMeasure, brief: spokenMeasure };
  const g = roundGrams(grams);
  const gSpoken = `${g} ${g === 1 ? "gram" : "grams"}`;
  if (unit === "g") return { primary: `${g} g`, secondary: "", spoken: gSpoken, brief: gSpoken };
  return {
    primary: `${g} g`,
    secondary: measure,
    spoken: `about ${gSpoken}, or ${spokenMeasure}`,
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
