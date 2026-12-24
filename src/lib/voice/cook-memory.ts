import type { CookIngredient } from "@/lib/cook/types";

/** Where she was in a recipe, kept on this device for a few hours, so leaving voice mode loses nothing. */
export type CookMemory = { at: number; step: number; timerEnd: number | null; title: string; scale?: number; ingredients: CookIngredient[] };

const KEEP_MS = 4 * 60 * 60 * 1000;
/** A finished timer can still ring for this long, however long ago it was set. */
const RING_MS = 30 * 60 * 1000;
const key = (mealId: number) => `recipe-box:cook@1:${mealId}`;

export function loadCook(mealId: number): CookMemory | null {
  try {
    const m = JSON.parse(localStorage.getItem(key(mealId)) ?? "null") as CookMemory | null;
    if (!m || typeof m.at !== "number" || Date.now() > Math.max(m.at + KEEP_MS, (m.timerEnd ?? 0) + RING_MS) || !Array.isArray(m.ingredients)) return null;
    return m;
  } catch {
    return null;
  }
}

export function saveCook(mealId: number, m: Omit<CookMemory, "at">) {
  try {
    localStorage.setItem(key(mealId), JSON.stringify({ ...m, at: Date.now() }));
  } catch {
    /* Storage full or off: it just won't be remembered. */
  }
}

export type FinishedTimer = { mealId: number; title: string };

/** A timer that ran out in the last half hour and hasn't been dismissed. */
export function finishedTimer(): FinishedTimer | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const id = localStorage.key(i)?.match(/^recipe-box:cook@1:(\d+)$/)?.[1];
      if (id === undefined) continue;
      const m = loadCook(Number(id));
      const late = m?.timerEnd ? Date.now() - m.timerEnd : -1;
      if (m && late >= 0 && late < RING_MS) return { mealId: Number(id), title: m.title ?? "" };
    }
  } catch {
    /* No storage, no timer. */
  }
  return null;
}

export function endTimer(mealId: number) {
  const m = loadCook(mealId);
  if (m) saveCook(mealId, { ...m, timerEnd: null });
}

export function forgetCook(mealId: number) {
  try {
    localStorage.removeItem(key(mealId));
  } catch {
    /* Nothing to forget. */
  }
}
