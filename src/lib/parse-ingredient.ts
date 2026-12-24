import {
  KNOWN_UNITS,
  MODIFIERS,
  normalizeUnit,
  parseQuantity,
  toBase,
} from "./units";

export type ParsedIngredient = {
  raw: string;
  quantity: number | null;
  unit: string | null;
  name: string | null;
  note: string | null;
};

/**
 * Turns "2 (14.5 oz) cans diced tomatoes, drained" into its parts.
 *
 * The parse is deliberately forgiving: anything it can't confidently split
 * falls back to the whole line as the name, with `raw` always preserved so a
 * bad parse never loses what the recipe actually said.
 */
export function parseIngredientLine(line: string): ParsedIngredient {
  const raw = line.trim().replace(/\s+/g, " ");
  const empty: ParsedIngredient = {
    raw,
    quantity: null,
    unit: null,
    name: null,
    note: null,
  };
  if (!raw) return empty;

  let working = raw;
  let note: string | null = null;

  // Strip a leading bullet or dash some sites include in their markup.
  working = working.replace(/^[-•*▢□]\s*/, "");

  // "1 15-oz can beans": the 15-oz belongs to the can, like "1 (15 oz) can".
  working = working.replace(
    /^(\d+ )(\d+(?:\.\d+)?)[- ]?(oz|ounces?|g|grams?|lbs?|ml)\b[- ]?(?=(?:cans?|jars?|packages?|bottles?|bags?|boxes|box)\b)/i,
    "$1($2 $3) ",
  );

  // A parenthetical is nearly always a size or a clarification, not the name.
  // "2 (14.5 oz) cans" -> pull "(14.5 oz)" out before parsing the count.
  const parentheticals: string[] = [];
  working = working
    .replace(/\(([^)]*)\)/g, (_, inner: string) => {
      parentheticals.push(inner.trim());
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  let { value: quantity } = parseQuantity(working);
  const { length } = parseQuantity(working);
  if (length > 0) working = working.slice(length).trim();

  // A size word can sit between the amount and the unit — "2 medium cloves
  // garlic" — so step over any modifiers before looking for the unit, and
  // keep them for the note.
  const leadingModifiers: string[] = [];
  while (true) {
    const word = working.match(/^([A-Za-z-]+)\b/);
    if (!word || !MODIFIERS.has(word[1].toLowerCase())) break;
    // Only skip it if a real unit follows; otherwise "large eggs" would lose
    // its adjective for nothing.
    const rest = working.slice(word[0].length).trim();
    const next = rest.match(/^([A-Za-z.]+)\b/);
    if (!next || !isUnitToken(next[1])) break;
    leadingModifiers.push(word[1]);
    working = rest;
  }

  // The unit is the next token, if we recognize it.
  let unit: string | null = null;
  const unitMatch = working.match(/^([A-Za-z.]+)\b/);
  // "fl oz" is two words, so the single-token match below can't see it.
  const flOz = working.match(/^(?:fl\.?\s*oz\.?|fluid\s+ounces?)(?=\s|$)/i);
  if (flOz) {
    unit = "floz";
    working = working.slice(flOz[0].length).trim();
  } else if (unitMatch && isUnitToken(unitMatch[1])) {
    unit = normalizeUnit(unitMatch[1]);
    working = working.slice(unitMatch[0].length).trim();
  }

  if (leadingModifiers.length) note = leadingModifiers.join(" ");

  // An abbreviated unit leaves its full stop behind: "1 tsp. baking soda"
  // matches "tsp" and strands the "." at the head of the name.
  working = working.replace(/^\.\s*/, "");

  // "of" after a unit is filler: "2 cups of flour".
  working = working.replace(/^of\s+/i, "");

  // Compound amounts — "1½ cups plus 1 Tbsp. flour". Sum them when the units
  // are compatible, so this merges with plain "2 tbsp flour" on a shopping
  // list instead of becoming its own line named "1 tbsp. flour".
  const joiner = working.match(/^(?:plus|and|\+)\s+/i);
  // "1 lb. 2 oz. potatoes" has no joiner at all; it's the same compound when
  // the second amount is a smaller unit of the same kind.
  const bareCompound = !joiner && /^\d/.test(working);
  if ((joiner || bareCompound) && quantity !== null) {
    const rest = joiner ? working.slice(joiner[0].length) : working;
    const second = parseQuantity(rest);

    if (second.value !== null) {
      const afterSecond = rest.slice(second.length).trim();
      const secondUnitMatch = afterSecond.match(/^([A-Za-z.]+)\b/);

      if (secondUnitMatch && isUnitToken(secondUnitMatch[1])) {
        const secondUnit = normalizeUnit(secondUnitMatch[1]);
        const afterUnit = afterSecond
          .slice(secondUnitMatch[0].length)
          .replace(/^\.\s*/, "")
          .trim();

        const primaryBase = toBase(quantity, unit);
        const secondBase = toBase(second.value, secondUnit);
        const unitSize = unit ? toBase(1, unit) : null;

        if (primaryBase !== null && secondBase !== null && unitSize) {
          if (!bareCompound || secondBase < unitSize) {
            quantity = (primaryBase + secondBase) / unitSize;
            working = afterUnit;
          }
        } else if (
          unit === null &&
          joiner &&
          /^and/i.test(joiner[0]) &&
          second.value < 1 &&
          secondUnit
        ) {
          // "1 and 1/2 cups milk" is a mixed number with the word spelled out.
          quantity += second.value;
          unit = secondUnit;
          working = afterUnit;
        }
      }
    }
  }

  // Everything after the comma is preparation, not identity: "onion, finely
  // diced" is still onion on a shopping list.
  //
  // The catch is lines like "4 skinless, boneless chicken breasts", where the
  // first comma sits between two adjectives rather than after the food. So
  // skip past any comma whose left side is nothing but modifiers.
  let searchFrom = 0;
  while (true) {
    const commaIndex = working.indexOf(",", searchFrom);
    if (commaIndex <= 0) break;

    const head = working.slice(0, commaIndex).trim();
    const headIsAllModifiers = head
      .split(/\s+/)
      .every((w) => MODIFIERS.has(w.toLowerCase()));

    if (headIsAllModifiers) {
      // Drop the comma outright — it was punctuation between adjectives, and
      // leaving it in would strand it in the middle of the name.
      working = `${head} ${working.slice(commaIndex + 1).trim()}`;
      searchFrom = head.length + 1;
      continue;
    }

    note = working.slice(commaIndex + 1).trim() || null;
    working = head;
    break;
  }

  // Trailing prep phrases that arrive without a comma.
  const trailing = working.match(
    /\s+(?:to taste|as needed|for (?:serving|garnish|drizzling|dusting|brushing|frying)|if desired|or more|plus more.*)$/i,
  );
  if (trailing) {
    note = [note, trailing[0].trim()].filter(Boolean).join(", ");
    working = working.slice(0, trailing.index).trim();
  }

  // Leading prep adjectives belong in the note too, but only when stripping
  // them leaves something behind — "ground beef" must stay "ground beef".
  const words = working.split(" ");
  let start = 0;
  while (
    start < words.length - 1 &&
    MODIFIERS.has(words[start].toLowerCase()) &&
    // "ground" is prep for cinnamon but part of the name for meat.
    !(words[start].toLowerCase() === "ground" && GROUND_MEATS.has(words[start + 1].toLowerCase()))
  ) {
    start++;
  }
  if (start > 0) {
    const stripped = words.slice(0, start).join(" ");
    note = [stripped, note].filter(Boolean).join(", ");
    working = words.slice(start).join(" ");
  }

  if (parentheticals.length) {
    note = [note, ...parentheticals].filter(Boolean).join(", ");
  }

  const name = working.replace(/[.;:]+$/, "").trim().toLowerCase() || null;

  return {
    raw,
    quantity: quantity ?? null,
    unit,
    name,
    note: note?.replace(/\s+/g, " ").trim() || null,
  };
}

const GROUND_MEATS = new Set([
  "beef", "turkey", "pork", "chicken", "lamb", "veal", "bison", "meat", "sausage",
]);

function isUnitToken(token: string): boolean {
  const key = token.toLowerCase().replace(/\.$/, "");
  // "T" means tablespoon, but only capitalized — lowercase "t" is teaspoon.
  return KNOWN_UNITS.has(key) && normalizeUnit(token) !== null;
}

/**
 * Collapses names that mean the same thing on a shopping list, so "yellow
 * onion" and "onions" merge into one line instead of two.
 */
export function canonicalName(name: string): string {
  let n = name.toLowerCase().trim();
  n = n.replace(/^(fresh|dried|frozen|canned|raw|whole|organic|large|small|medium)\s+/g, "");
  // Depluralize, minus the words where the plural is the normal form.
  const keepPlural = new Set(["greens", "grits", "oats", "sprouts", "chives", "molasses", "hummus", "couscous", "asparagus"]);
  if (!keepPlural.has(n)) {
    // -ves words need their singular back before the generic -s rule turns
    // "leaves" into "leave".
    if (/(?:^|\s)(?:lea|loa|kni|hal|shel)ves$/.test(n)) n = n.slice(0, -3) + "f";
    // "chilies" is chili, not "chily"; same for the other -ie words.
    else if (/(?:^|\s)chilies$/.test(n)) n = n.slice(0, -2);
    else if (/(?:^|\s)(?:cook|brown|smooth|veggi|p|bagg)ies$/.test(n)) n = n.slice(0, -1);
    else if (n.endsWith("ies")) n = n.slice(0, -3) + "y";
    else if (/(ch|sh|ss|x|z)es$/.test(n)) n = n.slice(0, -2);
    else if (n.endsWith("oes")) n = n.slice(0, -2);
    else if (n.endsWith("s") && !n.endsWith("ss") && !n.endsWith("us")) n = n.slice(0, -1);
  }
  // "basil leaves" and "basil" are the same purchase. Only fold the suffix for
  // herbs though — "bay leaves" is its own thing and "bay" would be nonsense.
  const HERBS = new Set([
    "basil", "mint", "sage", "cilantro", "coriander", "parsley", "oregano",
    "thyme", "tarragon", "rosemary", "dill", "chive",
  ]);
  const suffix = n.match(/^(.+?)\s+(?:leaf|leave|sprig|stem)s?$/);
  if (suffix && HERBS.has(suffix[1].trim())) n = suffix[1].trim();

  return n.trim();
}

const NUMBER = String.raw`(?:\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½⅓⅔¼¾⅛⅜⅝⅞])`;
const AMOUNT_RE = new RegExp(
  String.raw`^\s*(${NUMBER}(?:\s+${NUMBER})?(?:\s*(?:-|–|to)\s*${NUMBER})?)\s*([a-zA-Z]+\.?)?\s*`,
);

/**
 * Splits a line into the amount as written ("1 1/2 cups", "100 g", "2") and
 * the rest ("rice (dry)"), so the amount can be edited on its own and put
 * back without touching the wording of the food.
 */
export function splitAmount(line: string): { amount: string; rest: string } {
  const m = line.match(AMOUNT_RE);
  if (!m) return { amount: "", rest: line.trim() };
  let amount = m[1];
  let restStart = m[1].length + (line.length - line.trimStart().length);
  const word = m[2];
  if (word && KNOWN_UNITS.has(word.toLowerCase().replace(/\.$/, ""))) {
    amount = `${m[1]} ${word}`;
    restStart = m[0].length;
  } else if (word && !/\s/.test(line.slice(restStart, restStart + 1))) {
    // A number run into a word that isn't a unit ("7up") is part of the name.
    return { amount: "", rest: line.trim() };
  }
  return { amount: amount.trim(), rest: line.slice(restStart).trim() };
}

/** The other way: an amount and a food back into one line. */
export function joinAmount(amount: string, rest: string): string {
  return [amount.trim(), rest.trim()].filter(Boolean).join(" ");
}

const DECIMAL_FRACTIONS: Record<string, string> = {
  "5": "1/2",
  "25": "1/4",
  "75": "3/4",
  "33": "1/3",
  "333": "1/3",
  "67": "2/3",
  "667": "2/3",
  "125": "1/8",
  "375": "3/8",
  "625": "5/8",
  "875": "7/8",
};

/**
 * A tighter spelling for a narrow column: "1-2 teaspoons" -> "1-2 tsp",
 * "0.5 cup" -> "1/2 cup". Display-only — the stored line is never touched, so
 * a fix sticks to however the recipe actually reads.
 */
export function shortenAmount(amount: string): string {
  return amount
    .replace(/\btablespoons?\b/gi, "tbsp")
    .replace(/\bteaspoons?\b/gi, "tsp")
    .replace(/(\d*)\.(\d+)/g, (match, whole: string, frac: string) => {
      const fraction = DECIMAL_FRACTIONS[frac];
      if (!fraction) return match;
      // "0.5" is just "1/2" — a leading zero isn't a whole number to keep.
      return whole && whole !== "0" ? `${whole} ${fraction}` : fraction;
    });
}

/** "basmati rice, 2 kg" → "2 kg basmati rice", the way the grocery list itself writes it. Anything less certain
 *  ("milk, 2%", "bread, 2nd loaf") is left exactly as typed. */
export function amountLast(text: string): string {
  const m = text.match(/^([^,\d]+),\s*((?:[1-9]\d*(?:\.\d+|\/\d+| \d+\/\d+)?|0?\.\d+))(?:\s*([a-z]+)\.?)?(\s*,[^\d]+)?$/i);
  if (!m || (m[3] && !KNOWN_UNITS.has(m[3].toLowerCase()))) return text;
  return `${m[2]}${m[3] ? ` ${m[3]}` : ""} ${m[1].trim()}${m[4] ? `, ${m[4].replace(/^\s*,\s*/, "").trim()}` : ""}`;
}

/** A line typed onto the grocery list. The amount is pulled out when it's clear; every other word stays. */
export function groceryFromText(text: string): { name: string; quantity: number | null; unit: string | null } {
  const line = amountLast(text.trim());
  const p = parseIngredientLine(line);
  if (p.quantity === null || !p.name) return { name: line, quantity: null, unit: null };
  const { amount, rest } = splitAmount(line);
  const cut = parseIngredientLine(`${amount} x`);
  const clean = rest.replace(/^of\s+/i, "");
  // The amount she wrote is all that came off the front, so the rest can stay in her words.
  const whole = clean !== "" && cut.quantity === p.quantity && cut.unit === p.unit;
  return { name: whole ? clean : [p.name, p.note].filter(Boolean).join(", "), quantity: p.quantity, unit: p.unit };
}
