"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { clsx } from "clsx";
import {
  setIngredientNutrition,
  setRecipeCalories,
  switchToIngredientNutrition,
} from "@/lib/actions";
import type { Ingredient } from "@/db/schema";
import {
  estimateIngredient,
  type LearnedFoods,
  type MacroOverride,
} from "@/lib/nutrition";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import {
  parseNutritionLabel,
  scaleMacros,
  servingsIn,
  type NutritionLabel,
} from "@/lib/parse-nutrition-label";
import { scanText } from "@/lib/scan-text";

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

function useSaving(onSaved?: () => Promise<void>) {
  const [pending, startTransition] = useTransition();
  const commit = (write: () => Promise<void>) =>
    startTransition(async () => {
      await write();
      await onSaved?.();
    });
  return [pending, commit] as const;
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
  onSaved,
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
  /** After each number is saved: a page that isn't redrawn by the server reads them again here. */
  onSaved?: () => Promise<void>;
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
            <h2 className="text-[22px] leading-7 font-semibold">Calories</h2>
            <p className="hidden text-[13px] leading-[18px] font-medium text-secondary sm:block">
              Each number is for the whole amount on the line
              {servings > 1 ? `, split across ${servings} servings` : ""} — or one portion per
              serving when there&apos;s no amount. A fix sticks for that ingredient in every
              recipe.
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
          onSaved={onSaved}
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
              onSaved={onSaved}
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
  onSaved,
}: {
  recipeId: number;
  ingredient: Ingredient;
  learnedFoods: LearnedFoods;
  onSaved?: () => Promise<void>;
}) {
  const override = overrideOf(ingredient);
  const parsed = parseIngredientLine(ingredient.raw);
  const result = estimateIngredient({ ...parsed, override }, learnedFoods);
  const current = result.macros;

  const shown = (n: number | null | undefined) => (n == null ? "" : String(Math.round(n)));
  const [kcal, setKcal] = useState(shown(current?.calories));
  const [protein, setProtein] = useState(shown(current?.proteinG));
  const [pending, commit] = useSaving(onSaved);

  const save = () => {
    const calories = kcal.trim() === "" ? null : Number(kcal);
    const proteinG = protein.trim() === "" ? null : Number(protein);
    if (calories !== null && !Number.isFinite(calories)) return;
    if (proteinG !== null && !Number.isFinite(proteinG)) return;
    if (calories === null) {
      if (override) commit(() => setIngredientNutrition(ingredient.id, recipeId, null));
      return;
    }
    if (kcal === shown(current?.calories) && protein === shown(current?.proteinG)) return;
    // Keep carbs, fat and the rest, scaled by the same correction, so they
    // don't vanish when you fix the calories.
    const base = current;
    const ratio = base?.calories ? calories / base.calories : 1;
    const scale = (n: number | null | undefined) =>
      n == null ? null : Math.round(n * ratio * 10) / 10;
    commit(() => setIngredientNutrition(ingredient.id, recipeId, {
        calories,
        proteinG,
        carbsG: scale(base?.carbsG),
        fatG: scale(base?.fatG),
        fiberG: scale(base?.fiberG),
        sugarG: scale(base?.sugarG),
      }));
  };

  const { status, perServing } = result;

  // Reading a nutrition label: how far through (0–1), then what it found,
  // waiting for a yes before it replaces anything.
  const fileRef = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState<number | null>(null);
  const [label, setLabel] = useState<NutritionLabel | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const scanLabel = async (image: File) => {
    setScanError(null);
    setLabel(null);
    setScanning(0);
    try {
      const found = parseNutritionLabel(await scanText(image, setScanning));
      if (found) setLabel(found);
      else setScanError("Couldn't find the calories on that. Try a closer, straighter photo of the panel.");
    } catch {
      setScanError("Couldn't read that photo. Check your connection — the first scan downloads the reader.");
    } finally {
      setScanning(null);
    }
  };

  const factor = label ? servingsIn(parsed, label) : null;
  const fromLabel = label ? scaleMacros(label.perServing, factor ?? 1) : null;

  return (
    <li className="flex flex-col gap-2.5 border-b border-rule py-3 last:border-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 font-semibold">{ingredient.raw}</p>
          <p
            className={clsx(
              "text-xs leading-4 font-semibold",
              status === "unknown" ? "text-warn" : "text-faint",
            )}
          >
            <span className="hidden sm:inline">
              {status === "yours" && "Your number"}
              {status === "learned" && "From a number you set before"}
              {status === "estimated" && "Estimated"}
              {status === "unknown" && "Not in the food table — add it"}
              {status === "optional" && "Optional, so not counted — add a number to count it"}
              {perServing && status !== "optional" && " · one portion"}
              {override && (
                <>
                  {" · "}
                  <button
                    onClick={() =>
                      commit(() => setIngredientNutrition(ingredient.id, recipeId, null))
                    }
                    className="underline underline-offset-2"
                  >
                    reset
                  </button>
                </>
              )}
              {" · "}
            </span>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={scanning !== null}
              className="underline underline-offset-2"
            >
              {scanning !== null ? `reading label… ${Math.round(scanning * 100)}%` : "scan label"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void scanLabel(file);
                e.target.value = "";
              }}
            />
          </p>
        </div>
        {pending && <Loader2 size={14} className="shrink-0 animate-spin text-muted" />}
        <NumberField label="kcal" value={kcal} onChange={setKcal} onDone={save} />
        <NumberField label="g protein" short="g P" value={protein} onChange={setProtein} onDone={save} />
      </div>

      {scanError && <p className="text-xs leading-4 font-semibold text-warn">{scanError}</p>}

      {label && fromLabel && (
        <div className="flex flex-col gap-2 rounded-[14px] bg-card p-3 text-[13px] leading-[18px]">
          <p className="font-medium text-secondary">
            The label says {label.perServing.calories} kcal
            {label.serving ? ` per ${label.serving}` : " per serving"}.{" "}
            {factor === null ? (
              <>Couldn&rsquo;t match that to &ldquo;{ingredient.raw}&rdquo;, so this counts one serving.</>
            ) : factor !== 1 ? (
              <>Yours is {formatFactor(factor)} servings.</>
            ) : null}
          </p>
          <p className="font-semibold">
            {Math.round(fromLabel.calories ?? 0)} kcal
            {fromLabel.proteinG != null && ` · ${Math.round(fromLabel.proteinG)} g protein`}
            {fromLabel.carbsG != null && ` · ${Math.round(fromLabel.carbsG)} g carbs`}
            {fromLabel.fatG != null && ` · ${Math.round(fromLabel.fatG)} g fat`}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => {
                const macros = fromLabel;
                setLabel(null);
                commit(() => setIngredientNutrition(ingredient.id, recipeId, macros));
              }}
              className="rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white"
            >
              Use these
            </button>
            <button
              onClick={() => setLabel(null)}
              className="rounded-full bg-stone px-3.5 py-1.5 text-[13px] font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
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
        className="w-[60px] rounded-xl border-[1.5px] border-rule bg-white px-2 py-1.5 text-right text-[15px] leading-5 font-semibold tabular-nums outline-none focus:border-ink"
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
  onSaved,
}: {
  recipeId: number;
  total: number | null;
  source: "ingredients" | "site" | "manual";
  onSaved?: () => Promise<void>;
}) {
  const shown = total == null ? "" : String(Math.round(total));
  const [value, setValue] = useState(shown);
  const [pending, commit] = useSaving(onSaved);

  const save = () => {
    if (value === shown) return;
    if (value.trim() === "") {
      // Clearing it hands the total back to the ingredients.
      if (source !== "ingredients") commit(() => switchToIngredientNutrition(recipeId));
      else setValue(shown);
      return;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) return setValue(shown);
    commit(() => setRecipeCalories(recipeId, n));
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
        <p className="text-[15px] leading-5 font-semibold">Per serving</p>
        <p
          className={clsx(
            "text-xs leading-4 font-semibold text-secondary",
            source === "ingredients" && "hidden sm:block",
          )}
        >
          {note}
          {source !== "ingredients" && (
            <>
              {" "}
              <button
                onClick={() => commit(() => switchToIngredientNutrition(recipeId))}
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

/** 1.5 → "1.5", 0.1875 → "0.19", 2 → "2". */
function formatFactor(n: number): string {
  return String(Math.round(n * 100) / 100);
}
