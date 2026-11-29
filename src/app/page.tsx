import { TodayView } from "@/components/today-view";
import { getIngredientNames, listRecipes } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * Today: a deck of cards for whatever meal is next, and the rest of your
 * rotation underneath. Which meal is "next" depends on the viewer's clock, so
 * that choice is made in the browser — the server sends every sorted recipe.
 */
export default async function TodayPage() {
  const recipes = (await listRecipes()).filter((r) => r.mealPeriod);
  const ingredientNames = await getIngredientNames(recipes.map((r) => r.id));

  return <TodayView recipes={recipes} ingredientNames={ingredientNames} />;
}
