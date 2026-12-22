"use server";

import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { planMeals } from "@/db/schema";
import { PLAN_PERIODS, type PlanPeriod } from "./types";
import { getCurrentWeek } from "./server";
import type { MadeMeal } from "./checkin";

/** Last week's check-in input: the meals marked made on the newest imported week, with the rating she gave. */
export async function madeMealsAction(): Promise<MadeMeal[]> {
  const week = await getCurrentWeek();
  if (!week) return [];
  const rows = await db
    .select()
    .from(planMeals)
    .where(and(eq(planMeals.weekId, week.id), eq(planMeals.status, "done")))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    period: (PLAN_PERIODS as readonly string[]).includes(r.period) ? (r.period as PlanPeriod) : "dinner",
    title: r.title,
    minutes: r.minutes,
    rating: r.rating,
  }));
}
