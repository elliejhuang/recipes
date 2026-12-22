"use server";

import { getLearnedFoods, getRecipe } from "@/lib/queries";
import { photosEnabled } from "@/lib/supabase";

/** Feedback r1: what the recipe bottom sheet needs, so it can open over the Recipes view without a page navigation. */
export async function loadRecipeForSheet(id: number) {
  const [recipe, learnedFoods] = await Promise.all([getRecipe(id), getLearnedFoods()]);
  if (!recipe) return null;
  return { recipe, learnedFoods, uploadsEnabled: photosEnabled() };
}
