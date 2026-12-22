/**
 * Everything you can say while cooking, answered by rules alone. Takes what
 * was heard plus the state of the cook (steps, ingredients on the counter,
 * the grocery list) and returns what to say and what to change. Pure: the
 * screen applies the effects, so every phrasing is testable without a phone.
 */
import { computeMacros, describeAmount, lineFor, nameOfLine, swapsOf } from "@/lib/cook/ingredients";
import type { CookIngredient, DayTotals, GroceryRow } from "@/lib/cook/types";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { MODIFIERS, normalizeUnit } from "@/lib/units";
import type { PlanMacros } from "@/lib/plan/types";
import { answerCore, convert, normalize, spokenUnit } from "./intents";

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
};

export type Effect =
  | { type: "step"; index: number }
  | { type: "timer"; seconds: number }
  | { type: "cancel-timer" }
  | { type: "set-amount"; id: string; quantity: number; unit: string | null }
  | { type: "swap"; id: string; line: string }
  | { type: "reset"; id: string }
  | { type: "check"; ids: number[]; checked: boolean }
  | { type: "pending-swap"; id: string | null }
  | { type: "focus"; id: string }
  | { type: "finish-ask" }
  | { type: "finish-cancel" }
  | { type: "finish" }
  | { type: "stop-speaking" };

export type Outcome = { reply: string; ok: boolean; ignore?: boolean; effects: Effect[] };

const done = (reply: string, effects: Effect[] = [], ok = true): Outcome => ({ reply, ok, effects });

/** What the rules say when nothing matched; the screen can ask Claude instead. */
export const UNKNOWN_REPLY = "I can't help with that one yet.";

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
  const sentence = new Set(tokens(s));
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

