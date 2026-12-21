"use server";

import { revalidatePath } from "next/cache";
import { parseWeek } from "./format";
import { inputsSchema } from "./inputs";
import { savePlanInputs, importWeek, markDone, markSkipped, rateMealRow, saveMealToWheel, swapMeal, undoMeal } from "./server";

export type ImportResult = { ok: true; weekId: number } | { ok: false; errors: string[] };

/** Parses again on the server: the preview's verdict is never trusted as-is. */
export async function importWeekAction(raw: string): Promise<ImportResult> {
  const parsed = parseWeek(raw);
  if (!parsed.ok) return parsed;
  try {
    const weekId = await importWeek(parsed.week, raw);
    revalidatePath("/");
    revalidatePath("/groceries");
    revalidatePath("/plan/import");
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

export async function rateMeal(mealId: number, rating: number, note: string) {
  await rateMealRow(mealId, rating, note);
  revalidatePath("/");
}

export async function saveToWheel(mealId: number) {
  await saveMealToWheel(mealId);
  revalidatePath("/");
}

/** The inputs form: blank fields clear a value, the rest are checked like the importer checks them. */
export async function savePlanInputsAction(values: unknown): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const parsed = inputsSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(" → ") || "inputs"}: ${i.message}`) };
  }
  await savePlanInputs(parsed.data);
  revalidatePath("/plan/import");
  return { ok: true };
}
