import Link from "next/link";
import { clsx } from "clsx";
import { LibrarySearch } from "@/components/library-search";
import { RecipeImage } from "@/components/recipe-image";
import { MEAL_PERIODS, isMealPeriod, mealsLabel } from "@/lib/meal-periods";
import { listRecipes, type RecipeWithCover } from "@/lib/queries";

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
    <div className="mx-auto max-w-md">
      <header className="mb-[18px] flex items-center justify-between gap-3">
        <h1 className="text-[34px] leading-10 font-bold tracking-[-0.022em]">Library</h1>
        <LibrarySearch initial={search} meal={meal} />
      </header>

      <nav aria-label="Filter" className="-mx-5 mb-3 flex gap-2 overflow-x-auto px-5">
        <Link href={href()} className={clsx("chip", !meal && "chip-on")}>
          All
        </Link>
        {MEAL_PERIODS.map(({ key, label }) => (
          <Link key={key} href={href(key)} className={clsx("chip", meal === key && "chip-on")}>
            {label}
          </Link>
        ))}
      </nav>

      {recipes.length === 0 ? (
        <p className="mt-16 text-center text-sm text-muted">
          {search ? "Nothing matches that." : "Nothing here yet."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {recipes.map((recipe) => (
            <LibraryRow key={recipe.id} recipe={recipe} showMeal={!meal} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Photo, name, and calories — the meal too, when the list isn't filtered to one. */
function LibraryRow({ recipe, showMeal }: { recipe: RecipeWithCover; showMeal: boolean }) {
  const image = recipe.coverPhotoUrl ?? recipe.imageUrl;
  const meta = [
    showMeal ? mealsLabel(recipe.mealPeriods) || null : null,
    recipe.calories != null ? `${Math.round(recipe.calories)} kcal` : null,
  ].filter(Boolean);

  return (
    <li>
      <Link
        href={`/recipes/${recipe.id}`}
        className="flex items-center gap-3 rounded-[18px] bg-card p-2.5 transition-colors hover:bg-pill"
      >
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-placeholder">
          {image ? (
            <RecipeImage
              src={image}
              sizes="96px"
              crop={{ x: recipe.photoFocusX, y: recipe.photoFocusY, zoom: recipe.photoZoom }}
            />
          ) : (
            <span className="flex h-full items-center justify-center text-lg font-semibold text-faint">
              {recipe.title.slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-base leading-5 font-semibold">{recipe.title}</p>
          {meta.length > 0 && (
            <p className="text-[13px] leading-4 font-medium text-secondary">{meta.join(" · ")}</p>
          )}
        </div>
      </Link>
    </li>
  );
}
