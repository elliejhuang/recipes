import { importWeekAction } from "@/lib/plan/actions";
import { parseWeek } from "@/lib/plan/format";
import { getPlanInputs, getWeekPlan, savePlanInputs } from "@/lib/plan/server";
import { inputsSchema } from "@/lib/plan/inputs";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { planWeeks } from "@/db/schema";
import { desc } from "drizzle-orm";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const text = (body: string, isError = false): ToolResult => ({ content: [{ type: "text", text: body }], ...(isError ? { isError } : {}) });
const json = (value: unknown) => text(JSON.stringify(value, null, 2));

export const TOOLS = [
  {
    name: "save_week_plan",
    description:
      "Save a week of meals to Recipe Box. Takes the same recipe-box/week@1 JSON that is pasted into the app's import screen " +
      "(format, week_of, targets, notes, inputs, meals, groceries) and imports it exactly the same way: it is checked first, and a new " +
      "import replaces the previous week's grocery list. Include an `inputs` object (season, cycle_week, weight, goal, preferences, targets) to record what the plan was based on: " +
      "it is shown in the app and becomes the current inputs. Returns the saved week's id, or a list of problems to fix.",
    inputSchema: {
      type: "object",
      properties: {
        plan: {
          anyOf: [{ type: "object" }, { type: "string" }],
          description: 'The recipe-box/week@1 plan: the JSON object itself, or text containing it (e.g. a reply with a ```json block).',
        },
      },
      required: ["plan"],
    },
    annotations: { title: "Save week plan", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  {
    name: "get_plan_inputs",
    description:
      "The inputs that shape a meal plan, as shown and editable in the app: season, cycle_week (and cycle_length_weeks), weight, goal, " +
      "preferences and daily targets. Returns them for the week about to be planned (default: the coming Monday), already carried forward " +
      "from the last saved week, with the cycle week advanced and the season updated. Read this before planning a week.",
    inputSchema: {
      type: "object",
      properties: { week_of: { type: "string", description: "The Monday being planned, YYYY-MM-DD. Omit for the coming Monday." } },
    },
    annotations: { title: "Get plan inputs", readOnlyHint: true },
  },
  {
    name: "update_plan_inputs",
    description:
      "Change the plan inputs shown in the app. Only the fields you pass change; pass null to clear one. " +
      "Fields: season, cycle_week, cycle_length_weeks, weight, weight_unit (lb or kg), goal, preferences, targets {calories, protein_g, carbs_g, fat_g, fiber_g}.",
    inputSchema: {
      type: "object",
      properties: {
        week_of: { type: "string", description: "The Monday these inputs are for, YYYY-MM-DD. Omit for the coming Monday." },
        season: { type: ["string", "null"] },
        cycle_week: { type: ["integer", "null"], description: "Which week of the cycle the planned week falls in; 1 is the week the period starts." },
        cycle_length_weeks: { type: ["integer", "null"], description: "Weeks in a cycle (default 4)." },
        weight: { type: ["number", "null"] },
        weight_unit: { type: ["string", "null"], enum: ["lb", "kg", null] },
        goal: { type: ["string", "null"] },
        preferences: { type: ["string", "null"], description: "Saved food preferences, dislikes, equipment, anything that should shape every plan." },
        targets: {
          type: "object",
          properties: {
            calories: { type: ["number", "null"] },
            protein_g: { type: ["number", "null"] },
            carbs_g: { type: ["number", "null"] },
            fat_g: { type: ["number", "null"] },
            fiber_g: { type: ["number", "null"] },
          },
        },
      },
    },
    annotations: { title: "Update plan inputs", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "get_week_plan",
    description:
      "Read a saved week back: the inputs it was planned from, its meals (with status, macros, ingredients, steps, ratings), targets, notes and grocery list. " +
      "Defaults to the newest week; pass week_of to get the latest import for that week.",
    inputSchema: {
      type: "object",
      properties: { week_of: { type: "string", description: "The week's start date, YYYY-MM-DD. Omit for the newest week." } },
    },
    annotations: { title: "Get week plan", readOnlyHint: true },
  },
] as const;

async function saveWeekPlan(args: Record<string, unknown>): Promise<ToolResult> {
  const plan = args.plan;
  if (plan === undefined || plan === null || plan === "") return text("Missing `plan`: pass the recipe-box/week@1 JSON.", true);
  const raw = typeof plan === "string" ? plan : JSON.stringify(plan);

  // The same server action the paste flow calls: it parses, imports in one
  // transaction and revalidates the pages. Parsed once more here only to hand
  // back the warnings, which the action doesn't return.
  const result = await importWeekAction(raw);
  if (!result.ok) return text(`Not saved:\n${result.errors.map((e) => `- ${e}`).join("\n")}`, true);

  const parsed = parseWeek(raw);
  const week = parsed.ok ? parsed.week : null;
  return json({
    saved: true,
    week_id: result.weekId,
    week_of: week?.week_of,
    meals: week?.meals.length,
    groceries: week?.groceries.length,
    warnings: parsed.ok ? parsed.warnings : [],
  });
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

async function readInputs(args: Record<string, unknown>): Promise<ToolResult> {
  const weekOf = args.week_of;
  if (weekOf !== undefined && (typeof weekOf !== "string" || !isoDate.test(weekOf))) return text("`week_of` should be a date like 2026-12-21.", true);
  return json(await getPlanInputs(weekOf));
}

async function writeInputs(args: Record<string, unknown>): Promise<ToolResult> {
  const { week_of: weekOf, ...fields } = args;
  if (weekOf !== undefined && (typeof weekOf !== "string" || !isoDate.test(weekOf))) return text("`week_of` should be a date like 2026-12-21.", true);
  const parsed = inputsSchema.safeParse(fields);
  if (!parsed.success) return text(`Not saved:\n${parsed.error.issues.map((i) => `- ${i.path.join(" → ") || "inputs"}: ${i.message}`).join("\n")}`, true);
  const saved = await savePlanInputs(parsed.data, weekOf);
  revalidatePath("/plan/import");
  return json({ saved: true, ...saved });
}

async function getWeek(args: Record<string, unknown>): Promise<ToolResult> {
  const weekOf = args.week_of;
  if (weekOf !== undefined && (typeof weekOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(weekOf))) {
    return text("`week_of` should be a date like 2026-12-21.", true);
  }
  const week = await getWeekPlan(weekOf);
  if (!week) return text(weekOf ? `No saved week for ${weekOf}.` : "No week has been saved yet.", true);
  const recent = await db.select({ week_of: planWeeks.weekOf }).from(planWeeks).orderBy(desc(planWeeks.id)).limit(8);
  return json({ ...week, recent_weeks: [...new Set(recent.map((r) => r.week_of))] });
}

export async function callTool(name: string, args: unknown): Promise<ToolResult> {
  const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  try {
    if (name === "save_week_plan") return await saveWeekPlan(input);
    if (name === "get_plan_inputs") return await readInputs(input);
    if (name === "update_plan_inputs") return await writeInputs(input);
    return await getWeek(input);
  } catch (error) {
    return text(`Failed: ${error instanceof Error ? error.message : String(error)}`, true);
  }
}

