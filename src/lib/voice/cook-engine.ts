/**
 * Everything you can say while cooking, answered by rules alone. Takes what
 * was heard plus the state of the cook (steps, ingredients on the counter,
 * the grocery list) and returns what to say and what to change. Pure: the
 * screen applies the effects, so every phrasing is testable without a phone.
 */
import { amountIn, computeMacros, describeAmount, gramsOfFood, lineFor, nameOfLine, swapsOf, weightInLine } from "@/lib/cook/ingredients";
import type { CookIngredient, DayTotals, GroceryRow } from "@/lib/cook/types";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { MODIFIERS, normalizeUnit } from "@/lib/units";
import type { PlanMacros } from "@/lib/plan/types";
import { answerCore, convert, normalize, parseDuration, speakable } from "./intents";

export type CookCtx = {
  title: string;
  recipeServings: number;
  steps: string[];
  /** 0-based. */
  step: number;
  ingredients: CookIngredient[];
  baseMacros: PlanMacros;
  groceries: GroceryRow[];
  today: DayTotals | null;
  /** Ingredient whose swaps were just read out, so "use the quinoa" knows where. */
  pendingSwap: string | null;
  /** Asked "mark it made?" and waiting for a yes. */
  pendingFinish: boolean;
  /** The ingredient last talked about, for "make it 200 grams". */
  focus: string | null;
  timerLeft: number | null;
  lastReply: string | null;
  /** Asked "for how long?" and waiting for a length. */
  pendingTimer?: boolean;
};

export type Effect =
  | { type: "step"; index: number }
  | { type: "timer"; seconds: number }
  | { type: "ask-timer"; on: boolean }
  | { type: "pause-listening" }
  | { type: "cancel-timer" }
  | { type: "set-amount"; id: string; quantity: number; unit: string | null }
  /** The whole recipe, made bigger or smaller. */
  | { type: "scale"; factor: number }
  | { type: "swap"; id: string; line: string }
  | { type: "reset"; id: string }
  | { type: "check"; ids: number[]; checked: boolean }
  | { type: "pending-swap"; id: string | null }
  | { type: "focus"; id: string }
  | { type: "finish-ask" }
  | { type: "finish-cancel" }
  | { type: "finish" }
  | { type: "stop-speaking" };

export type Outcome = {
  reply: string;
  ok: boolean;
  ignore?: boolean;
  effects: Effect[];
  /** With UNKNOWN_REPLY: the amount the rules would have given, for when Claude can't be reached. */
  guess?: string;
};

const done = (reply: string, effects: Effect[] = [], ok = true): Outcome => ({ reply, ok, effects });

/** What the rules say when nothing matched; the screen can ask Claude instead. */
export const UNKNOWN_REPLY = "I can't help with that one yet.";

/** Doubling and halving in thirds leaves crumbs like 0.33333333329; they'd read as a change. */
const tidy = (n: number) => Math.round(n * 1e6) / 1e6;

function timesLine(line: string, factor: number): string {
  const p = parseLine(line);
  return factor === 1 || p.quantity === null ? line : lineFor(nameOfLine(line), tidy(p.quantity * factor), p.unit, line);
}

/** One ingredient when the whole recipe changes size. Always worked out from the recipe's own words, so coming back is exact. */
function resize(i: CookIngredient, factor: number): CookIngredient {
  const written = i.written ?? { line: i.original.line, options: i.options };
  const size = tidy((i.size ?? 1) * factor);
  // Without the recipe's own words (an old saved cook) all there is to go on is the current line.
  const by = i.written ? size : factor;
  const options = written.options.map((l) => timesLine(l, by));
  const at = i.options.indexOf(i.base);
  const base = at >= 0 ? options[at] : timesLine(i.base, factor);
  const w = parseLine(written.line).quantity;
  const original = { ...i.original, line: timesLine(written.line, by), quantity: w === null ? null : by === 1 ? w : tidy(w * by) };
  const next = { ...i, options, base, original, written: i.written, size };
  // Untouched stays untouched, and a swap she hasn't changed since keeps its own words.
  if (i.line === i.original.line && i.quantity === i.original.quantity) return { ...next, line: original.line, quantity: original.quantity };
  if (i.line === i.base) return { ...next, line: base, quantity: parseLine(base).quantity ?? i.quantity };
  if (i.quantity === null) return next;
  const quantity = tidy(i.quantity * factor);
  return { ...next, quantity, line: lineFor(i.name, quantity, i.unit, i.line) };
}

/** Is the recipe still written for the size it was when she left? Once its amounts are doubled on the card, doubling them again here would make four times. */
export function sameAmounts(fresh: CookIngredient[], kept: CookIngredient[]): boolean {
  const lines = new Map(kept.map((k) => [k.id, k.written?.line]));
  const measured = fresh.filter((i) => i.quantity !== null);
  return measured.length === 0 || measured.some((i) => lines.get(i.id) === i.written?.line);
}

/** What she had changed, put back onto the recipe as it is now, except where the recipe itself was edited since. */
export function restoreIngredients(fresh: CookIngredient[], kept: CookIngredient[]): CookIngredient[] {
  const saved = new Map(kept.map((k) => [k.id, k]));
  return fresh.map((i) => {
    const k = saved.get(i.id);
    return k?.written && k.written.line === i.written?.line && k.size === i.size ? k : i;
  });
}

/** Applies one effect to the cook state (the screen and the tests share this). */
export function applyEffect(ctx: CookCtx, e: Effect): CookCtx {
  const edit = (id: string, fn: (i: CookIngredient) => CookIngredient) => ({
    ...ctx,
    ingredients: ctx.ingredients.map((i) => (i.id === id ? fn(i) : i)),
  });
  switch (e.type) {
    case "step":
      return { ...ctx, step: e.index };
    case "set-amount":
      return edit(e.id, (i) => ({
        ...i,
        quantity: e.quantity,
        unit: e.unit,
        line: lineFor(i.name, e.quantity, e.unit, i.line),
      }));
    case "scale": {
      return {
        ...ctx,
        recipeServings: tidy(ctx.recipeServings * e.factor),
        ingredients: ctx.ingredients.map((i) => resize(i, e.factor)),
      };
    }
    case "swap":
      return edit(e.id, (i) => {
        const p = parseLine(e.line);
        return { ...i, line: e.line, base: e.line, name: nameOfLine(e.line), quantity: p.quantity, unit: p.unit };
      });
    case "reset":
      return edit(e.id, (i) => ({
        ...i,
        line: i.original.line,
        base: i.original.line,
        name: nameOfLine(i.original.line),
        quantity: i.original.quantity,
        unit: i.original.unit,
      }));
    case "check":
      return {
        ...ctx,
        groceries: ctx.groceries.map((g) => (e.ids.includes(g.id) ? { ...g, checked: e.checked } : g)),
      };
    case "pending-swap":
      return { ...ctx, pendingSwap: e.id };
    case "ask-timer":
      return { ...ctx, pendingTimer: e.on };
    case "focus":
      return { ...ctx, focus: e.id };
    case "finish-ask":
      return { ...ctx, pendingFinish: true };
    case "finish-cancel":
    case "finish":
      return { ...ctx, pendingFinish: false };
    case "timer":
      return { ...ctx, timerLeft: e.seconds };
    case "cancel-timer":
      return { ...ctx, timerLeft: null };
    default:
      return ctx;
  }
}

