import Link from "next/link";
import { mealLabel } from "@/lib/meal-periods";
import type { RecipeWithCover } from "@/lib/queries";
import { RecipeCardActions } from "./recipe-card-actions";

/**
 * Photo above, name below. Always this shape — the horizontal row that used to
 * appear on phones made the collection read as a list of text rather than a
 * wall of food.
 */
export function RecipeCard({
  recipe,
  showActions = false,
}: {
  recipe: RecipeWithCover;
  /** Edit/delete, shown over the photo — only where a list is the sole way
   *  to reach a recipe without opening it first. */
  showActions?: boolean;
}) {
  // A photo you took beats the one the source published.
  const imageUrl = recipe.coverPhotoUrl ?? recipe.imageUrl;
  const meta = [
    // One recipe is "a snack" — the plural is for the tab that holds them.
    recipe.mealPeriod === "snack" ? "Snack" : mealLabel(recipe.mealPeriod),
    recipe.calories != null ? `${Math.round(recipe.calories)} kcal` : null,
  ].filter(Boolean);

  return (
    <Link href={`/recipes/${recipe.id}`} className="group relative block">
      <div className="relative aspect-square overflow-hidden rounded-[20px] bg-placeholder">
        {imageUrl ? (
          // Recipe images come from arbitrary hosts, so next/image's remote
          // allowlist would need editing for every new site.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <span className="text-4xl font-bold text-faint">
              {recipe.title.slice(0, 1).toUpperCase()}
            </span>
          </div>
        )}
        {recipe.cookCount > 0 && (
          <span className="absolute top-2.5 left-2.5 rounded-full bg-ink/82 px-[9px] py-1 text-xs leading-[14px] font-bold text-white">
            {recipe.cookCount}×
          </span>
        )}
      </div>
      {showActions && <RecipeCardActions id={recipe.id} title={recipe.title} />}
      <div className="mt-2 px-0.5">
        <h2 className="text-base leading-5 font-bold">{recipe.title}</h2>
        {meta.length > 0 && (
          <p className="mt-0.5 text-[13px] leading-4 font-medium text-muted">{meta.join(" · ")}</p>
        )}
      </div>
    </Link>
  );
}

/** The wall itself, so every screen lays recipes out the same way. */
export function RecipeGrid({
  recipes,
  lead,
  showActions = false,
}: {
  recipes: RecipeWithCover[];
  /** Optional first tile — the Add tile on the recipes page. */
  lead?: React.ReactNode;
  showActions?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
      {lead}
      {recipes.map((recipe) => (
        <RecipeCard key={recipe.id} recipe={recipe} showActions={showActions} />
      ))}
    </div>
  );
}
