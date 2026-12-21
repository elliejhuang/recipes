/**
 * Kitchen voice commands, answered by rules alone: no model, no network.
 *
 * Speech recognition hands back plain sentences ("how many grams is a quarter
 * cup of oats"), so each intent is a pattern over normalized text, and the
 * answers come from the same unit and food tables the rest of the app uses.
 * Anything that doesn't match says so plainly instead of guessing.
 */
import { lookupFood } from "@/lib/food-data";
import { formatQuantity, normalizeUnit, toBase, unitFamily } from "@/lib/units";

export type Answer =
  | { kind: "say"; text: string }
  | { kind: "timer"; text: string; seconds: number }
  | { kind: "cancel-timer"; text: string }
  | { kind: "time-left"; text: string }
  | { kind: "unknown"; text: string };

const ML_PER_CUP = 236.588;

/* Spoken numbers come back as words or fractions; turn them into digits. */
const SPOKEN: [RegExp, string][] = [
  [/\bone and a half\b/g, "1.5"],
  [/\b(\d+) and a half\b/g, "$1.5"],
  [/\b(\d+) and a quarter\b/g, "$1.25"],
  [/\bthree quarters?( of)?( an?)?\b/g, "0.75"],
  [/\btwo thirds?( of)?( an?)?\b/g, "0.667"],
  [/\b(a|one) third( of)?( an?)?\b/g, "0.333"],
  [/\b(a|one) quarter( of)?( an?)?\b/g, "0.25"],
  [/\bhalf an?\b/g, "0.5"],
  [/\b(a|one) half( of)?( an?)?\b/g, "0.5"],
  [/\b(\d+)\s*\/\s*(\d+)\b/g, "FRAC:$1:$2"],
];

const WORDS: Record<string, string> = {
  a: "1", an: "1", one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9", ten: "10", fifteen: "15",
  twenty: "20", thirty: "30", forty: "40", fifty: "50", hundred: "100",
};

export function normalize(input: string): string {
  let s = ` ${input.toLowerCase().replace(/[’']/g, "").replace(/[?,!.]/g, " ").replace(/-/g, " ")} `;
  for (const [pattern, replacement] of SPOKEN) s = s.replace(pattern, replacement);
  s = s.replace(/FRAC:(\d+):(\d+)/g, (_, a, b) => String(Number(a) / Number(b)));
  s = s.replace(/\b[a-z]+\b/g, (w) => WORDS[w] ?? w);
  // Recognizers write "100g" and "2tbsp" glued together.
  s = s.replace(/(\d)([a-z])/g, "$1 $2");
  // "two hundred fifty" arrives as "2 100 50".
  s = s.replace(/\b(\d{1,2}) 100\b/g, (_, n) => String(Number(n) * 100));
  s = s.replace(/\b(\d+00) (\d{1,2})\b/g, (_, a, b) => String(Number(a) + Number(b)));
  return s.replace(/\s+/g, " ").trim();
}

const UNIT_WORD =
  "(cups?|tablespoons?|tbsps?|teaspoons?|tsps?|grams?|g|ounces?|oz|pounds?|lbs?|milliliters?|ml|kilograms?|kg|liters?|l)";

/** Say a number the way you'd read it off a measuring cup. */
export function speakable(n: number, unit: string): string {
  const unitFamilyOf = unitFamily(normalizeUnit(unit));
  if (unitFamilyOf === "weight" && /gram/.test(unit)) {
    const rounded = n >= 100 ? Math.round(n / 5) * 5 : Math.round(n);
    return `${rounded} ${rounded === 1 ? "gram" : "grams"}`;
  }
  if (/^m?l/.test(unit) || /milliliter/.test(unit)) return `${Math.round(n)} ${unit}`;
  if (/ounce|pound/.test(unit)) {
    const r = Math.round(n * 10) / 10;
    return `${r} ${r === 1 ? unit.replace(/s$/, "") : unit}`;
  }
  // Snap to the marks on a measuring cup or spoon: quarters of a cup, halves
  // of a spoon. "1.85 cups" is not something anyone can pour.
  const step = /cup/.test(unit) ? 0.25 : /teaspoon/.test(unit) ? 0.25 : 0.5;
  const snapped = Math.max(step, Math.round(n / step) * step);
  const thirds = Math.round(n * 3) / 3;
  n = Math.abs(thirds - n) < Math.abs(snapped - n) && /cup/.test(unit) ? thirds : snapped;
  const glyph = formatQuantity(n);
  const words = glyph
    .replace(/^(\d+)½/, "$1 and a half").replace(/^½/, "half a")
    .replace(/^(\d+)¼/, "$1 and a quarter").replace(/^¼/, "a quarter")
    .replace(/^(\d+)¾/, "$1 and three quarters").replace(/^¾/, "three quarters of a")
    .replace(/^(\d+)⅓/, "$1 and a third").replace(/^⅓/, "a third of a")
    .replace(/^(\d+)⅔/, "$1 and two thirds").replace(/^⅔/, "two thirds of a")
    .replace(/^⅛/, "an eighth of a");
  const singular = n <= 1 || /of a$|half a$/.test(words);
  const label = singular ? unit.replace(/s$/, "") : unit.replace(/([^s])$/, "$1s");
  return `${words} ${label}`;
}

