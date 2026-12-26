"use server";

import { revalidatePath } from "next/cache";
import { parseWeek } from "./format";
import { addMealAgain, importWeek, markDone, markSkipped, putBackMeal, rateMealRow, removeMealCopy, restoreMeal, saveMealToWheel, swapMeal, undoMeal } from "./server";

export type ImportResult = { ok: true; weekId: number } | { ok: false; errors: string[] };

/** Parses again on the server: the preview's verdict is never trusted as-is. */
export async function importWeekAction(raw: string): Promise<ImportResult> {
  const parsed = parseWeek(raw);
  if (!parsed.ok) return parsed;
  try {
    const weekId = await importWeek(parsed.week, raw);
    revalidatePath("/");
    revalidatePath("/groceries");
    return { ok: true, weekId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: [`Saving failed: ${message}`] };
  }
}

export async function deckDone(mealId: number) {
  await markDone(mealId);
  revalidatePath("/");
}

export async function deckSkip(mealId: number) {
  await markSkipped(mealId);
  revalidatePath("/");
}

export async function deckSwap(mealId: number, optionKey: string) {
  await swapMeal(mealId, optionKey);
  revalidatePath("/");
}

export async function deckUndo(mealId: number) {
  await undoMeal(mealId);
  revalidatePath("/");
}

export async function deckRestore(mealId: number, date: string) {
  await restoreMeal(mealId, date);
  revalidatePath("/");
}

export async function deckPutBack(mealId: number, place: { date: string; position: number }) {
  await putBackMeal(mealId, place);
  revalidatePath("/");
}

export async function deckAgain(mealId: number, date: string) {
  const id = await addMealAgain(mealId, date);
  revalidatePath("/");
  return id;
}

export async function deckUnagain(copyId: number) {
  await removeMealCopy(copyId);
  revalidatePath("/");
}

export async function rateMeal(mealId: number, rating: number | null, note: string) {
  await rateMealRow(mealId, rating, note);
  revalidatePath("/");
}

export async function saveToWheel(mealId: number) {
  await saveMealToWheel(mealId);
  revalidatePath("/");
}