const parseLine = (line: string) => parseIngredientLine(line);

/* ---------------------------------------------------------------- words --- */

const STOP = new Set([
  "the", "a", "an", "of", "and", "some", "my", "to", "for", "in", "on", "with", "or", "me", "it",
  "is", "are", "do", "i", "need", "how", "much", "many", "what", "whats", "about", "any", "please",
]);

const singular = (w: string) =>
  w.length > 3 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("oes") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;

const tokens = (text: string) =>
  normalize(text)
    .replace(/\byoghurt/g, "yogurt")
    .split(" ")
    .map(singular)
    .filter((w) => w.length > 2 && !STOP.has(w) && !MODIFIERS.has(w) && !/^\d/.test(w));

function matchScore(sentence: Set<string>, nameTokens: string[]) {
  if (!nameTokens.length) return { hits: 0, full: false };
  const hits = nameTokens.filter((t) => sentence.has(t)).length;
  return { hits, full: hits === nameTokens.length };
}

/** The ingredient a sentence is talking about: most name words heard wins. */
function findIngredient(s: string, ings: CookIngredient[], needFull = false): CookIngredient | null {
  // The unit asked for isn't part of a name: "yogurt in cups" is no likelier to mean the "yogurt cup".
  const sentence = new Set(tokens(s.replace(new RegExp(`\\b(?:how many|in|into|to) ${unitsRe}\\b`, "g"), " ")));
  let best: { ing: CookIngredient; hits: number; total: number } | null = null;
  for (const ing of ings) {
    const t = tokens(ing.name);
    const { hits, full } = matchScore(sentence, t);
    if (!hits || (needFull && !full)) continue;
    if (!best || hits > best.hits || (hits === best.hits && t.length < best.total)) best = { ing, hits, total: t.length };
  }
  return best?.ing ?? null;
}

const unitsRe = "(?:cups?|tablespoons?|tbsps?|teaspoons?|tsps?|grams?|g|ounces?|oz|pounds?|lbs?|milliliters?|ml|kilograms?|kg|liters?|l)";

/**
 * The unit a question wants its answer in: "how many grams", "in ounces", "no, grams". Weights count anywhere in the
 * sentence; cups and spoons only where they're asked for, since "the yogurt cup" is a thing, not a unit.
 */
function askedUnit(s: string): string | null {
  const m = s.match(new RegExp(`\\b(?:how (?:many|much)|in|into|to|as) (${unitsRe})\\b`)) ?? s.match(/(?<!\d )\b(grams?|ounces?|oz|pounds?|kilograms?|milliliters?)\b/);
  if (m) return m[1];
  // "How many cloves of garlic?": things you count, so only right after "how many".
  const counted = s.match(/\bhow many (cloves|slices|sticks|sheets|pieces|links|cans)\b/);
  return counted ? counted[1] : null;
}

/** "How many grams is one egg", "how many grams are in a stick of butter": a food by the piece, whatever this recipe uses. */
function pieceWeight(s: string): string | null {
  const m = s.match(/\bhow many (grams?|ounces?|oz) (?:(?:is|are|in|does|do|there|would|be) )*(\d+(?:\.\d+)?) (?:(large|medium|small) )?(?:(\w+) of )?([a-z ]+?)(?: weigh)?$/) ??
    s.match(/\bhow much (?:does|do) ()(\d+(?:\.\d+)?) (?:(large|medium|small) )?(?:(\w+) of )?([a-z ]+?) weigh$/);
  if (!m) return null;
  const unit = m[4] ? normalizeUnit(m[4]) : null;
  if (m[4] && !unit) return null;
  const grams = gramsOfFood(m[5], Number(m[2]), unit);
  if (grams === null) return null;
  const to = m[1] && normalizeUnit(m[1]) === "oz" ? "ounces" : "grams";
  const n = Number(m[2]);
  const what = [formatCount(n), m[3], m[4] && `${m[4]} of`, m[5]].filter(Boolean).join(" ");
  return `${speakable(to === "ounces" ? grams / 28.3495 : grams, to)} in ${what.charAt(0).toLowerCase()}${what.slice(1)}.`;
}
const formatCount = (n: number) => (n === 0.5 ? "Half a" : String(n));

/** "Half the yogurt", "a third of the rice": how much of it she's asking about. */
function partOf(s: string): number {
  if (/\bhalf (?:of )?(?:the|my|that|this|it)\b/.test(s)) return 0.5;
  const m = s.match(/\b(0\.\d+) (?:the|my|that|it)\b/);
  if (m) return m[1] === "0.333" ? 1 / 3 : m[1] === "0.667" ? 2 / 3 : Number(m[1]);
  if (/\b(?:double|twice) (?:the|my|that|it)\b/.test(s)) return 2;
  return 1;
}

/** Nothing in it but the unit ("no, in grams", "how many grams"), so it's about the ingredient before. */
const UNIT_ONLY = new Set("no not i said meant mean want need asked for the it its is was that this in to as into how many much of what whats about and ok okay sorry please actually just give me tell can you do does weigh be would".split(" "));
const isUnitOnly = (s: string) => s.split(" ").every((w) => UNIT_ONLY.has(w) || normalizeUnit(w) !== null);

/** What a plain request for a swap is made of, besides the ingredient. */
const SWAP_TALK = tokens(
  "swap swaps swapped substitute substitutes substitution replace replacement alternative alternatives instead switch use using good best another other else can could would should there have got give show suggest list out options option change something anything there that this",
);

const say = (n: number | null, word: string) => `${Math.round(n ?? 0)} ${word}`;

function macroLine(m: PlanMacros, which?: string): string {
  if (which === "calories") return `${say(m.calories, "calories")}`;
  if (which === "protein") return `${say(m.proteinG, "grams of protein")}`;
  if (which === "fat") return `${say(m.fatG, "grams of fat")}`;
  if (which === "fiber") return `${say(m.fiberG, "grams of fiber")}`;
  if (which === "carbs") return `${say(m.carbsG, "grams of carbs")}`;
  return `${say(m.calories, "calories")}, ${say(m.proteinG, "grams of protein")}, ${say(m.fatG, "grams of fat")} and ${say(m.fiberG, "grams of fiber")}`;
}

function currentMacros(ctx: CookCtx) {
  return computeMacros(ctx.baseMacros, ctx.ingredients, ctx.recipeServings);
}

function groceryBase(name: string) {
  return name.split(",")[0].trim();
}

function matchGroceries(part: string, rows: GroceryRow[]): GroceryRow[] {
  const want = tokens(part);
  if (!want.length) return [];
  return rows.filter((g) => {
    const have = tokens(groceryBase(g.name));
    return have.length > 0 && (want.every((w) => have.includes(w)) || have.every((h) => want.includes(h)));
  });
}

const list = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const ORDINAL: Record<string, number> = {
  first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5,
  sixth: 6, "6th": 6, seventh: 7, "7th": 7, eighth: 8, "8th": 8, ninth: 9, "9th": 9, tenth: 10, "10th": 10, last: -1,
};
const ORDINAL_STEP = new RegExp(`\\b(${Object.keys(ORDINAL).join("|")}|final) step\\b`);

