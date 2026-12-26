import { formatQuantity, formatUnit, KNOWN_UNITS, normalizeUnit, parseQuantity } from "./units";
import { splitAmount } from "./parse-ingredient";

/** The quick sizes offered on a recipe: half, double, four times. */
export const SCALES = [0.5, 2, 4] as const;

const FRACTION = "[¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]";
const NUMBER = String.raw`(?:\d+[\s-]+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+\s*${FRACTION}|${FRACTION}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)`;
/** One measure: a number (or a range of two), then maybe a unit. */
const MEASURE = new RegExp(String.raw`(${NUMBER})(\s*(?:-|–|—|to)\s*)?(${NUMBER})?(\s*-?\s*)([a-z]+\b)?`, "i");

const METRIC = new Set(["g", "kg", "ml", "l"]);

function write(value: number, unit: string | null): string {
  if (unit && METRIC.has(unit)) return String(Math.round(value * 100) / 100);
  // An eighth is the smallest fraction worth writing; under that, enough digits not to lose it.
  return value > 0 && value < 0.12 ? String(Number(value.toPrecision(2))) : formatQuantity(value);
}

/** "cup" or "cups" to suit the new number, in the spelling the line uses. */
function unitFor(word: string, unit: string, value: number): string {
  const bare = word.toLowerCase();
  if (bare === formatUnit(unit, 1) || bare === formatUnit(unit, 2)) return formatUnit(unit, value);
  if (/^(teaspoon|tablespoon|ounce|pound|gram|kilogram|milliliter|liter|pint|quart|gallon)s?$/.test(bare)) return `${word.replace(/s$/i, "")}${value > 1 ? "s" : ""}`;
  return word;
}

/** Scales the measure `text` starts with. Whatever follows it is kept. */
function scaleMeasure(text: string, factor: number): string {
  const m = text.match(MEASURE);
  if (!m || m.index !== 0) return text;
  const [all, low, joiner, high, gap, word] = m;
  const known = word && KNOWN_UNITS.has(word.toLowerCase()) ? normalizeUnit(word) : null;
  const from = parseQuantity(low).value;
  if (from === null) return text;
  const to = joiner && high ? parseQuantity(high).value : null;
  const last = (to ?? from) * factor;
  const numbers = to === null ? write(last, known) : `${write(from * factor, known)}${joiner}${write(last, known)}`;
  // A joiner with no second number ("2 to taste") belongs to the words after it.
  const between = to === null ? (joiner ?? "") : "";
  return `${numbers}${between}${gap}${word ? (known ? unitFor(word, known, last) : word) : ""}${text.slice(all.length)}`;
}

/**
 * An ingredient line for `factor` times as much: "1 1/2 cups rice" doubled is "3 cups rice". A weight in brackets is for
 * the whole line, so it follows ("1 cup (150 g) yogurt"), unless it's the size of one thing ("2 (15 oz) cans", "80 g each").
 * A line with no amount ("salt, to taste") is left alone.
 */
export function scaleLine(line: string, factor: number): string {
  if (factor === 1) return line;
  const text = line.trim();

  // "1 14-oz can": the 14 oz is the can's size.
  const sized = text.match(new RegExp(String.raw`^(\d+)(\s+\d+(?:\.\d+)?[- ]?(?:oz|ounces?|g|grams?|lbs?|ml)\b[- ]?)(cans?|jars?|packages?|bottles?|bags?|box(?:es)?)\b`, "i"));
  if (sized) {
    const n = Number(sized[1]) * factor;
    const unit = normalizeUnit(sized[3]);
    return `${write(n, null)}${sized[2]}${unit ? unitFor(sized[3], unit, n) : sized[3]}${text.slice(sized[0].length)}`;
  }

  let head = text;
  if (splitAmount(text).amount) head = scaleMeasure(text, factor);
  else {
    // "one onion", "half a lemon", "a pinch of salt".
    const { value, length } = parseQuantity(text);
    if (value === null || !length || /^\d/.test(text)) return line;
    head = scaleMeasure(`${value} ${text.slice(length).trim().replace(/^an?\s+/i, "")}`, factor);
  }

  // "1 cup plus 1 tbsp flour", "1 lb 2 oz potatoes": the second half of one amount.
  const units = String.raw`(?:cups?|c|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l)\.?`;
  head = head.replace(
    new RegExp(String.raw`^(${NUMBER}\s*${units}\s+(?:(?:plus|and|\+)\s+)?)(${NUMBER}\s*${units}(?=\s|$).*)$`, "i"),
    (_, first: string, second: string) => first + scaleMeasure(second, factor),
  );

  return head.replace(/\(([^)]*)\)/g, (whole, inner: string, at: number) => {
    if (/\beach\b/i.test(inner) || new RegExp(String.raw`^\s*${NUMBER}\s*$`).test(head.slice(0, at))) return whole;
    const parts = inner.split(/(,\s*)/).map((part) => {
      const lead = part.match(/^\s*(?:about|scant|heaping|~)?\s*/i)![0];
      const m = part.slice(lead.length).match(MEASURE);
      return m && m.index === 0 && m[5] && KNOWN_UNITS.has(m[5].toLowerCase()) ? lead + scaleMeasure(part.slice(lead.length), factor) : part;
    });
    return `(${parts.join("")})`;
  });
}

/** How many servings a scaled recipe makes. They're whole numbers, so half of 1 stays 1, a smaller one. */
export const scaleServings = (servings: number, factor: number) => Math.min(99, Math.max(1, Math.round(servings * factor)));

/** What a per-serving number becomes: the whole recipe's worth times `factor`, shared by the new servings. */
export const perServingFactor = (servings: number, factor: number) => (servings * factor) / scaleServings(servings, factor);

export const scaleWord = (factor: number) => (factor === 0.5 ? "Halved" : factor === 2 ? "Doubled" : factor === 4 ? "Quadrupled" : `Made ${factor}×`);