/** Full unit names for speaking, from whatever was heard. */
export function spokenUnit(heard: string): string {
  const unit = normalizeUnit(heard);
  const names: Record<string, string> = {
    cup: "cups", tbsp: "tablespoons", tsp: "teaspoons", g: "grams", oz: "ounces",
    lb: "pounds", ml: "milliliters", kg: "kilograms", l: "liters",
  };
  return unit ? names[unit] ?? heard : heard;
}

/**
 * Converts between any two measures. Weight ↔ volume needs the food's
 * density, which comes from its grams-per-cup in the food table.
 */
export function convert(
  quantity: number,
  fromHeard: string,
  toHeard: string,
  food: string | null,
): Answer {
  const from = normalizeUnit(fromHeard);
  const to = normalizeUnit(toHeard);
  if (!from || !to) return { kind: "unknown", text: "I didn't catch the units." };

  const base = toBase(quantity, from);
  const perTarget = toBase(1, to);
  if (base === null || perTarget === null) {
    return { kind: "unknown", text: "I can only convert weights and volumes." };
  }

  const fromFamily = unitFamily(from);
  const toFamily = unitFamily(to);
  const what = food ? ` of ${food}` : "";
  const lead = `${speakable(quantity, spokenUnit(fromHeard))}${what} is`;

  if (fromFamily === toFamily) {
    return { kind: "say", text: `${lead} ${speakable(base / perTarget, spokenUnit(toHeard))}.` };
  }

  const entry = food ? lookupFood(food) : null;
  if (!entry?.gramsPerCup) {
    return {
      kind: "unknown",
      text: food
        ? `I don't know how much a cup of ${food} weighs, so I can't switch between weight and volume for it.`
        : "Weight to volume depends on the food. Say which food, like: 100 grams of oats in cups.",
    };
  }
  const grams = fromFamily === "volume" ? (base / ML_PER_CUP) * entry.gramsPerCup : base;
  const ml = fromFamily === "weight" ? (base / entry.gramsPerCup) * ML_PER_CUP : base;
  const result = toFamily === "weight" ? grams / perTarget : ml / perTarget;
  return { kind: "say", text: `${lead} about ${speakable(result, spokenUnit(toHeard))}.` };
}

/** The conversion and timer intents; null when the sentence is neither. */
export function answerCore(input: string): Answer | null {
  const s = normalize(input);
  const num = "(\\d+(?:\\.\\d+)?)";

  // "set a timer for 8 minutes", "set a 40 second timer", "timer 90 seconds"
  let m =
    s.match(new RegExp(`timer (?:for )?${num} (minutes?|mins?|seconds?|secs?)`)) ??
    s.match(new RegExp(`${num} (minutes?|mins?|seconds?|secs?) timer`));
  if (m) {
    const n = Number(m[1]);
    const seconds = /^s/.test(m[2]) ? n : n * 60;
    const label = /^s/.test(m[2]) ? `${n} second` : `${n} minute`;
    return { kind: "timer", seconds, text: `Timer set for ${label}${n === 1 ? "" : "s"}.` };
  }

  if (/\b(cancel|stop|clear|kill)\b.*\btimer\b|\btimer\b.*\b(off|cancel|stop)\b/.test(s)) {
    return { kind: "cancel-timer", text: "Timer cancelled." };
  }
  if (/\b(time left|how long left|how much time|timer at)\b/.test(s)) {
    return { kind: "time-left", text: "" };
  }

  // "how many grams is in a cup of rice", "how many cups are there in 150 grams of rice"
  m = s.match(
    new RegExp(`how many ${UNIT_WORD} (?:(?:is|are|in|of|there|does|do|make|makes|it|would|be)\\s)*${num} ${UNIT_WORD}(?: of)?(?: (.+))?$`),
  );
  if (m) return convert(Number(m[2]), m[3], m[1], m[4]?.trim() || null);

  // "convert 150 grams of oats to cups", "150 grams of oats in cups"
  m = s.match(new RegExp(`(?:convert |what is |whats |how much is )?${num} ${UNIT_WORD}(?: of)? ?(.*?) (?:to|in|into) ${UNIT_WORD}$`));
  if (m) return convert(Number(m[1]), m[2], m[4], m[3]?.trim() || null);

  return null;
}

export function answer(input: string): Answer {
  return (
    answerCore(input) ?? {
      kind: "unknown",
      text: `Sorry, I can't answer that one yet. I heard: "${input.trim()}".`,
    }
  );
}