/** Words a plain "yes, mark it made" is built from; anything else is a new request. */
const CONFIRM_WORDS = new Set(
  "yes yeah yep yup sure ok okay confirm please thanks thank you do it go ahead mark as made finish finished up done im its i did thats sounds good thing right".split(" "),
);

/* ----------------------------------------------------------- the intents --- */

/**
 * What was heard, answered by the rules only when they are sure what was asked. A rule fires on a few words ("how much",
 * "next step"); if the rest of the sentence holds words that no such question needs ("how much oil is too much", "is the
 * last step necessary"), it was probably about something else, so Claude gets it instead.
 */
export function interpret(input: string, ctx: CookCtx): Outcome {
  const out = match(input, ctx);
  if (out.ignore || !out.ok || out.reply === UNKNOWN_REPLY || !out.reply || isSure(input, ctx, out)) return out;
  const guess = out.effects.every((e) => e.type === "focus") && /\bhow (?:much|many)\b/.test(normalize(input)) ? out.reply : undefined;
  return { reply: UNKNOWN_REPLY, ok: false, effects: [], ...(guess ? { guess } : {}) };
}

const words = (text: string) => text.split(/\s+/).filter(Boolean);
/** Words that say nothing about what is being asked. */
const PLAIN = words(
  "um uh uhm er hmm like so ok okay hey hi well oh and but please thanks thank you sure alright right cool great perfect now then again actually just also wait sorry no not yes yeah claude figg the a an this that it its these those my our i im we me us is are was were be do does did can could would will you tell say said give know remind to of for in on at with there here recipe need",
);
const SURE = {
  amount: new Set([...PLAIN, ...words("how much many what whats amount quantity weight weigh weighs weighed half quarter third double twice use using used add adding put get want have take takes should go goes going call calls into as from convert converted conversion change turn make equal equals mean total altogether all big one per about roughly exactly instead measure measured measurement unit units supposed left right whole read list show ingredients ingredient each everything meant asked")]),
  step: new Set([...PLAIN, ...words("step steps next last previous prior first final one back go going forward ahead skip move continue keep on repeat read out loud aloud what whats was after before comes come where am number which instruction instructions direction directions start over from top beginning begin restart recipe method current currently up take show jump return once more time hear let lets get another had missed walk talk through guide how make making cook cooking overview started done finished ready meal whole entire end skipping sure")]),
  macros: new Set([...PLAIN, ...words("how much many what whats calories calorie kcal protein fat fiber fibre carbs carb carbohydrates carbohydrate macros macro nutrition nutritional gram grams per serving servings portion bowl plate meal dish get have has contain contains total altogether all in left info information facts about eating one each am count breakdown read list show")]),
};
/** Asking what to do or why, whatever words it uses: "what are the eggs for", "what's a good protein to add". */
const ADVICE = /\b(?:what|whats) (?:is |are |s )?.*\bfor$|\btell me about\b|\bwhat (?:can|could|should) (?:i|we) (?:add|put|use|make|do)\b|^(?!.*\bhow (?:much|many)\b).*\b(?:can|could|should) (?:i|we) (?:add|use|put)\b|\b(?:can|could|should|may) (?:i|we) skip\b|\b(?:next|last) time\b/;

function isSure(input: string, ctx: CookCtx, out: Outcome): boolean {
  const s = normalize(input);
  const types = out.effects.map((e) => e.type);
  if (types.includes("set-amount")) return !/\b(?:next|last) time\b|\b(?:usually|normally|always)\b/.test(s);
  const kind =
    types.includes("step") || /^That was the last step/.test(out.reply)
      ? "step"
      : /per serving\./.test(out.reply) && !types.length
        ? "macros"
        : types.length === 1 && types[0] === "focus"
          ? "amount"
          : null;
  // "How much longer should the chicken cook" with no timer running is about the chicken.
  if (!kind) return !(out.reply === "There's no timer running." && !/\b(?:timer|time)\b/.test(s) && findIngredient(s, ctx.ingredients));
  if (ADVICE.test(s)) return false;
  // "How much salt should I add" when the recipe doesn't say: Claude can suggest an amount.
  if (/has no set amount/.test(out.reply) && /\bshould\b/.test(s)) return false;
  const named = new Set(kind === "step" ? [] : ctx.ingredients.flatMap((i) => tokens(i.name)));
  return s.split(" ").every((w) => SURE[kind].has(w) || /^\d/.test(w) || normalizeUnit(w) !== null || MODIFIERS.has(w) || w in ORDINAL || named.has(singular(w.replace("yoghurt", "yogurt"))));
}

