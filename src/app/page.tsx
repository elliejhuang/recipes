import { TodayView } from "@/components/today-view";
import { listRecipes } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * Today: a dial of meals for whatever's next. Which meal is "next" depends on
 * the viewer's clock, so that choice is made in the browser — the server sends
 * every recipe that has a meal.
 */
export default async function TodayPage() {
  const recipes = (await listRecipes()).filter((r) => r.mealPeriods.length);
  return <TodayView recipes={recipes} />;
}
