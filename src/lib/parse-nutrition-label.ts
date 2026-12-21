import type { MacroOverride } from "./nutrition";
import { parseIngredientLine, type ParsedIngredient } from "./parse-ingredient";
import { toBase, unitFamily } from "./units";

export type NutritionLabel = {
  /** What the label calls one serving, as printed: "2/3 cup (55g)". */
  serving: string | null;
  servingQuantity: number | null;
  servingUnit: string | null;
  /** What a counted serving is a number of: "link" in "2 links", "egg" in
   *  "1 large egg". */
  servingThing: string | null;
  /** The weight in brackets after the serving, when there is one. */
  servingGrams: number | null;
  servingMl: number | null;
  perServing: MacroOverride;
};

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;

/** "Total Fat 8g" → 8. OCR reads "0g" as "Og" often enough to undo here. */
function grams(text: string, label: string): number | null {
  const match = new RegExp(`${label}[^\\d\\n<]{0,12}(<\\s*)?${NUMBER}\\s*g\\b`, "i").exec(text);
  if (!match) return null;
  // "<1g" is how labels say "a trace".
  return match[1] ? 0 : Number(match[2]);
}

/**
 * Pulls the numbers off a US-style Nutrition Facts panel, read by OCR. The
 * panel's wording is fixed by regulation, so matching its labels is reliable
 * even when the layout around them isn't. Returns null without a calorie
 * count, since that's the one number the app can't do without.
 */
export function parseNutritionLabel(ocr: string): NutritionLabel | null {
  const text = ocr
    .replace(/\b[Oo](?=\s*m?g\b)/g, "0")
    .replace(/(\d)\s*[Oo](?=\s*m?g\b)/g, "$10")
    .replace(/[|]/g, " ");

  // "Calories 230" — not "Calories from Fat 70", and not the footnote's
  // "2,000 calories a day", whose number comes first.
  const calorieMatch = /calories(?!\s*from)[^\d\n]{0,8}\n?\s*(\d{1,3}(?:,\d{3})+|\d{1,4})/i.exec(text);
  if (!calorieMatch) return null;

  const servingLine = /serving\s*size[:\s]*([^\n]+)/i.exec(text)?.[1]?.trim() ?? null;
  const parsedServing = servingLine ? parseIngredientLine(servingLine) : null;
  const bracketG = servingLine ? /\(?\s*(\d+(?:\.\d+)?)\s*g\b/i.exec(servingLine) : null;
  const bracketMl = servingLine ? /\(?\s*(\d+(?:\.\d+)?)\s*ml\b/i.exec(servingLine) : null;

  return {
    serving: servingLine,
    servingQuantity: parsedServing?.quantity ?? null,
    servingUnit: parsedServing?.unit ?? null,
    servingThing: parsedServing?.unit ?? parsedServing?.name ?? null,
    servingGrams: bracketG ? Number(bracketG[1]) : null,
    servingMl: bracketMl ? Number(bracketMl[1]) : null,
    perServing: {
      calories: Number(calorieMatch[1].replace(/,/g, "")),
      proteinG: grams(text, "protein"),
      carbsG: grams(text, String.raw`total\s*carb[a-z]*\.?`),
      fatG: grams(text, String.raw`total\s*fat`),
      fiberG: grams(text, String.raw`(?:dietary\s*)?fib(?:er|re)`),
      sugarG: grams(text, String.raw`total\s*sugars?`) ?? grams(text, String.raw`(?<!added\s)sugars?`),
    },
  };
}

/**
 * How many of the label's servings an ingredient line is: "1 cup" against a
 * "2/3 cup" serving is 1.5. Weights and volumes convert; counts match when
 * they count the same thing ("1 sausage link" against "2 links"). A line with no amount is one
 * serving. Null when the two can't be compared ("a handful" against "28g").
 */
export function servingsIn(line: ParsedIngredient, label: NutritionLabel): number | null {
  if (line.quantity === null) return 1;
  const family = unitFamily(line.unit);

  if (family === "count") {
    if (!label.servingQuantity) return null;
    const thing = label.servingThing ? singular(label.servingThing) : null;
    const lineThings = [line.unit, line.name?.split(/\s+/).at(-1)]
      .filter((w): w is string => Boolean(w))
      .map(singular);
    // A bare count on both sides ("1" serving, "2" of something) matches too.
    if (thing === null ? !line.unit : lineThings.includes(thing)) {
      return line.quantity / label.servingQuantity;
    }
    return null;
  }

  const amount = toBase(line.quantity, line.unit);
  if (amount === null) return null;
  if (label.servingQuantity && unitFamily(label.servingUnit) === family) {
    const serving = toBase(label.servingQuantity, label.servingUnit);
    if (serving) return amount / serving;
  }
  if (family === "weight" && label.servingGrams) return amount / label.servingGrams;
  if (family === "volume" && label.servingMl) return amount / label.servingMl;
  return null;
}

export function scaleMacros(macros: MacroOverride, factor: number): MacroOverride {
  const scale = (n: number | null) => (n == null ? null : Math.round(n * factor * 10) / 10);
  return {
    calories: scale(macros.calories),
    proteinG: scale(macros.proteinG),
    carbsG: scale(macros.carbsG),
    fatG: scale(macros.fatG),
    fiberG: scale(macros.fiberG),
    sugarG: scale(macros.sugarG),
  };
}

function singular(word: string): string {
  const w = word.toLowerCase().trim();
  if (w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