function match(input: string, ctx: CookCtx): Outcome {
  const s = normalize(input);
  const wordCount = s ? s.split(" ").length : 0;
  if (!s) return { reply: "", ok: true, ignore: true, effects: [] };
  // Minutes, hours and oven temperatures are numbers, but not amounts.
  const sa = s.replace(/\b\d+(?:\.\d+)? (?:minutes?|mins?|seconds?|secs?|hours?|hrs?|degrees?|celsius|fahrenheit)\b(?: [cf]\b)?/g, " ").replace(/\s+/g, " ").trim();

  /* Confirming the finish. */
  if (ctx.pendingFinish) {
    // "Ok thanks" is manners, not an answer: the question stays open.
    if (/^(ok|okay) (thanks|thank you|good|right|cool|great)$/.test(s)) return { reply: "", ok: true, ignore: true, effects: [] };
    // A short "yes" ("yes mark it as made", "yeah sure"), not a sentence that
    // merely starts with one ("okay next step"): every word has to be a yes word.
    if (/^(?:yes|yeah|yep|yup|sure|ok|okay|confirm|do it|finish|im done|im finished|mark it)\b/.test(s) && s.split(" ").every((w) => CONFIRM_WORDS.has(w))) {
      return done("Nice. Marking it made.", [{ type: "finish" }]);
    }
    if (/^(no|nope|nah|cancel|not yet|wait|keep cooking|go back)\b/.test(s)) {
      return done("Okay, still cooking.", [{ type: "finish-cancel" }]);
    }
    ctx = { ...ctx, pendingFinish: false };
    const rest = match(input, ctx);
    return { ...rest, effects: [{ type: "finish-cancel" }, ...rest.effects] };
  }

  /* "Set a timer" was answered with "For how long?": a length, or a bare number of minutes, finishes it. */
  if (ctx.pendingTimer) {
    const bare = s.match(/^(?:for |about |like |uh )?(\d+)$/);
    const seconds = parseDuration(input) ?? (bare ? Number(bare[1]) * 60 : null);
    const off: Effect = { type: "ask-timer", on: false };
    if (seconds) return done(answerCore(`set a timer for ${seconds} seconds`)!.text, [{ type: "timer", seconds }, off]);
    const rest = match(input, { ...ctx, pendingTimer: false });
    return { ...rest, effects: [off, ...rest.effects] };
  }

  /* Timers and unit conversions. */
  const core = answerCore(input);
  if (core) {
    if (core.kind === "timer") return done(core.text, [{ type: "timer", seconds: core.seconds }]);
    if (core.kind === "cancel-timer") {
      return ctx.timerLeft === null ? done("There's no timer running.") : done(core.text, [{ type: "cancel-timer" }]);
    }
    if (core.kind === "time-left") {
      const left = ctx.timerLeft ?? 0;
      if (left <= 0) return done("There's no timer running.");
      const m = Math.floor(left / 60);
      const sec = left % 60;
      const parts = [m ? `${m} minute${m === 1 ? "" : "s"}` : "", sec ? `${sec} second${sec === 1 ? "" : "s"}` : ""].filter(Boolean);
      return done(`${parts.join(" and ")} left.`);
    }
    if (core.kind === "unknown") {
      // "What's 120 grams in cups?" right after the yogurt means yogurt.
      const about = /depends on the food/.test(core.text) ? ctx.ingredients.find((i) => i.id === ctx.focus) : null;
      const m = about && s.match(new RegExp(`(\\d+(?:\\.\\d+)?) (${unitsRe}) (?:to|in|into) (${unitsRe})$`));
      const again = m ? convert(Number(m[1]), m[2], m[3], about.name.toLowerCase()) : null;
      if (again?.kind === "say") return done(again.text);
      // A food the tables don't know: Claude has a fair idea of what it weighs.
      if (/how much a cup of/.test(core.text)) return done(UNKNOWN_REPLY, [], false);
    }
    return done(core.text, [], core.kind !== "unknown");
  }

  if (/^(?:(?:can|could|will) you |please |hey |ok |okay )*(?:(?:set|start|put on|make|i need)(?: me)?(?: a| the| another)? (?:\w+ )?timer|(?:a )?timer)(?: please| for .+)?$/.test(s)) return done("For how long?", [{ type: "ask-timer", on: true }]);

  /* The mic itself. */
  if (/^(pause|pause listening|stop listening|dont listen|mute|turn off the mic(rophone)?)( please| for now)?$/.test(s)) {
    return { reply: "", ok: true, effects: [{ type: "pause-listening" }] };
  }

  /* Finish. "That's it" is something people say all the time, so it only counts on the last step. */
  const thatsIt = /^(that is it|thats it|thats all)$/.test(s);
  if (thatsIt && ctx.step < ctx.steps.length - 1) return { reply: "", ok: true, ignore: true, effects: [] };
  if (/^(im |i am |were |we are |ive |i have )?(all )?(done|finished|through)( cooking| eating)?$|^(finish|finish up|end|stop cooking|that is it|thats it|thats all)( cooking)?$|\b(mark (it |this )?(as )?(made|done)|i made it|made it)\b/.test(s)) {
    return done("All done? Say yes to mark it made.", [{ type: "finish-ask" }]);
  }

  if (/^(stop|quiet|be quiet|shush|hush|shut up|never ?mind|nevermind)$/.test(s)) {
    return done("", [{ type: "stop-speaking" }]);
  }

  /* Steps. */
  const steps = ctx.steps;
  const hasStepWord = /\b(steps?|instructions?|directions?)\b/.test(s);
  const readStep = (index: number): Outcome =>
    steps.length === 0
      ? done("This recipe doesn't have steps saved.")
      : done(`Step ${index + 1} of ${steps.length}. ${steps[index]}`, [{ type: "step", index }]);

  /* "Read all the steps": every step, in order. */
  if (/\b(all|every|each)( of)?( the)? (steps|instructions|directions)\b|\bread (me )?(the )?(whole|entire|full) (recipe|thing|method)\b/.test(s) && !/\bhow many\b/.test(s)) {
    if (!steps.length) return done("This recipe doesn't have steps saved.");
    return done(`${steps.map((t, i) => `Step ${i + 1}. ${t}`).join(" ")} That's all ${steps.length}.`);
  }

  /* "Walk me through it": the shape of the meal, then the step she's on. */
  if (
    /\b(walk|talk|take) (me |us )?through\b|\bguide me\b|\bhow do (i|we|you) (make|cook|do) (this|it|that)\b|\b(give me )?(an |the )?overview\b|\bwhat am i making\b|\b(lets|let us|can we|how do i) (start|begin|get started)\b/.test(s) &&
    !/\bstep (number )?\d|\bnext\b/.test(s)
  ) {
    if (!steps.length) return done(`${ctx.title}. This recipe doesn't have steps saved, but I can read the ingredients.`);
    const intro = `${ctx.title}. ${steps.length} step${steps.length === 1 ? "" : "s"}${ctx.ingredients.length ? ` and ${ctx.ingredients.length} ingredient${ctx.ingredients.length === 1 ? "" : "s"}` : ""}.`;
    const at = ctx.step > 0 ? `You're on step ${ctx.step + 1}.` : "Here's the first one.";
    return done(`${intro} ${at} Step ${ctx.step + 1}. ${steps[ctx.step]} Say next when you're ready.`, [{ type: "step", index: ctx.step }]);
  }

  if (/\bhow many steps\b|\bsteps? (are )?(left|remaining)\b/.test(s)) {
    if (!steps.length) return done("This recipe doesn't have steps saved.");
    const left = steps.length - ctx.step - 1;
    return done(`${steps.length} steps in all, ${left === 0 ? "and you're on the last one" : `${left} left after this one`}.`);
  }
  if (/\b(what|which) step (am i|are we|is this)|\bwhere (am i|are we)\b|\bcurrent step\b|\bwhat now\b|\bwhat do i do (now|next)\b/.test(s)) {
    if (/next/.test(s)) return nextStep();
    return steps.length ? readStep(ctx.step) : done("This recipe doesn't have steps saved.");
  }
  const stepBack = () => (steps.length ? readStep(Math.max(0, ctx.step - 1)) : done("This recipe doesn't have steps saved."));
  // "what was the last step" asks about the one just done, not the final one.
  if (/\b(was|were)\b.*\b(last|previous|prior) step\b|\bstep before\b/.test(s)) return stepBack();
  if (/\b(start over|from the top|from the start|restart|begin again|beginning)\b|\b(back|go) to (the )?(start|beginning|top)\b/.test(s)) return readStep(0);
  const stepNum = s.match(/\bstep (?:number )?(\d+)\b/);
  if (stepNum && !/\bhow many\b/.test(s)) {
    const n = Number(stepNum[1]);
    if (n < 1 || n > steps.length) return done(`There ${steps.length === 1 ? "is only 1 step" : `are only ${steps.length} steps`}.`, [], false);
    return readStep(n - 1);
  }
  const ordinal = s.match(ORDINAL_STEP);
  if (ordinal) {
    const n = ordinal[1] === "final" ? -1 : ORDINAL[ordinal[1]];
    if (n > steps.length) return done(`There ${steps.length === 1 ? "is only 1 step" : `are only ${steps.length} steps`}.`, [], false);
    return readStep(n === -1 ? steps.length - 1 : n - 1);
  }
  if (/^skip( this| it| that)?( step)?$|^skip ahead$/.test(s)) return nextStep();
  if (/^(next|next one|continue|go on|go ahead|keep going|move on|go next)$|\bwhats after (this|that)\b|\bwhat comes (next|after)\b|\bnext step\b|\b(go|move|skip) (to |on to )?(the )?next\b|\bwhats next\b/.test(s)) {
    return nextStep();
  }
  if (/^(back|go back|previous|previous one|last one|before)$|\b(previous|last|go back|back a|one back)( a)? ?steps?\b|\bgo back\b/.test(s) && !/\bgrocer/.test(s)) {
    return stepBack();
  }
  if (/^(repeat|again|repeat that|say that again|say again|what was that|come again|pardon|sorry what|read (it|that) (again|back))$|\b(repeat|say) (that|it)( again)?\b/.test(s) || (hasStepWord && /\b(repeat|again|read)\b/.test(s))) {
    if (hasStepWord || !ctx.lastReply) return readStep(ctx.step);
    return done(ctx.lastReply);
  }
  if (/^read (the )?(recipe|directions|method|steps)$|\bread (me )?(the )?(recipe|steps)\b/.test(s)) return readStep(ctx.step);

  function nextStep(): Outcome {
    if (!steps.length) return done("This recipe doesn't have steps saved.");
    if (ctx.step >= steps.length - 1) return done("That was the last step. Say done when you're finished.");
    return readStep(ctx.step + 1);
  }

  /* "I don't have quinoa" is a cook asking for help, not a list to edit: offer the swap, or how to put it back. */
  const without = s.match(/^(?:oh |so |wait |but |and |ok |okay |what if )*(?:i dont have|(?:im|were) (?:all )?out of|(?:i|we) ran out of|i have no|theres no) (?:any |enough |more )*(.+)$/);
  if (without) {
    const ing = findIngredient(without[1], ctx.ingredients);
    if (ing && swapsOf(ing).length) return match(`swap ${ing.name}`, ctx);
    const hit = matchGroceries(without[1].replace(/\b(the|my|some)\b/g, " ").trim(), ctx.groceries);
    if (hit.length) {
      const name = groceryBase(hit[0].name).toLowerCase();
      return done(`Should I put ${name} back on the list? Say put back ${name}.`);
    }
  }
  // "I have to call my mom" isn't having; "I got home late" has no groceries in it, but "I got home with eggs" does.
  const notHaving = /\bi have to\b/.test(s) || without !== null || (/\bi (?:just |already )?got (?:home|here|back)\b/.test(s) && !matchGroceries(s, ctx.groceries).length);

  /* Grocery list. */
  const isMarking = s.match(
    /\b(?:i (?:just |already )?(?:got|bought|grabbed|picked up|have)|got|bought|grabbed|picked up|check off|checked off|cross off|crossed off|tick off|mark off|marked off|uncheck|un check|put back|i didnt get|i dont have)\b ?(.*)/,
  );
  const markWord = s.match(/^mark (.+?)(?: as)? (?:got|bought|done|checked|off|purchased)$/);
  // "i have 3 eggs" / "i have 150 grams of chicken" is what's on the counter, not the store.
  const onCounter = /\b(i have|ive got|i weighed|i measured)\b/.test(s) && /\d/.test(sa) && findIngredient(sa, ctx.ingredients) !== null;
  if ((isMarking || markWord) && !notHaving && !onCounter && !/\b(left|remaining|still need|what)\b/.test(s)) {
    const un = /\b(uncheck|un check|put back|i didnt get|i dont have)\b/.test(s);
    const rest = (markWord?.[1] ?? isMarking?.[1] ?? "")
      .replace(/\b(off|from|on|the|my|some|already|please|grocery|groceries|shopping|list|at the store|today)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!rest || /^(it|that|this|them|one)$/.test(rest)) {
      return wordCount < 3 ? { reply: "", ok: true, ignore: true, effects: [] } : done("Which item? Try: I got eggs and spinach.", [], false);
    }
    const found: GroceryRow[] = [];
    const missing: string[] = [];
    for (const part of rest.split(/ and |, | plus |,/).map((p) => p.trim()).filter(Boolean)) {
      const hit = matchGroceries(part, ctx.groceries);
      if (hit.length) found.push(...hit.filter((h) => !found.includes(h)));
      else missing.push(part);
    }
    if (!found.length) return done(`I don't see ${list(missing)} on the list.`, [], false);
    const names = found.map((g) => groceryBase(g.name).toLowerCase());
    const eff: Effect = { type: "check", ids: found.map((g) => g.id), checked: !un };
    const miss = missing.length ? ` I didn't find ${list(missing)}.` : "";
    return done(`${un ? "Put back" : "Checked off"} ${list(names)}.${miss}`, [eff]);
  }

  const mentionsMacro = /\b(calories?|kcal|protein|fat|fiber|fibre|carbs?|carbohydrates?|macros?|nutrition)\b/.test(s);
  if (/\b(left|remaining|remain|still)\b/.test(s) || /\b(grocer(y|ies)|shopping)\b/.test(s)) {
    const toBuy = /\b(grocer(y|ies)|shopping|buy|store|list|get)\b/.test(s);
    if (mentionsMacro || (/\btoday\b|\bbudget\b|\btarget\b|\bdaily\b/.test(s) && !toBuy)) return todayLeft();
    if (toBuy || /^(whats |what is |what else |anything |how much )?(left|remaining)( to go)?$|^(whats|what is) (still )?left$/.test(s) || /\bstill need\b/.test(s)) {
      return groceriesLeft();
    }
  }
  if (/\b(read|show|whats on|what is on) (me )?(the |my )?(grocery|groceries|shopping)( list)?\b/.test(s)) return groceriesLeft();

  function groceriesLeft(): Outcome {
    if (!ctx.groceries.length) return done("There's no grocery list for this week.");
    const left = ctx.groceries.filter((g) => !g.checked);
    if (!left.length) return done("You've got everything on the list.");
    const names = left.slice(0, 8).map((g) => groceryBase(g.name).toLowerCase());
    const more = left.length > 8 ? `, and ${left.length - 8} more` : "";
    return done(`${left.length} left to get: ${list(names)}${more}.`);
  }

  function todayLeft(): Outcome {
    const t = ctx.today;
    if (!t) return done("I don't have today's targets for this plan.", [], false);
    const m = currentMacros(ctx).macros;
    const part = (label: string, target: number | undefined, eaten: number, meal: number) =>
      target === undefined ? null : { label, left: Math.max(0, target - eaten), after: Math.max(0, target - eaten - meal) };
    const rows = [
      part("calories", t.targets.calories, t.eaten.calories, m.calories),
      part("grams of protein", t.targets.proteinG, t.eaten.proteinG, m.proteinG),
      part("grams of fat", t.targets.fatG, t.eaten.fatG, m.fatG),
      part("grams of fiber", t.targets.fiberG, t.eaten.fiberG, m.fiberG),
    ].filter((r): r is NonNullable<typeof r> => r !== null);
    if (!rows.length) return done("This week's plan doesn't set daily targets.");
    const which = s.match(/\b(calories?|protein|fat|fiber|fibre)\b/)?.[1] ?? null;
    const pick = which
      ? rows.filter((r) => r.label.includes(which.replace("fibre", "fiber").replace(/ies$|ie$/, "").replace("calorie", "calorie")))
      : rows;
    const use = pick.length ? pick : rows;
    const fmt = (key: "left" | "after") => list(use.map((r) => `${Math.round(r[key])} ${r.label}`));
    return done(`You have ${fmt("left")} left today. After this meal, ${fmt("after")}.`);
  }

  /* The whole recipe: "make it four servings", "double the recipe", "how many servings is this". Before single
     ingredients, or "it" is taken for the last one she asked about. */
  if (/^(?:so |ok |okay |and )*how many (?:servings|portions|people)(?: (?:is|are|does|do|will|can|did) (?:this|it|that|there|the recipe|i|we)\b.*| (?:in|for) (?:this|it|the recipe))?$/.test(s) && !/\bcoming\b/.test(s)) {
    return done(`This makes ${count(ctx.recipeServings)}.`);
  }
  // The whole sentence has to be the request: "should I", "don't" and "half the recipe is burnt" are not.
  const lead = "^(?:(?:please|ok|okay|hey|so|and|now|actually|lets|just|ill|no|yes|yeah|can you|could you|would you|will you|i want to|i need to|id like to|i would like to|i want you to|im going to) )*";
  const tail = "(?: (?:please|instead|now|today|tonight|actually|ok|okay|thanks|thank you|for me|for us))*$";
  const whole = "(?:it|this|that|enough|everything|(?:the |this )?(?:whole |entire )?(?:recipe|thing|batch|meal|dish))";
  const n = "(\\d+(?:\\.\\d+)?)";
  const people = "(?:servings?|portions?|people|person)(?: of (?:it|this|that))?";
  const toServings =
    s.match(new RegExp(`${lead}(?:make|cook|scale|change|set|do|adjust)(?: ${whole})?(?: up| down)?(?: to| for| serve| feed)* ${n} ${people}${tail}`)) ??
    s.match(new RegExp(`${lead}(?:make|scale) ${whole} (?:for|serve|feed) ${n}${tail}`)) ??
    s.match(new RegExp(`${lead}(?:for )?${n} ${people}${tail}`)) ??
    s.match(new RegExp(`${lead}(?:set|change|make) (?:the )?(?:servings|portions) (?:to )?${n}${tail}`)) ??
    s.match(new RegExp(`${lead}(?:(?:i|we) (?:want|need)|id like|(?:im |were )?cooking for) ${n} ${people}${tail}`));
  const wholeScale =
    s.match(new RegExp(`${lead}(?:(?:make|do|cook) )?(?:a )?(double|triple|halve|half) (?:of )?(?:everything|(?:the |this )?(?:whole |entire )?(?:recipe|thing|batch|meal|dish)|all of it|it all)${tail}`)) ??
    s.match(new RegExp(`${lead}cut (?:everything|(?:the |this )?(?:whole |entire )?(?:recipe|batch|meal|dish)|it all|all of it) in (half)${tail}`));
  if ((toServings || wholeScale) && !findIngredient(s, ctx.ingredients, true)) {
    const want = toServings ? Number(toServings[1]) : ctx.recipeServings * (wholeScale![1] === "double" ? 2 : wholeScale![1] === "triple" ? 3 : 0.5);
    if (want < 0.5 || want > 24) return done("I can make this for up to 24 servings. How many do you want?");
    const factor = want / ctx.recipeServings;
    if (factor === 1) return done(`It already makes ${count(want)}.`);
    return done(`Everything is set for ${count(want)} now.`, [{ type: "scale", factor }]);
  }

  // Any other sentence about a number of servings isn't about one ingredient's amount: Claude answers it.
  // So does "make it for my 4 roommates".
  if (/\d (?:servings?|portions?|people|person)\b|\b(?:for|serves?|feeds?) (?:my |the |all |about |us )*\d+(?! ?(?:grams?|g|cups?|oz|ounces?)\b)\b/.test(sa) && !mentionsMacro) return done(UNKNOWN_REPLY, [], false);

  /* Swaps. */
  const swapVerb = /\b(swap|swaps|substitute|substitutes|substitution|substitutions|replace|replacement|alternative|alternatives|instead|switch|swapped)\b/.test(s);
  const useVerb = /\b(use|using|go with|pick|choose|take|ill have|lets do)\b|\bswitch to\b|\bswap (it )?(to|for|with)\b/.test(s);
  const hasNumber = /\d/.test(sa);
  // "A good swap" has no amount in it, but "a cup" does.
  const hasAmount = hasNumber && (/\d/.test(normalize(input.replace(/\b(?:an?|one)\b/gi, " "))) || new RegExp(`\\b1 ${unitsRe}\\b`).test(sa));

  const optionMatch = (candidates: CookIngredient[]): { ing: CookIngredient; line: string } | null => {
    const sentence = new Set(tokens(s));
    let best: { ing: CookIngredient; line: string; hits: number; share: number } | null = null;
    for (const ing of candidates) {
      const own = new Set(tokens(ing.name));
      for (const line of swapsOf(ing)) {
        const t = tokens(nameOfLine(line));
        // The ingredient's own name in the sentence doesn't pick an option.
        const hits = t.filter((w) => !own.has(w) && sentence.has(w)).length;
        if (!hits) continue;
        const share = hits / t.length;
        if (!best || hits > best.hits || (hits === best.hits && share > best.share)) best = { ing, line, hits, share };
      }
    }
    return best ? { ing: best.ing, line: best.line } : null;
  };

  const pending = ctx.ingredients.find((i) => i.id === ctx.pendingSwap) ?? null;
  const ord = s.match(/\b(first|1st|second|2nd|third|3rd|last)\b(?: one| option)?\b|\boption (\d)\b/);
  if (pending && (((useVerb || /^(yes|yeah|sure|okay|ok|do it)$/.test(s)) && !hasNumber) || ord)) {
    const options = swapsOf(pending!);
    let line: string | undefined;
    if (ord) {
      const n = ord[2] ? Number(ord[2]) : ORDINAL[ord[1]];
      line = n === -1 ? options[options.length - 1] : options[n - 1];
    } else if (/^(yes|yeah|sure|okay|ok|do it)$/.test(s) && options.length === 1) line = options[0];
    else line = optionMatch([pending!])?.line;
    if (line) {
      return done(`${macroAfter(ctx, { type: "swap", id: pending!.id, line })} Using ${nameOfLine(line).toLowerCase()} instead of ${pending!.name.toLowerCase()}.`, [
        { type: "swap", id: pending!.id, line },
        { type: "pending-swap", id: null },
      ]);
    }
  }

  if (swapVerb || useVerb) {
    // "Can I use sour cream instead of yogurt?" is a question, even when sour cream is one of the saved swaps.
    const whole = /^(?:(?:so|ok|okay|and|wait|hey|um) )*(?:can|could|should|what if) (?:i|we)\b/.test(s) && !/\bswap\b/.test(s) ? null : optionMatch(ctx.ingredients);
    if (whole && !(hasNumber && findIngredient(s, ctx.ingredients, true))) {
      return done(`${macroAfter(ctx, { type: "swap", id: whole.ing.id, line: whole.line })} Using ${nameOfLine(whole.line).toLowerCase()} instead of ${whole.ing.name.toLowerCase()}.`, [
        { type: "swap", id: whole.ing.id, line: whole.line },
        { type: "pending-swap", id: null },
      ]);
    }
    if (swapVerb && !hasAmount) {
      const target = findIngredient(s, ctx.ingredients) ?? (/\b(it|that|this)\b/.test(s) ? ctx.ingredients.find((i) => i.id === ctx.focus) ?? null : null);
      if (target) {
        const options = swapsOf(target);
        // Nothing saved, or she named something of her own ("sour cream instead of the yogurt"): Claude knows food.
        const own = new Set([...tokens(target.name), ...SWAP_TALK]);
        if (!options.length || tokens(s).some((w) => !own.has(w))) return done(UNKNOWN_REPLY, [], false);
        const spoken = options.map((l) => nameOfLine(l).toLowerCase());
        return done(
          `Instead of the ${target.name.toLowerCase()}, you could use ${list(spoken).replace(" and ", " or ")}. Say use and the name to switch.`,
          [{ type: "pending-swap", id: target.id }, { type: "focus", id: target.id }],
        );
      }
      return done("Which ingredient do you want to swap?", [], false);
    }
  }

  /* Change an amount: "make the chicken 200 grams", "use 2 eggs", "double the rice". */
  const target = findIngredient(s, ctx.ingredients) ?? (/\b(it|that|this)\b/.test(s) ? ctx.ingredients.find((i) => i.id === ctx.focus) ?? null : null);
  const scaleWord = s.match(/\b(double|triple|halve|half|quarter)\b ?(the |my )?/);
  const changeVerb = /\b(make|set|change|use|using|put|add|switch|increase|decrease|bump|go with|do|measure|weigh|weighed|ive got|i have|i got|had|ill do|is|are)\b/.test(s);
  // "Can I double the chicken?", "no, don't double it" and "half the chicken is burnt" change nothing: Claude answers.
  const onlyAsking =
    /^(?:(?:so|ok|okay|and|but|wait|hey|oh|um|uh|well|actually|no|yes|yeah) )*(?:should|shall|did|does|do (?:i|we|you)|can (?:i|we)|could (?:i|we)|may i|what|whats|when|why|how|which|who|if|is|are|was|were|will (?:it|that|this)|would (?:it|that|this)|has|have (?:i|we)|maybe|never)\b/.test(s) ||
    /\b(?:if|should) (?:i|we|you)\b|\b(?:dont|do not|didnt|did not|doesnt|does not|wont|will not|shouldnt|should not|cant|cannot|couldnt|wasnt|isnt|not (?:double|triple|halve|change|use|make|add|going))\b/.test(s) ||
    /\bhalf (?:of )?(?:the |my )?.*\b(?:is|are|was|were|fell|got|went|burnt|burned|left|gone)\b|\b(?:cut|slice|chop|split|fold)\b.*\bhalf\b|^(?:i|we) (?:just |already )?(?:dropped|spilled|spilt|burnt|burned|lost|ate|wasted)\b/.test(s);
  if (target && scaleWord && !hasNumber && !onlyAsking && /\b(double|triple|halve|half)\b/.test(s)) {
    const factor = scaleWord[1] === "double" ? 2 : scaleWord[1] === "triple" ? 3 : 0.5;
    if (target.quantity !== null) return amountChange(target, target.quantity * factor, target.unit);
  }
  if (hasNumber && changeVerb && !onlyAsking && !/\bhow (much|many)\b/.test(s)) {
    // "make the chicken 300 grams and the eggs 3": each clause edits its own ingredient.
    const edits: Effect[] = [];
    for (const clause of sa.split(" and ")) {
      const ing = findIngredient(clause, ctx.ingredients);
      const m = clause.match(new RegExp(`(\\d+(?:\\.\\d+)?)(?: (${unitsRe}|[a-z]+))?`));
      if (!ing || !m || edits.some((e) => e.type === "set-amount" && e.id === ing.id)) continue;
      edits.push({ type: "set-amount", id: ing.id, quantity: Number(m[1]), unit: (m[2] && normalizeUnit(m[2])) || ing.unit });
    }
    if (edits.length > 1) {
      const next = edits.reduce(applyEffect, ctx);
      const said = edits.map((e) => {
        const ing = next.ingredients.find((i) => e.type === "set-amount" && i.id === e.id)!;
        return `${ing.name} set to ${describeAmount(ing).spoken}`;
      });
      return done(`${macroAfter(ctx, edits)} ${list(said)}.`, [...edits, { type: "focus", id: (edits[edits.length - 1] as { id: string }).id }]);
    }
  }
  if (target && hasNumber && changeVerb && !onlyAsking && !/\bhow (much|many)\b/.test(s)) {
    const m = sa.match(new RegExp(`(\\d+(?:\\.\\d+)?)(?: (${unitsRe}|[a-z]+))?`));
    if (m) {
      const q = Number(m[1]);
      const u = m[2] && normalizeUnit(m[2]) ? normalizeUnit(m[2]) : null;
      return amountChange(target, q, u ?? target.unit);
    }
  }
  if (target && /\b(reset|restore|original|put it back|as written|go back to)\b/.test(s)) {
    return done(`${macroAfter(ctx, { type: "reset", id: target.id })} ${target.name} is back to the recipe amount.`, [{ type: "reset", id: target.id }]);
  }

  function amountChange(ing: CookIngredient, q: number, unit: string | null): Outcome {
    const eff: Effect = { type: "set-amount", id: ing.id, quantity: q, unit };
    const next = applyEffect(ctx, eff);
    const after = next.ingredients.find((i) => i.id === ing.id)!;
    const a = describeAmount(after);
    return done(`${macroAfter(ctx, eff)} ${ing.name} set to ${a.spoken}.`, [eff, { type: "focus", id: ing.id }]);
  }

  /* Macros. */
  const macroWord = s.match(/\b(calories?|kcal|protein|fat|fiber|fibre|carbs?|carbohydrates?)\b/);
  if (mentionsMacro && !findIngredient(s, ctx.ingredients, true)) {
    const r = currentMacros(ctx);
    const key = macroWord ? macroWord[1].replace(/^calorie.*|kcal/, "calories").replace("fibre", "fiber").replace(/^carbohydrates?$/, "carbs").replace(/^carb$/, "carbs") : undefined;
    const lead = r.changed ? "With your changes, that's" : "That's";
    const approx = r.approximate ? " That's a rough estimate." : "";
    return done(`${lead} ${macroLine(r.macros, key)} per serving.${approx}`);
  }

  /* Ingredients. */
  const listIn = askedUnit(s);
  if (/\b(read|list|tell me|say|what are|whats|show)\b.*\bingredients?\b|^ingredients?$|\bwhat ingredients\b|\bwhat do i need\b|\bwhat goes in\b|\bwhat am i using\b/.test(s) && !target) {
    if (!ctx.ingredients.length) return done("This recipe has no ingredients saved.");
    const parts = ctx.ingredients.map((i) => {
      const a = describeAmount(i);
      return a.primary === "–" ? i.name.toLowerCase() : `${(listIn && amountIn(i, listIn)) ?? a.brief} ${i.name.toLowerCase()}`;
    });
    return done(`You need ${list(parts)}.`);
  }

  // "How many grams of protein are in the yogurt?" isn't about how much yogurt: Claude answers it.
  if (target && macroWord && !tokens(target.name).includes(macroWord[1])) return done(UNKNOWN_REPLY, [], false);
  const piece = hasNumber ? pieceWeight(s) : null;
  if (piece) return done(piece, target ? [{ type: "focus", id: target.id }] : []);
  const part = partOf(s);
  const wanted = hasAmount && part === 1 ? null : askedUnit(s);
  const about = target ?? (wanted && isUnitOnly(s) ? ctx.ingredients.find((i) => i.id === ctx.focus) ?? null : null);
  if (about && wanted && about.quantity !== null) {
    // Never the recipe's unit instead of the one she asked for: without a sure answer, Claude gets the question.
    const amount = amountIn(about, wanted, part);
    if (!amount) return done(UNKNOWN_REPLY, [], false);
    return done(`${amount.charAt(0).toUpperCase()}${amount.slice(1)} of ${about.name.toLowerCase()}.`, [{ type: "focus", id: about.id }]);
  }
  if (target && /\b(how (much|many)|whats|what is|what are|amount|quantity|tell me|how big)\b/.test(s)) {
    const a = describeAmount(target);
    const eff: Effect[] = [{ type: "focus", id: target.id }];
    if (a.primary === "–") return done(`The ${target.name.toLowerCase()} has no set amount. Use as much as you like.`, eff);
    const name = target.name.toLowerCase();
    if (target.unit === null) {
      const grams = weightInLine(target);
      return done(`${a.spoken} ${name}${grams ? `, ${grams}` : ""}.`, eff);
    }
    const [first, ...rest] = a.spoken.split(", or ");
    return done(`${first.charAt(0).toUpperCase()}${first.slice(1)} of ${name}${rest.length ? `, or ${rest.join("")}` : ""}.`, eff);
  }

  if (/\b(what can (i|you)|what do you do|help|what can i say|commands)\b/.test(s) && wordCount <= 6) {
    return done("Ask how much of an ingredient, say next or back for steps, set a timer, convert a measure, change an amount, swap an ingredient, or tell me what you got at the store.");
  }

  /* Noise: a stray word or two that matched nothing gets no answer at all. */
  const FILLER = new Set(["um", "uh", "huh", "hmm", "mm", "ok", "okay", "oh", "ah", "so", "the", "a", "and", "yeah", "well", "like", "right", "hey"]);
  if (s.length < 4 || wordCount < 2 || s.split(" ").every((w) => FILLER.has(w))) return { reply: "", ok: true, ignore: true, effects: [] };
  if (isSmallTalk(s, ctx)) return { reply: "", ok: true, ignore: true, effects: [] };
  return done(UNKNOWN_REPLY, [], false);
}

