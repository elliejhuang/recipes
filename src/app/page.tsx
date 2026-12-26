import Link from "next/link";
import { MealDeck } from "@/components/deck";
import { TopBar } from "@/components/deck/top-bar";
import { PlanVoiceTab } from "@/components/voice/voice-link";
import { TodayView } from "@/components/today-view";
import { deckDone, deckPutBack, deckRestore, deckSkip, deckSwap, deckUndo, rateMeal, saveToWheel } from "@/lib/plan/actions";
import { scaleRecipe, unscaleRecipe } from "@/lib/actions";
import { getCookedMeal, getDeckData, getRotationRecipeIds } from "@/lib/plan/server";
import { listRecipes } from "@/lib/queries";

export const dynamic = "force-dynamic";

const DECK_ACTIONS = { done: deckDone, skip: deckSkip, swap: deckSwap, restore: deckRestore, putBack: deckPutBack, undo: deckUndo, scale: scaleRecipe, unscale: unscaleRecipe };
const COOKED_ACTIONS = { rate: rateMeal, saveToWheel };

/**
 * Home. Meal plan is the deck; ?view=recipes is the wheel, which hides
 * recipes tagged `meal plan` unless they've been saved to the Rotation list.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; cooked?: string }>;
}) {
  const { view, cooked } = await searchParams;

  if (view === "recipes") {
    const rotation = await getRotationRecipeIds();
    const recipes = (await listRecipes()).filter(
      (r) => r.mealPeriods.length && (!r.tags.includes("meal plan") || rotation.has(r.id)),
    );
    return (
      <>
        {/* Feedback r1: the h1 lives in the wheel view now ("Recipes for dinner"), so no title in the corner. */}
        {/* Feedback r1b: the "Add recipe" button moved onto the orbit as a + tile. */}
        <TodayView recipes={recipes} />
      </>
    );
  }

  const deck = await getDeckData();
  if (!deck) {
    return (
      <div className="mx-auto max-w-md">
        <TopBar title="Plan" action="import" />
        <PlanVoiceTab />
        <div className="mt-6 flex flex-col items-center rounded-[28px] border border-black/[0.06] px-6 py-12 text-center shadow-[0_8px_32px_rgba(0,0,0,0.08)]">
          <h2 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-ink">No week yet</h2>
          <p className="mt-2 max-w-[19rem] text-[15px] leading-6 text-secondary">
            Paste Claude&apos;s plan to see your meals.
          </p>
          <Link href="/plan/import" className="btn btn-primary mt-6">
            Plan next week
          </Link>
        </div>
      </div>
    );
  }

  const id = Number(cooked);
  const initialCooked = Number.isInteger(id) && id > 0 ? await getCookedMeal(id) : null;
  return (
    <MealDeck
      key={initialCooked?.mealId ?? "deck"}
      data={deck}
      actions={DECK_ACTIONS}
      cookedActions={COOKED_ACTIONS}
      initialCooked={initialCooked}
      importHref="/plan/import"
    />
  );
}
