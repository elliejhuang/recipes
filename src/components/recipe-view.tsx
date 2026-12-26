"use client";

import { useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, Loader2, Minus, Plus } from "lucide-react";
import { clsx } from "clsx";
import { addOption, setServings, toggleOption, updateRecipeField } from "@/lib/actions";
import { mealsLabel, mealsList } from "@/lib/meal-periods";
import { singleFlight } from "@/lib/once";
import { groupSlots, type DraftSlot } from "@/lib/slots";
import type { Ingredient } from "@/db/schema";
import { estimateMacros, type LearnedFoods, type MacroOverride } from "@/lib/nutrition";
import { parseIngredientLine, shortenAmount, splitAmount } from "@/lib/parse-ingredient";
import { plateFor } from "@/lib/plates";
import type { FullRecipe } from "@/lib/queries";
import { RecipeEditor } from "./recipe-editor";
import { Plate } from "./plate";
import { RecipeImage } from "./recipe-image";
import { CaloriesSheet } from "./calories-sheet";

/**
 * The recipe: photo, name, the ingredients (any with swaps show them as pills
 * to switch between), how you make it, and its calories. Edit swaps the page
 * for the same editor that adds a recipe.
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
  // Shown at once; saved behind the scenes. Server actions run in order, so
  // the last tap is the one that sticks.
  const [servings, setServingsNow] = useState(recipe.servings);
  const [, startServings] = useTransition();
  const changeServings = (n: number) => {
    const next = Math.min(99, Math.max(1, n));
    if (next === servings) return;
    setServingsNow(next);
    startServings(() => setServings(recipe.id, next));
  };

  // Adding or dropping an option shows instantly; the server catches up.
  const [ingredientsNow, toggleOptimistic] = useOptimistic(
    recipe.ingredients,
    (rows: Ingredient[], tapped: Ingredient) =>
      rows.map((row) => (row.id === tapped.id ? { ...row, selected: !row.selected } : row)),
  );
  const [, startPick] = useTransition();
  const pick = (option: Ingredient) =>
    startPick(async () => {
      toggleOptimistic(option);
      await toggleOption(option.id, recipe.id);
    });

  const { isEstimated, calories, proteinG, fatG } = useMacros(recipe, ingredientsNow, servings, learnedFoods);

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
          servings,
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
          mealPeriods: recipe.mealPeriods,
          photoCrop: { x: recipe.photoFocusX, y: recipe.photoFocusY, zoom: recipe.photoZoom },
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

  const subtitle = mealsLabel(recipe.mealPeriods);

  return (
    <article>
      <div className="no-print sticky top-0 z-20 -mx-5 -mt-[calc(1.25rem+env(safe-area-inset-top))] flex items-center justify-between bg-white/72 px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 backdrop-blur-xl backdrop-saturate-[1.8] material sm:-mt-8">
        <button
          onClick={() => router.push("/")}
          aria-label="Back"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-stone"
        >
          <ChevronLeft size={20} strokeWidth={1.75} />
        </button>
        <button
          onClick={() => setEditing(true)}
          className="inline-flex min-h-11 items-center rounded-btn bg-stone px-5 text-sm leading-[18px] font-semibold"
        >
          Edit
        </button>
      </div>

      {heroUrl && (
        <div className="meal-photo relative isolate mx-auto size-[208px] overflow-hidden sm:size-[260px]">
          <Plate name={plateFor(recipe)}>
            <RecipeImage
              src={heroUrl}
              sizes="390px"
              eager
              crop={{ x: recipe.photoFocusX, y: recipe.photoFocusY, zoom: recipe.photoZoom }}
            />
          </Plate>
        </div>
      )}

      <header className="flex flex-col gap-2 pt-6">
        <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-balance">
          {recipe.title}
        </h1>
        {subtitle && (
          <>
            <p className="hidden text-sm leading-[18px] font-semibold text-secondary sm:block">
              {subtitle}
            </p>
            <div className="flex flex-wrap gap-1.5 sm:hidden">
              {mealsList(recipe.mealPeriods).map((label) => (
                <span
                  key={label}
                  className="rounded-full bg-stone px-2.5 py-1 text-xs leading-4 font-semibold text-secondary"
                >
                  {label}
                </span>
              ))}
            </div>
          </>
        )}
      </header>

      <Ingredients recipeId={recipe.id} ingredients={ingredientsNow} onPick={pick} />

      <MethodBlock key={recipe.method ?? ""} recipeId={recipe.id} value={recipe.method ?? ""} />

      {/* Phone-only note: this becomes a bottom sheet, pinned under the
          content instead of just trailing off at the end of the scroll —
          the spacer below reserves the room it takes up once it's fixed. */}
      <div className="no-print fixed inset-x-0 bottom-0 z-20 flex items-end justify-between gap-4 border-t border-rule bg-white/90 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.06)] backdrop-blur-xl backdrop-saturate-[1.8] sm:static sm:inset-auto sm:border-0 sm:bg-transparent sm:px-0 sm:pt-6 sm:pb-10 sm:shadow-none sm:backdrop-blur-none sm:backdrop-saturate-100">
        <CaloriesLine
          calories={calories}
          proteinG={proteinG}
          fatG={fatG}
          onOpen={() => setShowCalories(true)}
        />
        <ServingsStepper value={servings} onChange={changeServings} />
      </div>
      <div aria-hidden className="h-28 sm:hidden" />

      {showCalories && (
        <CaloriesSheet
          recipeId={recipe.id}
          ingredients={recipe.ingredients}
          servings={servings}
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

/** Per-serving numbers for the options chosen right now. */
export function useMacros(recipe: FullRecipe, rows: Ingredient[], servings: number, learnedFoods: LearnedFoods) {
  // An imported total is authoritative; an estimated one follows the options
  // chosen right now, so switching salmon for tofu moves the number at once.
  const isEstimated = recipe.calories === null || recipe.nutritionSource === "estimated";
  const live = useMemo(
    () =>
      estimateMacros(
        rows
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
        servings,
        learnedFoods,
      ).perServing,
    [rows, servings, learnedFoods],
  );
  // A fixed total is per serving of the saved count: re-split it for the new one.
  const resplit = (v: number | null) => (v == null ? null : (v * recipe.servings) / servings);
  return {
    isEstimated,
    calories: isEstimated ? live.calories : resplit(recipe.calories),
    proteinG: isEstimated ? live.proteinG : resplit(recipe.proteinG),
    fatG: isEstimated ? live.fatG : resplit(recipe.fatG),
  };
}

/** "491 kcal · 44 g protein · 1 g fat", per serving, for the choices made right now. */
export function MacroLine({ recipe, rows, servings, learnedFoods }: { recipe: FullRecipe; rows: Ingredient[]; servings: number; learnedFoods: LearnedFoods }) {
  const { calories, proteinG, fatG } = useMacros(recipe, rows, servings, learnedFoods);
  const line = [
    calories != null && `${Math.round(calories)} kcal`,
    proteinG != null && `${Math.round(proteinG)} g protein`,
    fatG != null && `${Math.round(fatG)} g fat`,
  ].filter(Boolean);
  return <>{line.join(" \u00b7 ") || "Add calories"}</>;
}

function toDraft(rows: Ingredient[]): DraftSlot[] {
  return groupSlots(rows).map((slot) => ({
    name: slot.name,
    options: slot.options.map((o) => ({ line: o.raw, selected: o.selected })),
  }));
}

/**
 * The ingredients, live. A plain one is a line, amount first; tap it to leave
 * it out (and again to put it back). One with swaps shows them all as pills,
 * the chosen ones filled — tap to add one or take it out, any
 * number or none, and the calories follow. The dashed + adds another swap.
 */
function Ingredients({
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
    <section aria-label="Ingredients" className="flex flex-col gap-2 pt-6">
      <h2 className="eyebrow leading-4">Ingredients</h2>
      <ul className="flex flex-col">
        {slots.map((slot) => {
          if (slot.options.length > 1) {
            return (
              <li key={slot.name} className="border-b border-rule py-3 last:border-b-0">
                <div className="flex flex-wrap gap-2">
                  {slot.options.map((option) => (
                    <button
                      key={option.id}
                      onClick={() => onPick(option)}
                      aria-pressed={option.selected}
                      title={option.raw}
                      className={clsx(
                        "inline-flex min-h-11 max-w-full items-center rounded-btn border-[1.5px] px-4 py-2 text-[15px] leading-[18px] transition-colors",
                        option.selected
                          ? "border-fig bg-fig font-semibold text-white"
                          : "border-rule font-medium hover:border-faint",
                      )}
                    >
                      <span className="min-w-0 truncate">
                        <OptionLabel raw={option.raw} name={option.name} />
                      </span>
                    </button>
                  ))}
                  <AddOptionPill recipeId={recipeId} slot={slot.options[0].slot ?? slot.name} />
                </div>
              </li>
            );
          }

          const [line] = slot.options;
          const { amount, rest } = splitAmount(line.raw);
          return (
            <li key={slot.name} className="border-b border-rule last:border-b-0">
              <button
                onClick={() => onPick(line)}
                aria-pressed={line.selected}
                title={line.selected ? "Tap to leave it out" : "Left out — tap to put it back"}
                className={clsx(
                  "flex min-h-11 w-full items-baseline gap-3 py-3 text-left text-base leading-5 transition-opacity",
                  !line.selected && "opacity-45",
                )}
              >
                {amount && (
                  <span className="shrink-0 font-medium whitespace-nowrap text-secondary tabular-nums">
                    <span className="sm:hidden">{shortenAmount(amount)}</span>
                    <span className="hidden sm:inline">{amount}</span>
                  </span>
                )}
                <span className={clsx("font-semibold", !line.selected && "line-through")}>
                  {amount ? rest : (line.name ?? line.raw)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The amount, faded, then the food — "½ cup  quinoa" — or just the food. */
function OptionLabel({ raw, name }: { raw: string; name: string | null }) {
  const { amount, rest } = splitAmount(raw);
  return (
    <>
      {amount && <span className="mr-1 font-medium opacity-70">{amount}</span>}
      {amount ? rest : (name ?? raw)}
    </>
  );
}

function AddOptionPill({ recipeId, slot }: { recipeId: number; slot: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  // Enter submits, then the field disables itself and blurs — which would
  // submit again and add the option twice.
  const flight = useRef(singleFlight());

  const submit = () => {
    const line = value.trim();
    if (!line) return setOpen(false);
    void flight.current(async () => {
      setPending(true);
      try {
        await addOption(recipeId, slot, line);
        setValue("");
        setOpen(false);
      } finally {
        setPending(false);
      }
    });
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        aria-label={`Add an option to ${slot}`}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-btn border-[1.5px] border-dashed border-strong px-4 py-2 text-[15px] leading-[18px] font-semibold text-secondary hover:border-muted hover:text-ink"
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
        // Plain inline text while it's being typed — a pill shape is what it
        // becomes once it's saved, not what it looks like while it's still
        // being written.
        className="w-44 bg-transparent py-2 text-[15px] leading-[18px] font-medium text-ink outline-none placeholder:text-faint"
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
    <section className="flex flex-col gap-2 pt-6">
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

/** The calories, at the end of the recipe — tap to see what they're made of. */
function CaloriesLine({
  calories,
  proteinG,
  fatG,
  onOpen,
}: {
  calories: number | null;
  proteinG: number | null;
  fatG: number | null;
  onOpen: () => void;
}) {
  const macroLine = [
    proteinG != null && `${Math.round(proteinG)} g protein`,
    fatG != null && `${Math.round(fatG)} g fat`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div>
      <button onClick={onOpen} className="min-h-11 text-left" aria-label="Calories by ingredient">
        {calories != null ? (
          <>
            {/* Phone: kcal rides the same line as the number, and fat joins
                protein below. */}
            <div className="sm:hidden">
              <p className="flex items-baseline gap-1">
                <span className="text-[26px] leading-7 font-bold tabular-nums">
                  {Math.round(calories)}
                </span>
                <span className="text-xs leading-[14px] font-semibold text-secondary">kcal</span>
              </p>
              {macroLine && (
                <p className="text-xs leading-[14px] font-semibold text-secondary">{macroLine}</p>
              )}
            </div>
            <div className="hidden sm:block">
              <p className="text-[26px] leading-7 font-bold tabular-nums">{Math.round(calories)}</p>
              <p className="text-xs leading-[14px] font-semibold text-secondary">
                kcal{proteinG != null && ` · ${Math.round(proteinG)} g protein`}
              </p>
            </div>
          </>
        ) : (
          <p className="text-sm leading-[18px] font-semibold text-faint">Add calories</p>
        )}
      </button>
    </div>
  );
}

/** How many servings it makes — the calories above are one of them. */
function ServingsStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center rounded-btn bg-stone" role="group" aria-label="Servings">
      <button
        onClick={() => onChange(value - 1)}
        disabled={value <= 1}
        aria-label="Fewer servings"
        className="group flex size-11 items-center justify-center rounded-full disabled:opacity-35"
      >
        <span className="flex size-9 items-center justify-center rounded-full bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.08)]">
          <Minus size={16} strokeWidth={2.4} />
        </span>
      </button>
      <span aria-live="polite" className="min-w-[5.5rem] text-center text-sm leading-[18px] font-semibold tabular-nums">
        {value === 1 ? "1 serving" : `${value} servings`}
      </span>
      <button
        onClick={() => onChange(value + 1)}
        disabled={value >= 99}
        aria-label="More servings"
        className="group flex size-11 items-center justify-center rounded-full disabled:opacity-35"
      >
        <span className="flex size-9 items-center justify-center rounded-full bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.08)]">
          <Plus size={16} strokeWidth={2.4} />
        </span>
      </button>
    </div>
  );
}
