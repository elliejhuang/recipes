import Link from "next/link";
import { clsx } from "clsx";
import { MealDeck } from "@/components/deck";
import { TodayView } from "@/components/today-view";
import { deckDone, deckSkip, deckSwap, deckUndo } from "@/lib/plan/actions";
import { getDeckData } from "@/lib/plan/server";
import { listRecipes } from "@/lib/queries";

export const dynamic = "force-dynamic";

const DECK_ACTIONS = { done: deckDone, skip: deckSkip, swap: deckSwap, undo: deckUndo };

const pill = "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold";

/**
 * Home. With a week imported from Claude it's the meal deck, the next meal on
 * top. Without one, or with ?view=recipes, it's the recipe wheel as before.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const deck = await getDeckData();
  const showDeck = deck !== null && view !== "recipes";

  const bar = (
    <nav aria-label="Home views" className="mx-auto mb-4 flex max-w-md items-center gap-1.5">
      {deck && (
        <>
          <Link href="/" className={clsx(pill, showDeck ? "bg-ink text-white" : "bg-stone text-secondary")}>
            This week
          </Link>
          <Link href="/?view=recipes" className={clsx(pill, !showDeck ? "bg-ink text-white" : "bg-stone text-secondary")}>
            Recipes
          </Link>
        </>
      )}
      <span className="flex-1" />
      <Link href="/plan/import" className={clsx(pill, "bg-stone text-secondary")}>
        Import week
      </Link>
      {/* Temporary: the home-screen app has no address bar. Cook mode replaces this. */}
      <Link href="/voice-test" className={clsx(pill, "bg-stone text-secondary")}>
        Voice test
      </Link>
    </nav>
  );

  if (showDeck) {
    return (
      <>
        {bar}
        <MealDeck data={deck} actions={DECK_ACTIONS} importHref="/plan/import" />
      </>
    );
  }

  const recipes = (await listRecipes()).filter((r) => r.mealPeriods.length);
  return (
    <>
      {bar}
      <TodayView recipes={recipes} />
    </>
  );
}