export function interpret(input: string, ctx: CookCtx): Outcome {
  const s = normalize(input);
  const wordCount = s ? s.split(" ").length : 0;
  if (!s) return { reply: "", ok: true, ignore: true, effects: [] };
  // Minutes, hours and oven temperatures are numbers, but not amounts.
  const sa = s.replace(/\b\d+(?:\.\d+)? (?:minutes?|mins?|seconds?|secs?|hours?|hrs?|degrees?|celsius|fahrenheit)\b(?: [cf]\b)?/g, " ").replace(/\s+/g, " ").trim();

  /* Confirming the finish. */
  if (ctx.pendingFinish) {
    // A short "yes" ("yes mark it as made", "yeah sure"), not a sentence that
    // merely starts with one ("okay next step"): every word has to be a yes word.
    if (/^(?:yes|yeah|yep|yup|sure|ok|okay|confirm|do it|finish|im done|im finished|mark it)\b/.test(s) && s.split(" ").every((w) => CONFIRM_WORDS.has(w))) {
      return done("Nice. Marking it made.", [{ type: "finish" }]);
    }
    if (/^(no|nope|nah|cancel|not yet|wait|keep cooking|go back)\b/.test(s)) {
      return done("Okay, still cooking.", [{ type: "finish-cancel" }]);
    }
    ctx = { ...ctx, pendingFinish: false };
    const rest = interpret(input, ctx);
    return { ...rest, effects: [{ type: "finish-cancel" }, ...rest.effects] };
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
    return done(core.text, [], core.kind !== "unknown");
  }

  /* Finish. */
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
  if (/^(next|next one|continue|go on|keep going|move on|go next)$|\bnext step\b|\b(go|move|skip) (to |on to )?(the )?next\b|\bwhats next\b/.test(s)) {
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

  /* Grocery list. */
  const isMarking = s.match(
    /\b(?:i (?:just |already )?(?:got|bought|grabbed|picked up|have)|got|bought|grabbed|picked up|check off|checked off|cross off|crossed off|tick off|mark off|marked off|uncheck|un check|put back|i didnt get|i dont have)\b ?(.*)/,
  );
  const markWord = s.match(/^mark (.+?)(?: as)? (?:got|bought|done|checked|off|purchased)$/);
  // "i have 3 eggs" / "i have 150 grams of chicken" is what's on the counter, not the store.
  const onCounter = /\b(i have|ive got|i weighed|i measured)\b/.test(s) && /\d/.test(sa) && findIngredient(sa, ctx.ingredients) !== null;
  if ((isMarking || markWord) && !onCounter && !/\b(left|remaining|still need|what)\b/.test(s)) {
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

  /* Swaps. */
  const swapVerb = /\b(swap|swaps|substitute|substitutes|substitution|substitutions|replace|replacement|alternative|alternatives|instead|switch|swapped)\b/.test(s);
  const useVerb = /\b(use|using|go with|pick|choose|take|ill have|lets do)\b|\bswitch to\b|\bswap (it )?(to|for|with)\b/.test(s);
  const hasNumber = /\d/.test(sa);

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
    const whole = optionMatch(ctx.ingredients);
    if (whole && !(hasNumber && findIngredient(s, ctx.ingredients, true))) {
      return done(`${macroAfter(ctx, { type: "swap", id: whole.ing.id, line: whole.line })} Using ${nameOfLine(whole.line).toLowerCase()} instead of ${whole.ing.name.toLowerCase()}.`, [
        { type: "swap", id: whole.ing.id, line: whole.line },
        { type: "pending-swap", id: null },
      ]);
    }
    if (swapVerb && !hasNumber) {
      const target = findIngredient(s, ctx.ingredients) ?? (/\b(it|that|this)\b/.test(s) ? ctx.ingredients.find((i) => i.id === ctx.focus) ?? null : null);
      if (target) {
        const options = swapsOf(target);
        if (!options.length) return done(`There are no swaps saved for the ${target.name.toLowerCase()}.`, [{ type: "focus", id: target.id }]);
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
  if (target && scaleWord && !hasNumber && /\b(double|triple|halve|half)\b/.test(s)) {
    const factor = scaleWord[1] === "double" ? 2 : scaleWord[1] === "triple" ? 3 : 0.5;
    if (target.quantity !== null) return amountChange(target, target.quantity * factor, target.unit);
  }
  if (hasNumber && changeVerb && !/\bhow (much|many)\b/.test(s)) {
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
  if (target && hasNumber && changeVerb && !/\bhow (much|many)\b/.test(s)) {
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
  if (/\b(read|list|tell me|say|what are|whats|show)\b.*\bingredients?\b|^ingredients?$|\bwhat do i need\b|\bwhat goes in\b|\bwhat am i using\b/.test(s) && !target) {
    if (!ctx.ingredients.length) return done("This recipe has no ingredients saved.");
    const parts = ctx.ingredients.map((i) => {
      const a = describeAmount(i);
      return a.primary === "–" ? i.name.toLowerCase() : `${a.brief} ${i.name.toLowerCase()}`;
    });
    return done(`You need ${list(parts)}.`);
  }

  if (target && /\b(how (much|many)|whats|what is|what are|amount|quantity|tell me|how big)\b/.test(s)) {
    const a = describeAmount(target);
    const asked = s.match(new RegExp(`\\b(?:how (?:many|much) |in |as )(${unitsRe})\\b`));
    const eff: Effect[] = [{ type: "focus", id: target.id }];
    if (asked && target.quantity !== null && target.unit) {
      const to = normalizeUnit(asked[1]);
      if (to && to !== target.unit) {
        const c = convert(target.quantity, target.unit, spokenUnit(to), target.name.toLowerCase());
        if (c.kind === "say") return done(c.text, eff);
      }
    }
    if (a.primary === "–") return done(`The ${target.name.toLowerCase()} has no set amount. Use as much as you like.`, eff);
    if (target.unit === null) return done(`${a.spoken} ${target.name.toLowerCase()}.`, eff);
    return done(`${target.name}: ${a.spoken}.`, eff);
  }

  if (/\b(what can (i|you)|what do you do|help|what can i say|commands)\b/.test(s) && wordCount <= 6) {
    return done("Ask how much of an ingredient, say next or back for steps, set a timer, convert a measure, change an amount, swap an ingredient, or tell me what you got at the store.");
  }

  /* Noise: a stray word or two that matched nothing gets no answer at all. */
  const FILLER = new Set(["um", "uh", "huh", "hmm", "mm", "ok", "okay", "oh", "ah", "so", "the", "a", "and", "yeah", "well", "like", "right", "hey"]);
  if (s.length < 4 || wordCount < 2 || s.split(" ").every((w) => FILLER.has(w))) return { reply: "", ok: true, ignore: true, effects: [] };
  return done(UNKNOWN_REPLY, [], false);
}

/** "625 calories, 55 grams of protein, 28 of fat and 6 of fiber per serving." after an effect. */
function macroAfter(ctx: CookCtx, e: Effect | Effect[]): string {
  const next = Array.isArray(e) ? e.reduce(applyEffect, ctx) : applyEffect(ctx, e);
  const r = computeMacros(ctx.baseMacros, next.ingredients, ctx.recipeServings);
  const m = r.macros;
  return `${r.approximate ? "Roughly " : ""}${say(m.calories, "calories")}, ${say(m.proteinG, "grams of protein")}, ${say(m.fatG, "of fat")} and ${say(m.fiberG, "of fiber")} per serving.`.replace(/^Roughly (\d)/, "Roughly $1");
}
