import { importWeekAction } from "@/lib/plan/actions";
import { parseWeek } from "@/lib/plan/format";
import { getWeekPlan } from "@/lib/plan/server";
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
      "(format, week_of, targets, notes, meals, groceries) and imports it exactly the same way: it is checked first, and a new " +
      "import replaces the previous week's grocery list. Returns the saved week's id, or a list of problems to fix.",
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
    name: "get_week_plan",
    description:
      "Read a saved week back: its meals (with status, macros, ingredients, steps, ratings), targets, notes and grocery list. " +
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
    return name === "save_week_plan" ? await saveWeekPlan(input) : await getWeek(input);
  } catch (error) {
    return text(`Failed: ${error instanceof Error ? error.message : String(error)}`, true);
  }
}

