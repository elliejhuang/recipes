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

/**
 * Cup weights for spoken answers where the food table has none, or files the food under something heavier or lighter
 * (pumpkin puree under pumpkin). Kept apart from the table, which the recipes' calories are worked out from.
 */
const CUP_G: [RegExp, number | null][] = [
  // Sold by the scoop, and too different from one another to guess.
  [/\bprotein powder\b/, null],
  [/\b(reddi.?whi?p|whipped cream|cool whip)\b/, 40],
  [/\begg whites?\b/, 243],
  [/\bpumpkin (puree|purée)\b/, 245],
  [/\bsalsa\b/, 240],
  [/\b(yogh?urt|oikos)\b/, 245],
];

/** What a cup of a food weighs in grams, or null when that isn't known. */
export function cupGrams(food: string): number | null {
  const own = CUP_G.find(([pattern]) => pattern.test(food.toLowerCase()));
  return own ? own[1] : (lookupFood(food)?.gramsPerCup ?? null);
}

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
  // "0/0" or "1/0" isn't a number; drop it rather than say NaN.
  s = s.replace(/FRAC:(\d+):(\d+)/g, (_, a, b) => (Number(b) === 0 ? "" : String(Number(a) / Number(b))));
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
  if (unitFamilyOf === "weight" && /^grams?$/.test(unit)) {
    const rounded = n >= 100 ? Math.round(n / 5) * 5 : Math.round(n);
    return `${rounded} ${rounded === 1 ? "gram" : "grams"}`;
  }
  if (/^m?l/.test(unit) || /milliliter/.test(unit)) return `${Math.round(n)} ${unit}`;
  if (/ounce|pound|kilogram/.test(unit)) {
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
  // The number she asked for comes first: "245 grams in 1 cup of Greek yogurt."
  const answer = (result: string): Answer => ({ kind: "say", text: `${result.charAt(0).toUpperCase()}${result.slice(1)} in ${speakable(quantity, spokenUnit(fromHeard))}${what}.` });

  if (fromFamily === toFamily) {
    // Nothing is guessed here, so it's the whole number: 8 ounces is 227 grams, not 225.
    if (to === "g") return answer(`${Math.round(base)} ${Math.round(base) === 1 ? "gram" : "grams"}`);
    return answer(speakable(base / perTarget, spokenUnit(toHeard)));
  }

  const perCup = food ? cupGrams(food) : null;
  if (!perCup) {
    return {
      kind: "unknown",
      text: food
        ? `I don't know how much a cup of ${food} weighs, so I can't switch between weight and volume for it.`
        : "Weight to volume depends on the food. Say which food, like: 100 grams of oats in cups.",
    };
  }
  const grams = fromFamily === "volume" ? (base / ML_PER_CUP) * perCup : base;
  const ml = fromFamily === "weight" ? (base / perCup) * ML_PER_CUP : base;
  const result = toFamily === "weight" ? grams / perTarget : ml / perTarget;
  return answer(speakable(result, spokenUnit(toHeard)));
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};
const TIME_UNIT = "(hours?|hrs?|minutes?|mins?|seconds?|secs?)";
const SECONDS_PER: Record<string, number> = { h: 3600, m: 60, s: 1 };

