"use server";

import { revalidatePath } from "next/cache";
import { parseWeek } from "./format";
import { importWeek, markDone, markSkipped, swapMeal, undoMeal } from "./server";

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
