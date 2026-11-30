"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { clsx } from "clsx";
import {
  setIngredientNutrition,
  setRecipeCalories,
  switchToIngredientNutrition,
} from "@/lib/actions";
import type { Ingredient } from "@/db/schema";
import {
  estimateIngredientMacros,
  type LearnedFoods,
  type Macros,
  type MacroOverride,
} from "@/lib/nutrition";
import { parseIngredientLine } from "@/lib/parse-ingredient";

function overrideOf(ing: Ingredient): MacroOverride | null {
  return ing.caloriesOverride != null
    ? {
        calories: ing.caloriesOverride,
        proteinG: ing.proteinOverride,
        carbsG: ing.carbsOverride,
        fatG: ing.fatOverride,
        fiberG: ing.fiberOverride,
        sugarG: ing.sugarOverride,
      }
    : null;
}

/**
 * Where the calories come from, one chosen ingredient at a time. Each number
 * is for the whole amount on the line; typing over one replaces it, and the
 * app remembers it for that ingredient in every other recipe too.
 */
export function CaloriesSheet({
  recipeId,
  ingredients,
  servings,
  learnedFoods,
  total,
  source,
  onClose,
}: {
  recipeId: number;
  ingredients: Ingredient[];
  servings: number;
  learnedFoods: LearnedFoods;
  /** The per-serving calories shown on the recipe right now. */
  total: number | null;
  /** Where that total comes from. */
  source: "ingredients" | "site" | "manual";
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const chosen = ingredients.filter((i) => i.selected);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-ink/30" />
      <div
        role="dialog"
        aria-label="Calories"
        className="relative flex max-h-[85dvh] w-full max-w-[480px] flex-col rounded-t-[28px] bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-[28px]"
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
          <div>
            <h2 className="text-[22px] leading-7 font-bold">Calories</h2>
            <p className="text-[13px] leading-[18px] font-medium text-[#555]">
              Ingredient numbers are for the whole amount on the line
              {servings > 1 ? `, split across ${servings} servings` : ""}. A fix sticks for
              that ingredient in every recipe.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-stone"
          >
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>

        <TotalRow
          key={`${source}:${total}`}
          recipeId={recipeId}
          total={total}
          source={source}
        />

        <p className="eyebrow px-5 pt-3 leading-4">By ingredient</p>
        <ul className="flex flex-col overflow-y-auto px-5 pb-5">
          {chosen.map((ing) => (
            <CalorieRow
              // Remounts with fresh numbers when a save comes back.
              key={`${ing.id}:${ing.caloriesOverride}:${ing.proteinOverride}`}
              recipeId={recipeId}
              ingredient={ing}
              learnedFoods={learnedFoods}
            />
          ))}
          {!chosen.length && (
            <li className="py-6 text-sm font-medium text-faint">No ingredients yet.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

function CalorieRow({
  recipeId,
  ingredient,
  learnedFoods,
}: {
  recipeId: number;
  ingredient: Ingredient;
  learnedFoods: LearnedFoods;
}) {
  const override = overrideOf(ingredient);
  const parsed = parseIngredientLine(ingredient.raw);
  // What the line comes to without your number: a lesson from another recipe
  // or the built-in food table.
  const estimate: Macros | null = estimateIngredientMacros(parsed, learnedFoods);
  const current = override ?? estimate;

  const shown = (n: number | null | undefined) => (n == null ? "" : String(Math.round(n)));
  const [kcal, setKcal] = useState(shown(current?.calories));
  const [protein, setProtein] = useState(shown(current?.proteinG));
  const [pending, startTransition] = useTransition();

  const unmeasured = parsed.quantity === null;

  const save = () => {
    const calories = kcal.trim() === "" ? null : Number(kcal);
    const proteinG = protein.trim() === "" ? null : Number(protein);
    if (calories !== null && !Number.isFinite(calories)) return;
    if (proteinG !== null && !Number.isFinite(proteinG)) return;
    if (calories === null) {
      if (override) startTransition(() => setIngredientNutrition(ingredient.id, recipeId, null));
      return;
    }
    if (kcal === shown(current?.calories) && protein === shown(current?.proteinG)) return;
    // Keep carbs, fat and the rest, scaled by the same correction, so they
    // don't vanish when you fix the calories.
    const base = current;
    const ratio = base?.calories ? calories / base.calories : 1;
    const scale = (n: number | null | undefined) =>
      n == null ? null : Math.round(n * ratio * 10) / 10;
    startTransition(() =>
      setIngredientNutrition(ingredient.id, recipeId, {
        calories,
        proteinG,
        carbsG: scale(base?.carbsG),
        fatG: scale(base?.fatG),
        fiberG: scale(base?.fiberG),
        sugarG: scale(base?.sugarG),
      }),
    );
  };

  const source = override ? "yours" : estimate ? "estimate" : unmeasured ? "no amount" : "unknown";

  return (
    <li className="flex items-center gap-3 border-b border-[#efebe4] py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] leading-5 font-semibold">{ingredient.raw}</p>
        <p
          className={clsx(
            "text-xs leading-4 font-semibold",
            source === "unknown" ? "text-[#b4572e]" : "text-faint",
          )}
        >
          {source === "yours" && "Your number"}
          {source === "estimate" && "Estimated"}
          {source === "unknown" && "Not in the food table — add it"}
          {source === "no amount" && "No amount, so it isn't counted"}
          {override && (
            <>
              {" · "}
              <button
                onClick={() =>
                  startTransition(() => setIngredientNutrition(ingredient.id, recipeId, null))
                }
                className="underline underline-offset-2"
              >
                reset
              </button>
            </>
          )}
        </p>
      </div>
      {pending && <Loader2 size={14} className="shrink-0 animate-spin text-muted" />}
      {!unmeasured && (
        <>
          <NumberField label="kcal" value={kcal} onChange={setKcal} onDone={save} />
          <NumberField label="g protein" short="g P" value={protein} onChange={setProtein} onDone={save} />
        </>
      )}
    </li>
  );
}

function NumberField({
  label,
  short,
  value,
  onChange,
  onDone,
}: {
  label: string;
  short?: string;
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
}) {
  return (
    <label className="flex shrink-0 flex-col items-end">
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
        onBlur={onDone}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="–"
        aria-label={label}
        className="w-[60px] rounded-xl border-[1.5px] border-[#e4e0d8] bg-white px-2 py-1.5 text-right text-[15px] leading-5 font-bold tabular-nums outline-none focus:border-ink"
      />
      <span className="pt-0.5 text-[11px] leading-3 font-semibold text-faint">{short ?? label}</span>
    </label>
  );
}

/**
 * The per-serving total: added up from the ingredients unless you've typed
 * your own (or the recipe site's is in use), with a way back either way.
 */
function TotalRow({
  recipeId,
  total,
  source,
}: {
  recipeId: number;
  total: number | null;
  source: "ingredients" | "site" | "manual";
}) {
  const shown = total == null ? "" : String(Math.round(total));
  const [value, setValue] = useState(shown);
  const [pending, startTransition] = useTransition();

  const save = () => {
    if (value === shown) return;
    if (value.trim() === "") {
      // Clearing it hands the total back to the ingredients.
      if (source !== "ingredients") startTransition(() => switchToIngredientNutrition(recipeId));
      else setValue(shown);
      return;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) return setValue(shown);
    startTransition(() => setRecipeCalories(recipeId, n));
  };

  const note =
    source === "ingredients"
      ? "Added up from the ingredients below. Type a number to set your own."
      : source === "manual"
        ? "Your number, so changes below won't move it."
        : "From the recipe site, so changes below won't move it.";

  return (
    <div className="mx-5 flex items-center gap-3 rounded-[18px] bg-card p-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] leading-5 font-bold">Per serving</p>
        <p className="text-xs leading-4 font-semibold text-[#555]">
          {note}
          {source !== "ingredients" && (
            <>
              {" "}
              <button
                onClick={() => startTransition(() => switchToIngredientNutrition(recipeId))}
                className="underline underline-offset-2"
              >
                Add up ingredients
              </button>
            </>
          )}
        </p>
      </div>
      {pending && <Loader2 size={14} className="shrink-0 animate-spin text-muted" />}
      <NumberField label="kcal" value={value} onChange={setValue} onDone={save} />
    </div>
  );
}
