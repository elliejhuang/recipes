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
import { inputsSchema } from "./inputs";

const num = z.coerce.number({ error: "is missing or not a number" }).finite();

const macros = z.object({
  calories: num,
  protein_g: num,
  carbs_g: num.optional().nullable(),
  fat_g: num,
  fiber_g: num.optional().nullable(),
});

const ingredient = z.union([
  z.string().min(1).transform((item) => ({ item, swaps: [] as string[] })),
  z.object({
    item: z.string().min(1),
    swaps: z.array(z.string().min(1)).optional().default([]),
  }),
]);

const dish = z.object({
  title: z.string().min(1),
  servings: num.optional().default(1),
  minutes: num.optional().nullable(),
  ingredients: z.array(ingredient).default([]),
  steps: z.array(z.string()).default([]),
  macros,
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "should be a date like 2026-12-21");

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
      calories: num.optional(),
      protein_g: num.optional(),
      fat_g: num.optional(),
      fiber_g: num.optional(),
    })
    .optional()
    .default({}),
  notes: z.string().optional().nullable(),
  /** What this plan was based on: season, cycle week, weight, goal, targets, preferences. Saved to the profile. */
  inputs: inputsSchema.optional(),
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
  for (const m of week.meals) {
    if (ids.has(m.id)) warnings.push(`Two meals share the id "${m.id}"; the second one's leftovers may link to the wrong meal.`);
    ids.add(m.id);
  }
  for (const m of week.meals) {
    if (m.leftover_of && !ids.has(m.leftover_of)) {
      warnings.push(`"${m.title}" is leftovers of "${m.leftover_of}", which isn't in the plan.`);
    }
    if (!m.leftover_of && !m.rotation && m.ingredients.length === 0) {
      warnings.push(`"${m.title}" has no ingredients.`);
    }
  }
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
