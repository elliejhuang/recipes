"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, ScanLine, X } from "lucide-react";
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
  const commit = (write: () => Promise<void>, then?: () => void) =>
    startTransition(async () => {
      await write();
      await onSaved?.();
      if (then) startTransition(then);
    });
  return [pending, commit] as const;
}

/** The app's four macros, in the order the Plan cards show them. */
const MACROS = [
  { key: "calories", label: "kcal", name: "Calories" },
  { key: "proteinG", label: "g protein", name: "Protein" },
  { key: "fatG", label: "g fat", name: "Fat" },
  { key: "fiberG", label: "g fiber", name: "Fiber" },
] as const;
type MacroKey = (typeof MACROS)[number]["key"];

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
        <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-3">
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
            className="icon-btn"
          >
            <X size={20} strokeWidth={1.75} />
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
              key={ing.id}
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

  const shown = (key: MacroKey) => (current?.[key] == null ? "" : String(Math.round(current[key])));
  // Only what's been typed. A box not touched follows the saved number, so a save never takes the one you're in.
  const [typed, setTyped] = useState<Partial<Record<MacroKey, string>>>({});
  const [pending, commit] = useSaving(onSaved);
  const settle = (saved: typeof typed) =>
    setTyped((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => saved[k as MacroKey] !== v)));

  const save = () => {
    const changed = MACROS.filter(({ key }) => typed[key] !== undefined && typed[key] !== shown(key));
    if (!changed.length) return;
    const read = (key: MacroKey) => {
      const text = changed.some((m) => m.key === key) ? typed[key]! : null;
      return text === null ? (current?.[key] ?? null) : text.trim() === "" ? null : Number(text);
    };
    const [calories, proteinG, fatG, fiberG] = MACROS.map(({ key }) => read(key));
    if ([calories, proteinG, fatG, fiberG].some((n) => n !== null && !Number.isFinite(n))) return;
    if (calories === null) {
      // Emptying the calories hands the line back to the estimate. With none to go back to, the rest waits for them.
      if (override) commit(() => setIngredientNutrition(ingredient.id, recipeId, null), () => settle(typed));
      return;
    }
    // Carbs and sugar have no box here, so they follow the calories instead of vanishing.
    const ratio = current?.calories ? calories / current.calories : 1;
    const scale = (n: number | null | undefined) => (n == null ? null : Math.round(n * ratio * 10) / 10);
    commit(
      () => setIngredientNutrition(ingredient.id, recipeId, { calories, proteinG, carbsG: scale(current?.carbsG), fatG, fiberG, sugarG: scale(current?.sugarG) }),
      () => settle(typed),
    );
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
      else setScanError("No calories found. Try a closer photo.");
    } catch {
      setScanError("Couldn't read that. Check your connection.");
    } finally {
      setScanning(null);
    }
  };

  const factor = label ? servingsIn(parsed, label) : null;
  const fromLabel = label ? scaleMacros(label.perServing, factor ?? 1) : null;

  return (
    <li className="flex flex-col gap-2 border-b border-rule py-4 last:border-0">
      {/* Feedback r10: "Make scan label on the right and then put all of the 4 different macros on the bottom". */}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-5 font-semibold [overflow-wrap:anywhere]">{ingredient.raw}</p>
          <p className={clsx("hidden text-[13px] leading-5 sm:block", status === "unknown" ? "text-warn" : "text-secondary")}>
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
                  onClick={() => commit(() => setIngredientNutrition(ingredient.id, recipeId, null), () => setTyped({}))}
                  className="underline underline-offset-2"
                >
                  reset
                </button>
              </>
            )}
          </p>
        </div>
        {pending && <Loader2 size={14} className="shrink-0 animate-spin text-muted" />}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={scanning !== null}
          className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-btn-sm bg-stone px-3 text-[13px] leading-5 font-medium tabular-nums before:absolute before:-inset-x-1 before:-inset-y-1 hover:bg-pill"
        >
          <ScanLine aria-hidden size={16} strokeWidth={1.75} />
          {scanning !== null ? `Reading ${Math.round(scanning * 100)}%` : "Scan label"}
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
      </div>
      <div className="grid grid-cols-4 gap-2">
        {MACROS.map(({ key, label, name }) => (
          <NumberField key={key} label={label} name={name} value={typed[key] ?? shown(key)} onChange={(v) => setTyped((now) => ({ ...now, [key]: v }))} onDone={save} />
        ))}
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
            {fromLabel.fatG != null && ` · ${Math.round(fromLabel.fatG)} g fat`}
            {fromLabel.fiberG != null && ` · ${Math.round(fromLabel.fiberG)} g fiber`}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => {
                const macros = fromLabel;
                setLabel(null);
                setTyped({});
                commit(() => setIngredientNutrition(ingredient.id, recipeId, macros));
              }}
              className="flex min-h-11 items-center rounded-btn bg-ink px-4 text-[15px] font-medium text-white"
            >
              Use these
            </button>
            <button
              onClick={() => setLabel(null)}
              className="flex min-h-11 items-center rounded-btn bg-pill px-4 text-[15px] font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** One number, its name above it. The whole box takes the tap, and what's there is selected, so typing replaces it. */
function NumberField({
  label,
  name,
  value,
  onChange,
  onDone,
}: {
  /** What it's called out loud, with its unit. */
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
}) {
  return (
    <label className="block min-w-0 cursor-text rounded-btn bg-card px-3 py-2 focus-within:bg-white focus-within:shadow-[inset_0_0_0_1.5px_var(--color-ink)]">
      <span aria-hidden className="block text-[13px] leading-5 text-secondary">{name}</span>
      <span className="flex items-baseline gap-0.5">
        <input
          inputMode="decimal"
          enterKeyHint="done"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
          onFocus={(e) => e.target.select()}
          onBlur={onDone}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder="–"
          aria-label={label}
          // As wide as its number, so the unit sits right after it. A tap anywhere in the box lands here.
          style={{ width: `${Math.max(1, value.length) + 0.25}ch` }}
          className="max-w-full min-w-0 border-0 bg-transparent p-0 text-[17px] leading-6 font-semibold tabular-nums outline-none"
        />
        {value && label.startsWith("g ") && <span aria-hidden className="text-[13px] leading-5 text-secondary">g</span>}
      </span>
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
        ? "Your own number."
        : "From the recipe site.";

  return (
    <div className="mx-5 flex items-center gap-3 rounded-[18px] bg-card py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] leading-5 font-semibold">Per serving</p>
        <p
          className={clsx(
            "text-[13px] leading-5 text-secondary",
            source === "ingredients" && "hidden sm:block",
          )}
        >
          <span className={clsx(source !== "ingredients" && "hidden sm:inline")}>{note} </span>
          {source !== "ingredients" && (
            <>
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
      <div className="w-24 shrink-0 [&>label]:bg-white">
        <NumberField label="kcal" name="Calories" value={value} onChange={setValue} onDone={save} />
      </div>
    </div>
  );
}

/** 1.5 → "1.5", 0.1875 → "0.19", 2 → "2". */
function formatFactor(n: number): string {
  return String(Math.round(n * 100) / 100);
}
