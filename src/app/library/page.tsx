import Link from "next/link";
import { clsx } from "clsx";
import { LibrarySearch } from "@/components/library-search";
import { AddRecipeButton } from "@/components/add-recipe-button";
import { RecipeGrid } from "@/components/recipe-card";
import { MEAL_PERIODS, isMealPeriod } from "@/lib/meal-periods";
import { listRecipes } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; meal?: string }>;
}) {
  const params = await searchParams;
  const search = params.q ?? "";
  const meal = isMealPeriod(params.meal) ? params.meal : undefined;
  const recipes = await listRecipes({ search, meal });

  const href = (m?: string) => {
    const p = new URLSearchParams();
    if (m) p.set("meal", m);
    if (search) p.set("q", search);
    return p.toString() ? `/library?${p}` : "/library";
  };

  return (
    <div>
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-[34px] leading-10 font-bold tracking-[-0.03em]">Library</h1>
        <div className="flex gap-2">
          <LibrarySearch initial={search} meal={meal} />
          <AddRecipeButton />
        </div>
      </header>

      <nav aria-label="Filter" className="-mx-5 mb-5 flex gap-2 overflow-x-auto px-5 pb-1">
        <Link href={href()} className={clsx("chip", !meal && "chip-on")}>
          All
        </Link>
        {MEAL_PERIODS.map(({ key, label }) => (
          <Link key={key} href={href(key)} className={clsx("chip", meal === key && "chip-on")}>
            {label}
          </Link>
        ))}
        <Link href="/lists" className="chip text-muted">
          Lists
        </Link>
      </nav>

      {recipes.length === 0 ? (
        <p className="mt-16 text-center text-sm text-muted">
          {search ? "Nothing matches that." : "Nothing here yet."}
        </p>
      ) : (
        <RecipeGrid recipes={recipes} />
      )}
    </div>
  );
}