/** Seconds in "a minute and a half", "twenty five minutes", "1 hour 30 minutes"; null when no duration was said. */
export function parseDuration(input: string): number | null {
  let t = ` ${input.toLowerCase().replace(/[’']/g, "").replace(/[?,!]|\.(?!\d)/g, " ").replace(/-/g, " ")} `;
  const tens = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
  const ones = "one|two|three|four|five|six|seven|eight|nine";
  t = t.replace(new RegExp(`\\b(${tens}) (${ones})\\b`, "g"), (_, a, b) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]));
  t = t.replace(/\b[a-z]+\b/g, (w) => (w in NUMBER_WORDS ? String(NUMBER_WORDS[w]) : w));
  t = t.replace(new RegExp(`(\\d+) and a quarter ${TIME_UNIT}\\b`, "g"), (_, n, u) => `${Number(n) + 0.25} ${u}`);
  // Quarters, before "an hour" becomes "1 hour".
  t = t.replace(new RegExp(`\\b(an?|\\d+) ${TIME_UNIT} and a quarter\\b`, "g"), (_, n, u) => `${(Number(n) || 1) + 0.25} ${u}`);
  t = t.replace(new RegExp(`\\b(\\d+) quarters (?:of )?an? ${TIME_UNIT}\\b`, "g"), (_, n, u) => `${Number(n) * 0.25} ${u}`);
  t = t.replace(new RegExp(`\\b(?:an? )?quarter (?:of )?(?:an? )?${TIME_UNIT}\\b`, "g"), "0.25 $1");
  // First, or "two and a half minutes" loses its two.
  t = t.replace(new RegExp(`(\\d+(?:\\.\\d+)?) and a half ${TIME_UNIT}\\b`, "g"), (_, n, u) => `${Number(n) + 0.5} ${u}`);
  // Before "an hour" becomes "1 hour", or half an hour reads as a whole one.
  t = t.replace(new RegExp(`\\bhalf an? ${TIME_UNIT}\\b`, "g"), "0.5 $1");
  t = t.replace(new RegExp(`\\b(?:a|an) (?=${TIME_UNIT}\\b)`, "g"), "1 ");
  t = t.replace(new RegExp(`\\b(?:a|1) half ${TIME_UNIT}\\b`, "g"), "0.5 $1");
  t = t.replace(new RegExp(`(\\d+(?:\\.\\d+)?) ${TIME_UNIT} and a half\\b`, "g"), (_, n, u) => `${Number(n) + 0.5} ${u}`);
  let total = 0;
  let found = false;
  for (const m of t.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?) ?${TIME_UNIT}\\b`, "g"))) {
    total += Number(m[1]) * SECONDS_PER[m[2][0]];
    found = true;
  }
  return found ? Math.round(total) : null;
}

/** "1 minute and 30 seconds", "2 hours". */
function spokenDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = seconds % 60;
  const parts = [
    h ? `${h} hour${h === 1 ? "" : "s"}` : "",
    m ? `${m} minute${m === 1 ? "" : "s"}` : "",
    sec ? `${sec} second${sec === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
}

/** The conversion and timer intents; null when the sentence is neither. */
export function answerCore(input: string): Answer | null {
  const s = normalize(input);
  const num = "(\\d+(?:\\.\\d+)?)";

  // "set a timer for 8 minutes", "a minute and a half", "twenty five minutes", "1 hour 30 minutes"
  if (/\btimers?\b/.test(s)) {
    const seconds = parseDuration(input);
    if (seconds === 0) {
      return { kind: "unknown", text: "A timer needs some time on it. Try: set a timer for 5 minutes." };
    }
    if (seconds !== null) return { kind: "timer", seconds, text: `Timer set for ${spokenDuration(seconds)}.` };
  }

  if (/\b(cancel|stop|clear|kill)\b.*\btimer\b|\btimer\b.*\b(off|cancel|stop)\b/.test(s)) {
    return { kind: "cancel-timer", text: "Timer cancelled." };
  }
  if (/\b(time left|how long(?: is| have i got)? left|how much time|how much longer|timer at)\b/.test(s)) {
    return { kind: "time-left", text: "" };
  }

  // "what's 350 fahrenheit in celsius", "convert 350 degrees to celsius", "what's 180 in fahrenheit"
  const heat = s.match(new RegExp(`\\b${num}(?: degrees?)?(?: (celsius|centigrade|fahrenheit|c|f))? (?:to|in|into) (?:degrees )?(celsius|centigrade|fahrenheit|c|f)$`));
  if (heat) {
    const toC = !heat[3].startsWith("f");
    const n = Number(heat[1]);
    // To the nearest 5, like an oven dial; a thermometer in meat needs the degree.
    const exact = toC ? ((n - 32) * 5) / 9 : (n * 9) / 5 + 32;
    const out = exact >= 120 ? Math.round(exact / 5) * 5 : Math.round(exact);
    return { kind: "say", text: `${n} ${toC ? "Fahrenheit" : "Celsius"} is about ${out} ${toC ? "Celsius" : "Fahrenheit"}.` };
  }

  // "how much does a cup of rice weigh", "... weigh in grams"
  const weigh = s.match(new RegExp(`\\bhow much (?:does|do|would) ${num} ${UNIT_WORD}(?: of)? (.+?) weigh(?: in ${UNIT_WORD})?$`));
  if (weigh) return convert(Number(weigh[1]), weigh[2], weigh[4] ?? "grams", weigh[3]);

  // "how many grams is in a cup of rice", "how many cups are there in 150 grams of rice"
  let m = s.match(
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
