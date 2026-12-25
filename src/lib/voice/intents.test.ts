/**
 * Run: npx tsx src/lib/voice/intents.test.ts
 * Every voice intent, each with a few natural phrasings. No framework: a
 * failed expectation prints and the process exits 1.
 */
import { buildIngredients, computeMacros, describeAmount } from "@/lib/cook/ingredients";
import { fixtureCook } from "@/lib/cook/fixtures";
import { answer } from "./intents";
import { applyEffect, interpret, UNKNOWN_REPLY, type CookCtx } from "./cook-engine";

const fresh = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title,
  recipeServings: fixtureCook.recipeServings,
  steps: fixtureCook.steps,
  step: 0,
  ingredients: buildIngredients(fixtureCook.slots),
  baseMacros: fixtureCook.macros,
  groceries: fixtureCook.groceries.map((g) => ({ ...g })),
  today: fixtureCook.today,
  pendingSwap: null,
  pendingFinish: false,
  focus: null,
  timerLeft: null,
  lastReply: null,
  ...over,
});

let pass = 0;
let fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${label} ${detail}`);
  }
}

/** Says each phrase to a fresh cook and tests the reply (and effects). */
function expect(
  phrases: string[],
  test: (o: ReturnType<typeof interpret>, ctx: CookCtx) => boolean,
  setup: Partial<CookCtx> = {},
) {
  for (const p of phrases) {
    const ctx = fresh(setup);
    const o = interpret(p, ctx);
    check(p, test(o, ctx), `-> ${JSON.stringify(o)}`);
  }
}
const says = (re: RegExp) => (o: { reply: string }) => re.test(o.reply.toLowerCase());
const hasEffect = (type: string) => (o: { effects: { type: string }[] }) => o.effects.some((e) => e.type === type);

/* Old behaviour: conversions and timers, unchanged. */
const rice = answer("how many grams is in a cup of rice");
check("old: cup of rice", rice.kind === "say" && /\b(18\d|19\d|185|190)\b/.test(rice.text), rice.text);
check("old: 1 minute timer", answer("can you set a one minute timer").kind === "timer");
check("old: 40 second timer", (answer("set a 40 second timer") as { seconds?: number }).seconds === 40);
check("old: cancel timer", answer("cancel timer").kind === "cancel-timer");
check("old: time left", answer("how much time is left").kind === "time-left");
check("old: tbsp in quarter cup", answer("how many tablespoons in a quarter cup").kind === "say");
check("old: oats to cups", answer("convert 150 grams of oats to cups").kind === "say");
check("old: unknown", answer("blah blah blah banana").kind === "unknown");

/* Timers through the cook engine. */
expect(["set a timer for 8 minutes", "can you set a one minute timer", "set a 40 second timer", "timer 90 seconds"], hasEffect("timer"));
expect(["cancel timer", "stop the timer"], hasEffect("cancel-timer"), { timerLeft: 30 });
expect(["cancel the timer"], says(/no timer/));
expect(["how much time is left", "how long left"], says(/1 minute and 5 seconds left/), { timerLeft: 65 });
expect(["how much time is left"], says(/no timer/));

/* Conversions. */
expect(["how many grams is in a cup of rice", "convert 150 grams of oats to cups", "how many tablespoons in a quarter cup"], (o) => o.ok && o.reply.length > 0);

/* Recipe amounts. */
expect(["how much feta", "how much feta do I need", "how many grams of feta", "what's the feta"], says(/feta/));
expect(["how much chicken", "how many grams of chicken do i need", "how much chicken thighs"], says(/200 grams/));
expect(["how many eggs", "how many eggs do i need"], says(/2 eggs/));
expect(["how many cups of quinoa", "how much quinoa"], says(/quinoa/));
expect(["how much salt"], says(/no set amount/));
expect(["how much olive oil", "how many tablespoons of olive oil"], says(/tablespoon/));
expect(["read the ingredients", "what are the ingredients", "ingredients", "what do I need"], says(/200 grams chicken thighs.*feta/));

/* Changing an amount, and what it does to macros. */
expect(["make the chicken 200 grams", "make the chicken 300 grams", "use 300 grams of chicken", "change the chicken to 300 grams"],
  (o) => hasEffect("set-amount")(o) && /calories/.test(o.reply));
{
  const ctx = fresh();
  const o = interpret("make the chicken 400 grams", ctx);
  const next = ctx;
  const after = o.effects.reduce(applyEffect, next);
  const m = computeMacros(after.baseMacros, after.ingredients, after.recipeServings).macros;
  check("more chicken -> more protein", m.proteinG > fixtureCook.macros.proteinG && m.calories > fixtureCook.macros.calories, JSON.stringify(m));
  const half = interpret("make the chicken 100 grams", ctx).effects.reduce(applyEffect, ctx);
  const mh = computeMacros(half.baseMacros, half.ingredients, half.recipeServings).macros;
  check("less chicken -> fewer calories", mh.calories < fixtureCook.macros.calories, JSON.stringify(mh));
  const unchanged = computeMacros(ctx.baseMacros, ctx.ingredients, ctx.recipeServings);
  check("no change -> imported macros", unchanged.macros.calories === 520 && !unchanged.changed);
}
expect(["use 3 eggs", "make it 3 eggs"], hasEffect("set-amount"), {});
expect(["use 3 eggs"], (o) => o.effects.some((e) => e.type === "set-amount" && e.quantity === 3));
expect(["double the quinoa", "double the quinoa please"], (o) => o.effects.some((e) => e.type === "set-amount" && e.quantity === 2));
expect(["make the feta two hundred grams"], (o) => o.effects.some((e) => e.type === "set-amount" && e.quantity === 200 && e.unit === "g"));
{
  const ctx = fresh({ focus: ingId("feta") });
  const o = interpret("make it 50 grams", ctx);
  check("make it (focus)", o.effects.some((e) => e.type === "set-amount" && e.quantity === 50), JSON.stringify(o));
  const reset = interpret("reset the feta", applyAll(ctx, interpret("make it 50 grams", ctx)));
  check("reset amount", hasEffect("reset")(reset));
}

/* Macros. */
expect(["what are the macros", "macros", "what are the macros now", "how many calories", "how much protein", "how much protein is in this", "how much fat", "how much fiber", "how many carbs"],
  says(/per serving/));
expect(["how much protein"], says(/42 grams of protein/));
expect(["how many calories"], says(/520 calories/));
{
  const ctx = applyAll(fresh(), interpret("make the chicken 400 grams", fresh()));
  const o = interpret("what are the macros now", ctx);
  check("macros reflect change", /with your changes/.test(o.reply.toLowerCase()), o.reply);
}

/* Remaining today. */
expect(["what's left today", "how many calories do I have left today", "how much protein do I have left today", "what macros do I have left", "how many calories are left", "remaining protein today"],
  says(/left today/));
expect(["how much protein do I have left today"], says(/71 grams of protein left today/));
expect(["what's left today"], says(/1170 calories/));

/* Steps. */
expect(["next step", "next", "go to the next step", "what's next", "continue"], says(/step 2 of 5/));
expect(["back", "previous step", "go back"], says(/step 2 of 5/), { step: 2 });
expect(["repeat", "say that again", "read step again"], says(/step 1 of 5/));
expect(["what's step 3", "go to step 3", "read step three", "step 3"], says(/step 3 of 5.*sear/));
expect(["what step am I on", "where am I"], says(/step 3 of 5/), { step: 2 });
expect(["how many steps", "how many steps are there"], says(/5 steps/));
expect(["next step"], says(/last step/), { step: 4 });
expect(["go to the last step", "last step"], says(/step 5 of 5/));
expect(["first step", "start over"], says(/step 1 of 5/), { step: 3 });
expect(["step 9"], says(/only 5 steps/));
expect(["say that again"], says(/last answer/), { lastReply: "The last answer." });

/* Swaps. */
expect(["swap the chicken", "what can I swap for the chicken", "what can I use instead of the chicken", "any substitutes for chicken"],
  (o) => /salmon/.test(o.reply.toLowerCase()) && /tofu/.test(o.reply.toLowerCase()) && o.effects.some((e) => e.type === "pending-swap"));
// Feedback r12: nothing saved to swap to is a question for Claude, not a dead end.
expect(["swap the eggs"], (o) => o.reply === UNKNOWN_REPLY && !o.effects.length);
expect(["use the salmon", "use salmon instead", "go with the salmon", "swap to salmon", "switch to the salmon"],
  (o) => o.effects.some((e) => e.type === "swap" && /salmon/.test(e.line)), { pendingSwap: ingId("chicken") });
expect(["use the tofu", "the second one", "use the second option"],
  (o) => o.effects.some((e) => e.type === "swap" && /tofu/.test(e.line)), { pendingSwap: ingId("chicken") });
expect(["swap the chicken for salmon", "replace the chicken with salmon", "use brown rice instead of the quinoa"],
  (o) => o.effects.some((e) => e.type === "swap"));

/* Swap list never offers the current option; numbers come first in macro replies. */
{
  const ctx = applyAll(fresh(), interpret("make the chicken 300 grams", fresh()));
  const o = interpret("swap the chicken", ctx);
  check("swap excludes current", !/you could use[^.]*thigh/.test(o.reply.toLowerCase()) && /salmon/.test(o.reply.toLowerCase()), o.reply);
  const m = interpret("make the chicken 300 grams", fresh());
  check("numbers first", /^\d+ calories/.test(m.reply), m.reply);
  const sw = applyAll(fresh({ pendingSwap: ingId("chicken") }), interpret("use the salmon", fresh({ pendingSwap: ingId("chicken") })));
  check("swap back offered", /chicken/.test(interpret("swap the salmon", sw).reply.toLowerCase()), interpret("swap the salmon", sw).reply);
}

/* Groceries. */
expect(["I got eggs and spinach", "i bought eggs and spinach", "check off eggs and spinach", "got the eggs and the spinach"],
  (o) => o.effects.some((e) => e.type === "check" && e.checked && e.ids.includes(1) && e.ids.includes(2)));
expect(["cross off the feta", "mark feta as bought"], (o) => o.effects.some((e) => e.type === "check" && e.ids.includes(3)));
expect(["I got unicorns"], says(/don't see unicorns/));
expect(["what's left on the grocery list", "what do I still need to buy", "what's left", "read the grocery list", "groceries left"],
  says(/5 left to get.*eggs.*spinach/), {});
expect(["what's left"], says(/everything on the list/), { groceries: fixtureCook.groceries.map((g) => ({ ...g, checked: true })) });
{
  const ctx = fresh();
  const after = applyAll(ctx, interpret("I got eggs and spinach", ctx));
  const o = interpret("what's left on the grocery list", after);
  check("left shrinks after check-off", /3 left to get/.test(o.reply), o.reply);
}
expect(["I didn't get the eggs", "uncheck eggs"], (o) => o.effects.some((e) => e.type === "check" && !e.checked));

/* Finish. */
expect(["I'm done", "I am done", "done", "all done", "finished", "I'm finished", "I made it", "mark it made"], hasEffect("finish-ask"));
{
  const asked = fresh({ pendingFinish: true });
  check("finish yes", hasEffect("finish")(interpret("yes", asked)));
  check("finish yeah", hasEffect("finish")(interpret("yeah do it", asked)));
  check("finish no", hasEffect("finish-cancel")(interpret("no not yet", asked)));
  const other = interpret("next step", asked);
  check("other cancels", hasEffect("finish-cancel")(other) && /step 2/i.test(other.reply));
}

/* Noise and unknowns. */
expect(["um", "the", "uh huh", "ok", "hmm", "a", "oh"], (o) => !!o.ignore);
expect(["tell me a joke about space", "what is the capital of france"], (o) => !o.ignore && /can't help/.test(o.reply) && !o.ok);
expect(["stop", "quiet"], hasEffect("stop-speaking"));
expect(["help", "what can you do"], says(/how much/));

/* Amount formatting: grams first, familiar measure after. */
{
  const ings = buildIngredients(fixtureCook.slots);
  const by = (n: string) => ings.find((i) => i.name.toLowerCase().includes(n))!;
  const q = describeAmount(by("quinoa"));
  check("quinoa grams first", /^\d+ g$/.test(q.primary) && /cup/.test(q.secondary), JSON.stringify(q));
  check("chicken stays grams", describeAmount(by("chicken")).primary === "200 g");
  check("eggs count", describeAmount(by("eggs")).primary === "2");
  check("oil spoon", describeAmount(by("olive")).primary === "1 tbsp");
  check("salt no amount", describeAmount(by("salt")).primary === "–");
}

function ingId(name: string) {
  return buildIngredients(fixtureCook.slots).find((i) => i.name.toLowerCase().includes(name))!.id;
}
function applyAll(ctx: CookCtx, o: ReturnType<typeof interpret>) {
  return o.effects.reduce(applyEffect, ctx);
}

/* Walk-through and read-all (added 21 Dec: "can you walk me through the meal" got "I can't help"). */
for (const q of ["can you walk me through the meal", "walk me through this", "talk me through it", "how do I make this", "give me an overview", "let's get started"]) {
  const o = interpret(q, fresh());
  check(`walk: ${q}`, o.ok && o.reply.includes("Step 1.") && o.reply.includes("5 steps"), o.reply);
}
{
  const o = interpret("walk me through it", fresh({ step: 2 }));
  check("walk mid-cook stays on the current step", o.ok && o.reply.includes("You're on step 3") && o.reply.includes(fixtureCook.steps[2]), o.reply);
  const n = interpret("walk me through the next step", fresh());
  check("walk + next goes to next", n.reply.startsWith("Step 2 of"), n.reply);
}
for (const q of ["read me all the steps", "what are all the steps", "read the whole recipe"]) {
  const o = interpret(q, fresh());
  check(`all steps: ${q}`, o.ok && fixtureCook.steps.every((t) => o.reply.includes(t)), o.reply);
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
