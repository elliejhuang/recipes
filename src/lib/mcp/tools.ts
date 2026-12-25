/** The two things Claude can do through the connector: read the week, and save the next one. */
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { groceryItems, planMeals } from "@/db/schema";
import { importWeekAction } from "@/lib/plan/actions";
import { disliked, latestRatings, ratingsOf } from "@/lib/plan/checkin";
import { lastWeekAction } from "@/lib/plan/checkin-actions";
import { parseWeek } from "@/lib/plan/format";
import { CLAUDE_PROMPT } from "@/lib/plan/prompt";
import { getCurrentWeek, getWeekListId } from "@/lib/plan/server";
import { cautiousToday, easternToday, replaceProblem } from "./guard";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (body: string, isError = false): ToolResult => ({ content: [{ type: "text", text: body }], ...(isError ? { isError } : {}) });
const json = (value: unknown) => text(JSON.stringify(value, null, 2));

/** Any fixed number: only one connector save runs at a time, so a retry sees what the first one saved. */
const SAVE_LOCK = 20261224;

export const TOOLS = [
  {
    name: "get_my_week",
    title: "Read my week",
    description:
      "Read the meal-planning app: the current week's meals (made, skipped or swapped, still to make) with ratings and notes, recipes rated badly or well in any week, " +
      "daily targets, the grocery list, and the exact instructions and format for writing a new plan. Call this before planning a week.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "Read my week", readOnlyHint: true },
  },
  {
    name: "save_week_plan",
    title: "Save a week plan",
    description:
      "Save a week of meals and its grocery list to the app, in the recipe-box/week@1 format that get_my_week describes. It replaces the week and Claude's groceries shown in the app. " +
      "If that would lose a week that is under way, nothing is saved and you get the reason: tell the user and ask, and only after they say yes send it again with replace_current_week true.",
    inputSchema: {
      type: "object",
      properties: {
        plan: { anyOf: [{ type: "object" }, { type: "string" }], description: "The recipe-box/week@1 plan: the JSON object, or text containing it." },
        replace_current_week: { type: "boolean", description: "True only after the user has said yes to replacing the week shown in the app." },
      },
      required: ["plan"],
      additionalProperties: false,
    },
    annotations: { title: "Save a week plan", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
] as const;

const mealsOf = (weekId: number) =>
  db
    .select({ date: planMeals.date, period: planMeals.period, title: planMeals.title, status: planMeals.status, rating: planMeals.rating })
    .from(planMeals)
    .where(eq(planMeals.weekId, weekId))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));

/** Whether anything Claude put on this list has been ticked off. */
async function shoppedFor(listId: number | null) {
  if (listId === null) return false;
  const [ticked] = await db
    .select({ id: groceryItems.id })
    .from(groceryItems)
    .where(and(eq(groceryItems.listId, listId), eq(groceryItems.checked, true), isNotNull(groceryItems.detail)))
    .limit(1);
  return Boolean(ticked);
}

async function readWeek(): Promise<ToolResult> {
  const week = await getCurrentWeek();
  const [last, meals, listId] = await Promise.all([lastWeekAction(), week ? mealsOf(week.id) : [], getWeekListId()]);
  const groceries = listId
    ? await db
        .select({ item: groceryItems.name, aisle: groceryItems.detail, ticked_off: groceryItems.checked })
        .from(groceryItems)
        .where(eq(groceryItems.listId, listId))
        .orderBy(asc(groceryItems.position), asc(groceryItems.id))
    : [];
  const ratings = ratingsOf(last.history ?? []);
  const rated = (r: { title: string; rating: number }) => ({ title: r.title, rating: r.rating });
  return json({
    week_of: week?.weekOf ?? null,
    targets: week?.targets ?? null,
    made: last.made.map(({ date, period, title, rating, note }) => ({ date, period, title, rating, note })),
    skipped_or_swapped: last.missed.map(({ date, period, title, swappedFor }) => ({ date, period, title, swapped_for: swappedFor })),
    still_to_make: meals.filter((m) => m.status === "queued").map(({ date, period, title }) => ({ date, period, title })),
    recipes_i_dont_like: disliked(ratings).map(rated),
    recipes_i_like: latestRatings(ratings).filter((r) => r.rating >= 4).slice(0, 40).map(rated),
    groceries,
    not_included:
      "Leftovers to use, goals, weight, activity, foods to avoid, season, cycle phase and how the week went stay on the user's own device. Ask about any that matter and that they haven't told you.",
    how_to_save: "Save the finished plan with save_week_plan. Ignore the line below about pasting the reply: that is for when this connector isn't used.",
    how_to_write_the_plan: CLAUDE_PROMPT,
  });
}

async function saveWeek(args: Record<string, unknown>): Promise<ToolResult> {
  const { plan } = args;
  if (!plan || Array.isArray(plan) || (typeof plan !== "object" && typeof plan !== "string")) return text("Not saved: `plan` is missing or isn't one plan. Send the recipe-box/week@1 JSON.", true);
  const raw = typeof plan === "string" ? plan : JSON.stringify(plan);
  const parsed = parseWeek(raw);
  if (!parsed.ok) return text(`Not saved:\n${parsed.errors.map((e) => `- ${e}`).join("\n")}`, true);
  const { week, warnings } = parsed;
  const summary = { saved: true, week_of: week.week_of, meals: week.meals.length, groceries: week.groceries.length, warnings };

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SAVE_LOCK})`);
    const current = await getCurrentWeek();
    if (current) {
      // A retry: the same plan is already in the app, marks and all.
      const there = parseWeek(current.raw);
      if (there.ok && JSON.stringify(there.week) === JSON.stringify(week)) return json({ ...summary, already_saved: true });
      const now = { weekOf: current.weekOf, meals: await mealsOf(current.id), shopped: await shoppedFor(current.groceryListId) };
      const problem = replaceProblem(now, week.week_of, cautiousToday(), easternToday());
      if (problem && args.replace_current_week !== true) {
        return text(`Not saved. ${problem} Ask the user whether to replace it. Only if they say yes, send the plan again with replace_current_week set to true.`, true);
      }
    }
    // The same path a pasted reply takes: checked, saved in one go, pages refreshed.
    const result = await importWeekAction(raw);
    if (result.ok) return json(summary);
    // The plan was checked above, so this is the database saying no. Its message carries the query, so it stays in the log.
    console.error("connector: save refused:", result.errors);
    return text("Not saved, and nothing in the app changed. The app couldn't store this plan: check for huge numbers or odd characters, then try again.", true);
  });
}

/** Saves wait their turn before taking a database connection: a pile of them holding one each would leave none to save with. */
let turn: Promise<unknown> = Promise.resolve();
function saveInTurn(args: Record<string, unknown>): Promise<ToolResult> {
  const mine = turn.then(() => saveWeek(args));
  turn = mine.catch(() => undefined);
  return mine;
}

export async function callTool(name: string, args: unknown): Promise<ToolResult> {
  const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  try {
    return name === "save_week_plan" ? await saveInTurn(input) : await readWeek();
  } catch (error) {
    // Database errors carry the query and its values, so they stay in the server's log.
    console.error("connector:", error);
    return text("Something went wrong in the app, and nothing was confirmed as saved. Call get_my_week to check before trying again.", true);
  }
}
