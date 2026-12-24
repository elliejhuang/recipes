/**
 * The weekly plan Claude writes, format "recipe-box/week@1".
 *
 * The prompt asks for one ```json block inside an ordinary reply, so the whole
 * reply can be pasted as-is: the block is found here, checked, and turned into
 * a list of problems a person can act on rather than a zod stack trace.
 * Runs in the browser (import preview) and on the server (the import itself).
 */
import { z } from "zod";
import { PLAN_PERIODS } from "./types";

// A number, or a string of one ("460"). Not z.coerce on its own: that turns
// null, "" and false into 0, so a field Claude left out read as "0 g protein".
const MISSING = "is missing or not a number";
const num = z
  .union([z.number(), z.string().trim().min(1)], { error: MISSING })
  .transform(Number)
  .refine(Number.isFinite, MISSING);
const amount = num.refine((n) => n >= 0, "can't be negative");
const positive = num.refine((n) => n > 0, "should be more than 0");
/** Left out or null both mean "none", never 0. */
const optionalAmount = amount.optional().nullable();
const target = z.preprocess((v) => (v === null ? undefined : v), amount.optional());

const macros = z.object({
  calories: amount,
  protein_g: amount,
  carbs_g: optionalAmount,
  fat_g: amount,
  fiber_g: optionalAmount,
});

// A bare string is shorthand for { item }. Preprocess rather than a union, so
// an object missing its item says "needs an item" instead of "Invalid input".
const ingredient = z.preprocess(
  (v) => (typeof v === "string" ? { item: v } : v),
  z.object({
    item: z.string({ error: "needs an item" }).trim().min(1, "needs an item"),
    swaps: z.array(z.string().min(1)).optional().default([]),
  }),
);

const dish = z.object({
  title: z.string().min(1),
  servings: positive.optional().default(1),
  minutes: optionalAmount,
  ingredients: z.array(ingredient).default([]),
  steps: z.array(z.string()).default([]),
  macros,
});

const DATE_HINT = "should be a date like 2026-12-21";
// The regex alone lets 2026-02-31 through, and Postgres then refuses it with a raw SQL error at save.
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, DATE_HINT)
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }, DATE_HINT);

const meal = dish.extend({
  id: z.string().min(1),
  date: isoDate,
  period: z.enum(PLAN_PERIODS),
  leftover_of: z.string().nullable().optional(),
  rotation: z.boolean().optional().default(false),
  alternates: z.array(dish).optional().default([]),
});

export const weekSchema = z.object({
  format: z.literal("recipe-box/week@1"),
  week_of: isoDate,
  targets: z
    .object({
      calories: target,
      protein_g: target,
      fat_g: target,
      fiber_g: target,
    })
    .optional()
    .default({}),
  notes: z.string().optional().nullable(),
  meals: z.array(meal).min(1, "has no meals"),
  groceries: z
    .array(
      z.object({
        aisle: z.string().optional().default("Other"),
        item: z.string().min(1),
        amount: z.string().optional().nullable(),
      }),
    )
    .optional()
    .default([]),
});

export type PlanWeek = z.infer<typeof weekSchema>;
export type PlanMeal = PlanWeek["meals"][number];
export type PlanDish = z.infer<typeof dish>;

export type ParseResult =
  | { ok: true; week: PlanWeek; warnings: string[] }
  | { ok: false; errors: string[] };

/** The JSON inside a pasted reply: the fenced block if there is one, else the outermost braces. */
export function extractJson(text: string): string | null {
  const fenced = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const block = fenced.find((b) => b.includes('"meals"')) ?? fenced[0];
  if (block) return block.trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : null;
}

function describePath(path: PropertyKey[], data: unknown): string {
  // "meals[3].macros.protein_g" means nothing to a person; name the meal.
  if (path[0] === "meals" && typeof path[1] === "number") {
    const m = (data as { meals?: { id?: string; title?: string }[] })?.meals?.[path[1]];
    const name = m?.title ? `"${m.title}"` : m?.id ?? `meal ${path[1] + 1}`;
    const rest = path.slice(2).join(".");
    return rest ? `${name} → ${rest}` : name;
  }
  return path.join(".") || "the plan";
}

export function parseWeek(text: string): ParseResult {
  const json = extractJson(text);
  if (!json) return { ok: false, errors: ["Couldn't find the plan's JSON block. Paste Claude's whole reply."] };

  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [`The JSON doesn't parse (${message}). Ask Claude to resend the block.`] };
  }

  const result = weekSchema.safeParse(data);
  if (!result.success) {
    const errors = result.error.issues
      .slice(0, 8)
      .map((issue) => `${describePath(issue.path, data)}: ${issue.message}`);
    return { ok: false, errors };
  }

  const week = result.data;
  const warnings: string[] = [];
  const ids = new Set<string>();
  const shared = new Set<string>();
  for (const m of week.meals) {
    if (ids.has(m.id) && !shared.has(m.id)) {
      shared.add(m.id);
      warnings.push(`Two meals share the id "${m.id}"; the second one's leftovers may link to the wrong meal.`);
    }
    ids.add(m.id);
  }
  const dayNumber = (iso: string) => {
    const [y, mo, d] = iso.split("-").map(Number);
    return Date.UTC(y, mo - 1, d) / 86_400_000;
  };
  const start = dayNumber(week.week_of);
  // 1970-01-01 was a Thursday, so day 4 of the epoch is a Monday.
  if ((((start - 4) % 7) + 7) % 7 !== 0) warnings.push(`The week starts on ${week.week_of}, which isn't a Monday.`);
  for (const m of week.meals) {
    const offset = dayNumber(m.date) - start;
    if (offset < 0 || offset > 6) warnings.push(`"${m.title}" is on ${m.date}, outside the week of ${week.week_of}.`);
  }
  for (const m of week.meals) {
    if (m.leftover_of && !ids.has(m.leftover_of)) {
      warnings.push(`"${m.title}" is leftovers of "${m.leftover_of}", which isn't in the plan.`);
    }
    if (!m.leftover_of && !m.rotation && m.ingredients.length === 0) {
      warnings.push(`"${m.title}" has no ingredients.`);
    }
  }
  // Feedback r7: the list fills itself from the reply, so say when the reply has nothing to fill it with.
  if (!week.groceries.length) warnings.push("This reply has no grocery list, so your current one stays. Ask Claude to add it.");
  return { ok: true, week, warnings };
}

/** Per-day totals of the planned meals, for the import preview. */
export function dayTotals(week: PlanWeek) {
  const days = new Map<string, { date: string; meals: number; calories: number; protein: number; fat: number; fiber: number }>();
  for (const m of week.meals) {
    const d = days.get(m.date) ?? { date: m.date, meals: 0, calories: 0, protein: 0, fat: 0, fiber: 0 };
    d.meals += 1;
    d.calories += m.macros.calories;
    d.protein += m.macros.protein_g;
    d.fat += m.macros.fat_g;
    d.fiber += m.macros.fiber_g ?? 0;
    days.set(m.date, d);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