/** Words that mean the sentence isn't over. */
const DANGLING = /\b(?:a|an|the|my|of|in|to|for|with|and|or|is|are|was|how|many|much|what|about|from|into|by)$/i;

/** Plainly half a sentence ("how much yogurt in"), so it's worth listening for the rest before answering. */
export function isUnfinished(text: string): boolean {
  const s = text.trim().replace(/[.?!,]+$/, "");
  // "What can I serve this with" and "what are the eggs for" end that way on purpose.
  if (/^(?:so |ok |okay )*(?:what|whats|what's|who|where|which)\b.*\b(?:for|with|in|to|from|about|into|of)$/i.test(s) && !/\d/.test(s)) return false;
  return DANGLING.test(s) || /^(?:convert|how|what|set a timer for)$/i.test(s);
}

/**
 * Whether what's been heard so far is already a whole question or command, so a short pause is enough to answer it.
 * Only for things that change nothing (amounts, steps, macros): a changed amount or a timer waits for the full pause,
 * and so does anything that leans on the ingredient before ("how many grams" may still become "of chicken").
 */
export function isSettled(text: string, ctx: CookCtx): boolean {
  if (ctx.pendingTimer || ctx.pendingFinish || isUnfinished(text)) return false;
  // "How much yogurt" is often followed by "in grams", so without a unit it waits for the full pause.
  const s = normalize(text);
  if (/\bhow much\b/.test(s) && !askedUnit(s)) return false;
  const out = interpret(text, { ...ctx, focus: null });
  return out.ok && !out.ignore && out.reply !== UNKNOWN_REPLY && out.effects.every((e) => ["step", "focus", "stop-speaking", "pending-swap"].includes(e.type));
}

/**
 * Talk that is plainly for someone else in the kitchen. Only these are dropped: a problem said plainly ("it's still
 * pink", "it caught fire") must never be, so anything unsure goes to Claude.
 */
function isSmallTalk(s: string, ctx: CookCtx): boolean {
  const mine = new Set(ctx.ingredients.flatMap((i) => tokens(i.name)));
  if (tokens(s).some((w) => mine.has(w)) || /\b(burn\w*|smok\w*|fire|sauce|pan|pot|oven|recipe|step|cook\w*|raw|pink)\b/.test(s)) return false;
  return (
    /^(did|have) you (see|seen|hear|heard|know|watch|watched|talk|talked|call|called|text|texted)\b/.test(s) ||
    /^(how are you( all| guys)?( doing| feeling)?( today)?|hows it going( today)?|how (was|were) your (day|week|weekend|night|morning|afternoon|trip|flight|class|classes|meeting|shift))$/.test(s) ||
    /^(he|she|they) (said|says|told|went|called|texted)\b/.test(s) ||
    /^(that|this|it) (was|is) (so |really )?(funny|hilarious)\b/.test(s) ||
    // The rest of the sentence matters: "I have to leave it for 10 minutes" is about the food.
    /^i (have|need|had) to ((call|text)\b.*|(leave|go)( now| soon| early| home| to (work|class|school|bed|sleep|the (store|gym|bathroom)))*)$/.test(s) ||
    /^i (just )?got (home|here|back)( late| early| now| today| tonight| from (work|class|school|the (store|gym)))*$/.test(s)
  );
}

/** The last few exchanges, short enough that a long read-out can't crowd out (or fail) the next question. */
export function recentForClaude(log: { heard: string; reply: string }[]) {
  const cut = (t: string) => (t.length > 500 ? `${t.slice(0, 497)}...` : t);
  return log.slice(-3).map(({ heard, reply }) => ({ heard: cut(heard), reply: cut(reply) }));
}

const count = (n: number) => `${Math.round(n * 10) / 10} serving${n === 1 ? "" : "s"}`;

/** "625 calories, 55 grams of protein, 28 of fat and 6 of fiber per serving." after an effect. */
function macroAfter(ctx: CookCtx, e: Effect | Effect[]): string {
  const next = Array.isArray(e) ? e.reduce(applyEffect, ctx) : applyEffect(ctx, e);
  const r = computeMacros(ctx.baseMacros, next.ingredients, ctx.recipeServings);
  const m = r.macros;
  return `${r.approximate ? "Roughly " : ""}${say(m.calories, "calories")}, ${say(m.proteinG, "grams of protein")}, ${say(m.fatG, "of fat")} and ${say(m.fiberG, "of fiber")} per serving.`.replace(/^Roughly (\d)/, "Roughly $1");
}
