"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { clsx } from "clsx";
import {
  addOption,
  logCook,
  selectOption,
  undoLastCook,
  updateRecipeField,
} from "@/lib/actions";
import { mealLabel, sinceLabel } from "@/lib/meal-periods";
import { groupSlots, type DraftSlot } from "@/lib/slots";
import type { Ingredient } from "@/db/schema";
import { estimateMacros, type LearnedFoods, type MacroOverride } from "@/lib/nutrition";
import { parseIngredientLine, splitAmount } from "@/lib/parse-ingredient";
import type { FullRecipe } from "@/lib/queries";
import { RecipeEditor } from "./recipe-editor";
import { RecipeImage } from "./recipe-image";
import { CaloriesSheet } from "./calories-sheet";

/**
 * The recipe: photo, name, the formula as slots of pills (tap one to switch),
 * how you make it, and Made it. Edit swaps the page for the same editor that
 * adds a recipe.
 */
export function RecipeView({
  recipe,
  uploadsEnabled,
  startEditing = false,
  learnedFoods,
}: {
  recipe: FullRecipe;
  uploadsEnabled: boolean;
  startEditing?: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(startEditing);
  const [showCalories, setShowCalories] = useState(false);

  // Picking a different option shows instantly; the server catches up.
  const [ingredientsNow, pickOptimistic] = useOptimistic(
    recipe.ingredients,
    (rows: Ingredient[], picked: Ingredient) =>
      rows.map((row) =>
        row.slot === picked.slot ? { ...row, selected: row.id === picked.id } : row,
      ),
  );
  const [, startPick] = useTransition();
  const pick = (option: Ingredient) =>
    startPick(async () => {
      pickOptimistic(option);
      await selectOption(option.id, recipe.id);
    });

  // An imported total is authoritative; an estimated one follows the options
  // chosen right now, so switching salmon for tofu moves the number at once.
  const isEstimated = recipe.calories === null || recipe.nutritionSource === "estimated";
  const live = useMemo(
    () =>
      estimateMacros(
        ingredientsNow
          .filter((i) => i.selected)
          .map((ing) => ({
            ...parseIngredientLine(ing.raw),
            override:
              ing.caloriesOverride != null
                ? ({
                    calories: ing.caloriesOverride,
                    proteinG: ing.proteinOverride,
                    carbsG: ing.carbsOverride,
                    fatG: ing.fatOverride,
                    fiberG: ing.fiberOverride,
                    sugarG: ing.sugarOverride,
                  } satisfies MacroOverride)
                : null,
          })),
        recipe.servings,
        learnedFoods,
      ).perServing,
    [ingredientsNow, recipe.servings, learnedFoods],
  );
  const calories = isEstimated ? live.calories : recipe.calories;
  const proteinG = isEstimated ? live.proteinG : recipe.proteinG;

  const cover = recipe.photos.find((p) => p.isCover) ?? recipe.photos[0];
  const heroUrl = cover?.url ?? recipe.imageUrl;

  const closeEditor = () => {
    router.replace(`/recipes/${recipe.id}`, { scroll: false });
    setEditing(false);
  };

  if (editing) {
    return (
      <RecipeEditor
        mode="edit"
        recipeId={recipe.id}
        coverUrl={cover?.url ?? null}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
        initial={{
          title: recipe.title,
          imageUrl: recipe.imageUrl,
          sourceUrl: recipe.sourceUrl,
          sourceName: recipe.sourceName,
          servings: recipe.servings,
          prepMinutes: recipe.prepMinutes,
          cookMinutes: recipe.cookMinutes,
          tags: recipe.tags,
          method: recipe.method,
          notes: recipe.notes,
          nutrition: {
            calories: recipe.calories,
            proteinG: recipe.proteinG,
            carbsG: recipe.carbsG,
            fatG: recipe.fatG,
            fiberG: recipe.fiberG,
            sugarG: recipe.sugarG,
            sodiumMg: recipe.sodiumMg,
          },
          nutritionSource: recipe.nutritionSource,
          mealPeriod: recipe.mealPeriod,
          slots: toDraft(ingredientsNow),
        }}
        onClose={closeEditor}
        onSaved={() => {
          closeEditor();
          router.refresh();
        }}
      />
    );
  }

  const subtitle =
    [mealLabel(recipe.mealPeriod), recipe.cookCount > 0 ? `made ${recipe.cookCount}×` : null]
      .filter(Boolean)
      .join(" · ") || "Not made yet";

  return (
    <article>
      {/* Pinned once you scroll, so back and Edit stay in reach. */}
      <div className="no-print sticky top-0 z-20 -mx-5 -mt-[calc(1.25rem+env(safe-area-inset-top))] flex items-center justify-between bg-white/90 px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-3.5 backdrop-blur sm:-mt-8">
        <button
          onClick={() => router.push("/")}
          aria-label="Back"
          className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-stone"
        >
          <ArrowLeft size={18} strokeWidth={2.4} />
        </button>
        <button
          onClick={() => setEditing(true)}
          className="rounded-full bg-stone px-4 py-2.5 text-sm leading-[18px] font-bold"
        >
          Edit
        </button>
      </div>

      {heroUrl && (
        <div className="relative h-[200px] w-full overflow-hidden rounded-3xl bg-placeholder sm:h-[320px]">
          <RecipeImage src={heroUrl} sizes="(max-width: 640px) 100vw, 640px" eager />
        </div>
      )}

      <header className="flex flex-col gap-1 pt-[22px] pb-1">
        <h1 className="text-[34px] leading-10 font-bold tracking-[-0.03em] text-balance">
          {recipe.title}
        </h1>
        <p className="text-sm leading-[18px] font-semibold text-[#555]">{subtitle}</p>
      </header>

      <FormulaSlots recipeId={recipe.id} ingredients={ingredientsNow} onPick={pick} />

      <MethodBlock key={recipe.method ?? ""} recipeId={recipe.id} value={recipe.method ?? ""} />

      <MadeItBar
        recipeId={recipe.id}
        calories={calories}
        proteinG={proteinG}
        madeToday={sinceLabel(recipe.lastCookedAt) === "today"}
        onOpenCalories={() => setShowCalories(true)}
      />

      {showCalories && (
        <CaloriesSheet
          recipeId={recipe.id}
          ingredients={recipe.ingredients}
          servings={recipe.servings}
          learnedFoods={learnedFoods}
          total={calories}
          source={
            isEstimated ? "ingredients" : recipe.nutritionSource === "manual" ? "manual" : "site"
          }
          onClose={() => setShowCalories(false)}
        />
      )}
    </article>
  );
}

function toDraft(rows: Ingredient[]): DraftSlot[] {
  return groupSlots(rows).map((slot) => ({
    name: slot.name,
    options: slot.options.map((o) => ({ line: o.raw, selected: o.selected })),
  }));
}

/**
 * The formula, live: each slot's options as pills, the chosen one filled. Tap
 * another to switch (the calories follow), or the dashed + to add one.
 */
function FormulaSlots({
  recipeId,
  ingredients,
  onPick,
}: {
  recipeId: number;
  ingredients: Ingredient[];
  onPick: (option: Ingredient) => void;
}) {
  const slots = groupSlots(ingredients);
  if (!slots.length) return null;

  return (
    <section aria-label="Formula" className="flex flex-col gap-4 pt-[18px]">
      {slots.map((slot) => (
        <div key={slot.name} className="flex flex-col gap-2">
          <h2 className="eyebrow leading-4">{slot.name}</h2>
          <div className="flex flex-wrap gap-2">
            {slot.options.map((option) => (
              <button
                key={option.id}
                onClick={() => !option.selected && onPick(option)}
                aria-pressed={option.selected}
                title={option.raw}
                className={clsx(
                  "max-w-full truncate rounded-full border-[1.5px] px-3.5 py-2 text-[15px] leading-[18px] transition-colors",
                  option.selected
                    ? "border-ink bg-ink font-bold text-white"
                    : "border-[#e4e0d8] font-medium hover:border-faint",
                )}
              >
                <OptionLabel raw={option.raw} name={option.name} />
              </button>
            ))}
            <AddOptionPill recipeId={recipeId} slot={slot.options[0].slot ?? slot.name} />
          </div>
        </div>
      ))}
    </section>
  );
}

/** The amount, faded, then the food — "½ cup  quinoa" — or just the food. */
function OptionLabel({ raw, name }: { raw: string; name: string | null }) {
  const { amount, rest } = splitAmount(raw);
  return (
    <>
      {amount && <span className="mr-1 font-medium opacity-60">{amount}</span>}
      {amount ? rest : (name ?? raw)}
    </>
  );
}

function AddOptionPill({ recipeId, slot }: { recipeId: number; slot: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = () => {
    const line = value.trim();
    if (!line) return setOpen(false);
    startTransition(async () => {
      await addOption(recipeId, slot, line);
      setValue("");
      setOpen(false);
    });
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label={`Add an option to ${slot}`}
        className="rounded-full border-[1.5px] border-dashed border-[#c9c3b8] px-3.5 py-2 text-[15px] leading-[18px] font-semibold text-[#a8a39a] hover:border-muted hover:text-muted"
      >
        +
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex items-center gap-1.5"
    >
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder="120 g salmon"
        disabled={pending}
        className="w-44 rounded-full border-[1.5px] border-ink bg-white px-3.5 py-2 text-[15px] leading-[18px] font-medium outline-none"
      />
      {pending && <Loader2 size={15} className="animate-spin text-muted" />}
    </form>
  );
}

/** Plain text, as written. Tap it to edit in place; it saves when you leave it. */
function MethodBlock({ recipeId, value }: { recipeId: number; value: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const [, startTransition] = useTransition();

  const done = () => {
    setEditing(false);
    if (text.trim() !== value.trim()) {
      startTransition(() => updateRecipeField(recipeId, "method", text));
    }
  };

  return (
    <section className="flex flex-col gap-2 pt-[26px]">
      <h2 className="eyebrow leading-4">How &amp; notes</h2>
      {editing ? (
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={done}
          rows={Math.max(3, text.split("\n").length + 1)}
          placeholder="Cook the protein, warm the veg, pile it on rice."
          className="w-full resize-none bg-transparent text-base leading-[23px] font-medium outline-none placeholder:text-faint"
        />
      ) : (
        <button
          onClick={() => setEditing(true)}
          className="text-left text-base leading-[23px] font-medium whitespace-pre-line"
        >
          {text.trim() ? text.trim() : <span className="text-faint">Tap to write how you make it.</span>}
        </button>
      )}
    </section>
  );
}

/** Calories on the left, Made it on the right — the end of the recipe. */
function MadeItBar({
  recipeId,
  calories,
  proteinG,
  madeToday,
  onOpenCalories,
}: {
  recipeId: number;
  calories: number | null;
  proteinG: number | null;
  madeToday: boolean;
  onOpenCalories: () => void;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="no-print flex items-center justify-between gap-4 pt-[26px] pb-10">
      {/* Tap the number to see, and fix, what it's made of. */}
      <button onClick={onOpenCalories} className="text-left" aria-label="Calories by ingredient">
        {calories != null ? (
          <>
            <p className="text-[26px] leading-7 font-bold tabular-nums">{Math.round(calories)}</p>
            <p className="text-xs leading-[14px] font-semibold text-[#555]">
              kcal{proteinG != null && ` · ${Math.round(proteinG)} g protein`}
            </p>
          </>
        ) : (
          <p className="text-sm leading-[18px] font-semibold text-faint">Add calories</p>
        )}
      </button>
      <button
        onClick={() =>
          startTransition(() => (madeToday ? undoLastCook(recipeId) : logCook(recipeId)))
        }
        disabled={pending}
        className={clsx(
          "flex items-center gap-1.5 rounded-full px-6 py-3.5 text-[17px] leading-5 font-bold transition-colors",
          madeToday
            ? "border-[1.5px] border-rule bg-white text-ink"
            : "bg-ink text-white shadow-[0_6px_18px_rgba(28,27,25,0.18)]",
          pending && "opacity-60",
        )}
      >
        {madeToday ? "Made today" : "Made it"}
        {pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={17} strokeWidth={3} />}
      </button>
    </div>
  );
}
