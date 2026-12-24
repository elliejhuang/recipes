"use server";

import { asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { photos, planMeals } from "@/db/schema";
import { PLAN_PERIODS, type PlanPeriod } from "./types";
import { getCurrentWeek } from "./server";
import type { LastWeek } from "./checkin";

const periodOf = (p: string) => ((PLAN_PERIODS as readonly string[]).includes(p) ? (p as PlanPeriod) : "dinner");

/** Last week's check-in input: what she made on the newest imported week (rating, note, photo), and what she skipped or swapped. */
export async function lastWeekAction(): Promise<LastWeek> {
  const week = await getCurrentWeek();
  if (!week) return { made: [], missed: [], targets: "" };
  const all = await db
    .select()
    .from(planMeals)
    .where(eq(planMeals.weekId, week.id))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));
  const rows = all.filter((r) => r.status === "done");
  // Feedback r7: every rating she has given, so Claude knows the whole history.
  const rated = await db
    .select({ id: planMeals.id, title: planMeals.title, rating: planMeals.rating, date: planMeals.date, weekId: planMeals.weekId, period: planMeals.period, minutes: planMeals.minutes, recipeId: planMeals.recipeId })
    .from(planMeals)
    .where(isNotNull(planMeals.rating));
  // One query for all of them: cover first, then by position, so the first row seen per recipe is the one shown.
  const ids = [...new Set([...rows, ...rated].map((r) => r.recipeId))];
  const shots = !ids.length ? [] : await db
    .select({ recipeId: photos.recipeId, url: photos.url })
    .from(photos)
    .where(inArray(photos.recipeId, ids))
    .orderBy(desc(photos.isCover), asc(photos.position));
  const photoOf = new Map<number, string>();
  for (const p of shots) if (!photoOf.has(p.recipeId)) photoOf.set(p.recipeId, p.url);
  const ratings = rated.map((r) => ({ id: r.id, title: r.title, rating: r.rating!, date: r.date, thisWeek: r.weekId === week.id, period: periodOf(r.period), minutes: r.minutes, photoUrl: photoOf.get(r.recipeId) ?? null }));
  const titleOf = new Map(all.map((r) => [r.id, r.title]));
  const missed = all
    .filter((r) => r.status === "skipped" || r.status === "swapped")
    .map((r) => ({ id: r.id, date: r.date, period: periodOf(r.period), title: r.title, swappedFor: r.status === "swapped" ? (titleOf.get(r.swappedTo ?? -1) ?? "something else") : null }));
  const t = week.targets;
  const targets = [t.calories && `${t.calories} calories`, t.protein_g && `${t.protein_g} g protein`, t.fat_g && `${t.fat_g} g fat`, t.fiber_g && `${t.fiber_g} g fiber`].filter(Boolean).join(", ");
  const made = rows.map((r) => ({
    id: r.id,
    date: r.date,
    period: periodOf(r.period),
    title: r.title,
    minutes: r.minutes,
    rating: r.rating,
    note: r.note,
    photoUrl: photoOf.get(r.recipeId) ?? null,
  }));
  return { made, missed, targets, ratings };
}
