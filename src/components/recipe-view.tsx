"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import {
  addOption,
  deleteRecipe,
  logCook,
  selectOption,
  saveRecipe,
  setIngredientNutrition,
  setMealPeriod,
  undoLastCook,
} from "@/lib/actions";
import { MEAL_PERIODS, mealLabel, sinceLabel } from "@/lib/meal-periods";
import { groupSlots, selectedLines, type DraftSlot } from "@/lib/slots";
import type { Ingredient } from "@/db/schema";
import {
  estimateIngredientMacros,
  estimateMacros,
  type LearnedFoods,
  type MacroOverride,
  type Macros,
} from "@/lib/nutrition";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { formatMeasure } from "@/lib/units";
import type { FullRecipe, ListWithCount } from "@/lib/queries";
import { AddToListButton } from "./list-picker";
import { PhotoGallery } from "./photo-gallery";

const NUTRIENTS = [
  { key: "calories", label: "Calories", suffix: "" },
  { key: "proteinG", label: "Protein", suffix: "g" },
  { key: "fiberG", label: "Fiber", suffix: "g" },
  { key: "carbsG", label: "Carbs", suffix: "g" },
  { key: "fatG", label: "Fat", suffix: "g" },
  { key: "sugarG", label: "Sugar", suffix: "g" },
] as const;

/**
 * The recipe, readable and editable in the same layout.
 *
 * Editing used to be a separate form page, which meant leaving the thing you
 * were looking at to change one number in it. Here the page keeps its shape and
 * the pieces of it simply become inputs, sitting where the text they replace
 * was — so a title stays a serif headline while you retype it, and an
 * ingredient stays on its own line.
 */
export function RecipeView({
  recipe,
  lists,
  uploadsEnabled,
  startEditing = false,
  learnedFoods,
}: {
  recipe: FullRecipe;
  lists: ListWithCount[];
  uploadsEnabled: boolean;
  startEditing?: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  // Read once. The component deliberately doesn't remount on save — a remount
  // would read ?edit=1 back off the URL and reopen the editor you just closed —
  // so after saving, the draft state *is* the saved state and needs no
  // re-seeding.
  const [editing, setEditing] = useState(startEditing);
  const [pending, startTransition] = useTransition();

  // Draft state, seeded from the recipe and thrown away on cancel.
  const [title, setTitle] = useState(recipe.title);
  const [servings, setServings] = useState(recipe.servings);
  const [method, setMethod] = useState(recipe.method ?? "");
  const [draftSlots, setDraftSlots] = useState(() => toDraft(recipe.ingredients));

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
  // The amounts list and the nutrition follow only what's chosen.
  const chosen = useMemo(() => ingredientsNow.filter((i) => i.selected), [ingredientsNow]);

  // Reading, not cooking a different batch: the serving stepper scales the
  // display only, and resets whenever the underlying recipe changes.
  const [viewServings, setViewServings] = useState(recipe.servings);
  const [ticked, setTicked] = useState<Set<number>>(new Set());

  // Which ingredients have their nutrition facts open, and which one (if
  // any) is showing the fill-in form rather than read-only facts.
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [nutritionEditId, setNutritionEditId] = useState<number | null>(null);
  const [nutritionDraft, setNutritionDraft] = useState<Record<string, string>>({});
  const [, startNutritionTransition] = useTransition();

  const scale = viewServings / Math.max(1, recipe.servings);

  // Overrides only line up with `recipe.ingredients` while the text hasn't
  // been touched — once editing starts, the ingredient being typed may not
  // correspond to the same row any more.
  const parsed = useMemo(
    () =>
      editing
        ? selectedLines(draftSlots).map((line) => ({
            ...parseIngredientLine(line),
            override: null as MacroOverride | null,
          }))
        : chosen.map((ing) => {
        const p = parseIngredientLine(ing.raw);
        const override: MacroOverride | null =
          ing?.caloriesOverride != null
            ? {
                calories: ing.caloriesOverride,
                proteinG: ing.proteinOverride,
                carbsG: ing.carbsOverride,
                fatG: ing.fatOverride,
                fiberG: ing.fiberOverride,
                sugarG: ing.sugarOverride,
              }
            : null;
        return { ...p, override };
      }),
    [draftSlots, editing, chosen],
  );

  const toggleExpanded = (id: number) =>
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startNutritionEdit = (id: number, existing: MacroOverride | null) => {
    setNutritionDraft(
      Object.fromEntries(
        NUTRIENTS.map(({ key }) => [key, existing?.[key] != null ? String(existing[key]) : ""]),
      ),
    );
    setNutritionEditId(id);
  };

  const saveNutrition = (ingredientId: number) => {
    const anyFilled = Object.values(nutritionDraft).some((v) => v.trim() !== "");
    const macros: MacroOverride | null = anyFilled
      ? (Object.fromEntries(
          NUTRIENTS.map(({ key }) => {
            const raw = nutritionDraft[key]?.trim();
            const value = raw ? Number(raw) : null;
            return [key, value !== null && Number.isFinite(value) ? value : null];
          }),
        ) as MacroOverride)
      : null;
    setNutritionEditId(null);
    startNutritionTransition(async () => {
      await setIngredientNutrition(ingredientId, recipe.id, macros);
      router.refresh();
    });
  };

  const storedMacros: Macros = {
    calories: recipe.calories,
    proteinG: recipe.proteinG,
    carbsG: recipe.carbsG,
    fatG: recipe.fatG,
    fiberG: recipe.fiberG,
    sugarG: recipe.sugarG,
    sodiumMg: recipe.sodiumMg,
  };

  const hasStored = storedMacros.calories !== null;
  const liveEstimate = useMemo(
    () => estimateMacros(parsed, editing ? servings : recipe.servings, learnedFoods),
    [parsed, servings, recipe.servings, editing, learnedFoods],
  );

  // An imported or hand-typed total is authoritative and stays put. An
  // estimated one is supposed to track the ingredients, though — recomputing
  // it live (rather than only on save) is what makes a fresh per-ingredient
  // override actually move the per-serving numbers you're looking at.
  const isEstimated = !hasStored || recipe.nutritionSource === "estimated";
  const macros = isEstimated ? liveEstimate.perServing : storedMacros;

  const cover = recipe.photos.find((p) => p.isCover) ?? recipe.photos[0];
  const heroUrl = cover?.url ?? recipe.imageUrl;

  // Seed the draft from what's on screen now — options picked or added since
  // the page loaded included — not from whenever this component mounted.
  const beginEdit = () => {
    setTitle(recipe.title);
    setServings(recipe.servings);
    setMethod(recipe.method ?? "");
    setDraftSlots(toDraft(ingredientsNow));
    setEditing(true);
  };

  const cancel = () => {
    router.replace(`/recipes/${recipe.id}`, { scroll: false });
    setTitle(recipe.title);
    setServings(recipe.servings);
    setMethod(recipe.method ?? "");
    setDraftSlots(toDraft(recipe.ingredients));
    setEditing(false);
  };

  // The draft is thrown away on cancel, so leaving mid-edit without saving is
  // exactly what happens if you navigate away — a click on Back has to say so
  // rather than let it happen silently.
  const goBack = () => {
    if (editing && !confirm("Discard your changes?")) return;
    if (editing) cancel();
    router.push("/");
  };

  const save = () =>
    startTransition(async () => {
      await saveRecipe({
        id: recipe.id,
        title,
        imageUrl: recipe.imageUrl,
        sourceUrl: recipe.sourceUrl,
        sourceName: recipe.sourceName,
        servings,
        prepMinutes: recipe.prepMinutes,
        cookMinutes: recipe.cookMinutes,
        tags: recipe.tags,
        method,
        notes: recipe.notes,
        ingredientLines: selectedLines(draftSlots),
        slots: draftSlots,
        // Anything the source published stays; an estimate is recomputed from
        // whatever the ingredients now say.
        nutrition: recipe.nutritionSource === "imported" ? storedMacros : null,
        nutritionSource: recipe.nutritionSource === "imported" ? "imported" : null,
      });
      setEditing(false);
      setViewServings(servings);
      // Drop ?edit=1 before refreshing. The page remounts on save (keyed on
      // updatedAt) and would otherwise read the parameter back and reopen the
      // editor you just closed.
      router.replace(`/recipes/${recipe.id}`, { scroll: false });
      router.refresh();
    });

  return (
    <article>
      {/* Pinned at the real top of the viewport once you've scrolled past the
          full title below, so back/save/edit stay reachable without a trip
          back up the page. Its own safe-area padding matters here — unlike
          the header underneath, this bar does sit flush against a notch once
          it's actually stuck. */}
      <div className="no-print sticky top-0 z-20 -mx-5 -mt-[calc(1.25rem+env(safe-area-inset-top))] mb-4 flex items-center gap-2 bg-white/90 px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 backdrop-blur sm:-mt-8">
        <button onClick={goBack} aria-label="Back" className="icon-btn">
          <ArrowLeft size={18} strokeWidth={2.4} />
        </button>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-muted">
          {editing ? "Editing" : ""}
        </span>
        {editing ? (
          <>
            <button onClick={cancel} className="btn !border-0 !bg-stone">
              Cancel
            </button>
            <button onClick={save} disabled={pending} className="btn btn-primary">
              {pending ? <Loader2 size={14} className="animate-spin" /> : <Check size={15} />}
              Save
            </button>
          </>
        ) : (
          <>
            <AddToListButton
              recipeId={recipe.id}
              lists={lists}
              listIds={recipe.listIds}
            />
            <button onClick={() => beginEdit()} className="btn !border-0 !bg-stone">
              <Pencil size={14} />
              Edit
            </button>
          </>
        )}
      </div>

      <header className="mb-6">
        {heroUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={heroUrl}
            alt=""
            className="mb-5 h-[200px] w-full rounded-3xl bg-placeholder object-cover sm:h-[320px]"
          />
        )}

        {editing ? (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Title"
            className="w-full border-b-[1.5px] border-rule bg-transparent pb-1 text-[34px] leading-10 font-bold tracking-[-0.03em] outline-none focus:border-ink"
          />
        ) : (
          <h1 className="text-[34px] leading-10 font-bold tracking-[-0.03em] text-balance">
            {recipe.title}
          </h1>
        )}

        <p className="mt-1 text-sm font-semibold text-[#555]">
          {[
            mealLabel(recipe.mealPeriod),
            recipe.cookCount > 0 ? `made ${recipe.cookCount}×` : null,
            sinceLabel(recipe.lastCookedAt) ? `last ${sinceLabel(recipe.lastCookedAt)}` : null,
          ]
            .filter(Boolean)
            .join(" · ") || "Not made yet"}
          {recipe.sourceUrl && (
            <a
              href={recipe.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="ml-2 inline-flex items-center gap-1 text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              <ExternalLink size={12} />
              {recipe.sourceName ?? "Source"}
            </a>
          )}
        </p>

        <MealPicker recipeId={recipe.id} value={recipe.mealPeriod} />
      </header>

      <div className="space-y-6">
        {!editing && (
          <FormulaSlots recipeId={recipe.id} ingredients={ingredientsNow} onPick={pick} />
        )}

        <section className="rounded-[18px] bg-card p-3.5">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="eyebrow">Ingredients</h2>
            <div className="flex items-center gap-1">
              <button
                onClick={() =>
                  editing
                    ? setServings((s) => Math.max(1, s - 1))
                    : setViewServings((s) => Math.max(1, s - 1))
                }
                aria-label="Fewer servings"
                className="btn !p-1.5"
                disabled={(editing ? servings : viewServings) <= 1}
              >
                <Minus size={12} />
              </button>
              <span className="w-14 text-center text-sm font-bold tabular-nums">
                <span className="sr-only">Serves </span>
                {editing ? servings : viewServings}
                <span className="font-medium text-muted"> serv</span>
              </span>
              <button
                onClick={() =>
                  editing ? setServings((s) => s + 1) : setViewServings((s) => s + 1)
                }
                aria-label="More servings"
                className="btn !p-1.5"
              >
                <Plus size={12} />
              </button>
            </div>
          </div>

          <div>

            {editing ? (
              <SlotEditor slots={draftSlots} onChange={setDraftSlots} />
            ) : (
              <ul className="space-y-0.5">
                {chosen.map((ingredient, index) => {
                  const isTicked = ticked.has(ingredient.id);
                  const isExpanded = expandedIds.has(ingredient.id);
                  const input = parsed[index] ?? ingredient;
                  // Only worth surfacing while the panel is actually
                  // estimating from ingredients — an imported total already
                  // has its own numbers and won't move.
                  const facts = isEstimated
                    ? estimateIngredientMacros(input, learnedFoods)
                    : null;
                  const isEditingNutrition = nutritionEditId === ingredient.id;

                  return (
                    <li key={ingredient.id}>
                      <div className="flex w-full items-start gap-1.5 rounded-xl px-1.5 py-2 hover:bg-white">
                        <button
                          onClick={() =>
                            setTicked((current) => {
                              const next = new Set(current);
                              if (next.has(ingredient.id)) next.delete(ingredient.id);
                              else next.add(ingredient.id);
                              return next;
                            })
                          }
                          className="flex flex-1 items-start gap-2.5 text-left"
                        >
                          <span
                            className={clsx(
                              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                              isTicked
                                ? "border-ink bg-ink text-white"
                                : "border-[#d3ccbf] bg-white",
                            )}
                          >
                            {isTicked && <Check size={12} strokeWidth={3} />}
                          </span>
                          <span
                            className={clsx(
                              "text-[15px] leading-snug",
                              isTicked && "text-faint line-through",
                            )}
                          >
                            {ingredient.quantity !== null && (
                              <span className="font-medium tabular-nums">
                                {formatMeasure(
                                  ingredient.quantity * scale,
                                  ingredient.unit,
                                )}{" "}
                              </span>
                            )}
                            {ingredient.name ?? ingredient.raw}
                            {/* "minced", "cut into cubes" — instruction, not
                                decoration, so it stays, just quieter. */}
                            {ingredient.note && !isTicked && (
                              <span className="text-faint"> · {ingredient.note}</span>
                            )}
                          </span>
                        </button>

                        {isEstimated && (
                          <button
                            onClick={() => toggleExpanded(ingredient.id)}
                            aria-label={isExpanded ? "Hide nutrition facts" : "Show nutrition facts"}
                            aria-expanded={isExpanded}
                            className="mt-0.5 shrink-0 rounded p-1 text-faint hover:text-ink"
                          >
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="mb-1.5 ml-7 rounded-xl bg-white px-3 py-2.5">
                          {isEditingNutrition ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                saveNutrition(ingredient.id);
                              }}
                            >
                              <div className="grid grid-cols-3 gap-2">
                                {NUTRIENTS.map(({ key, label, suffix }) => (
                                  <label key={key} className="block">
                                    <span className="text-[10px] text-faint">
                                      {label}
                                      {suffix && ` (${suffix})`}
                                    </span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      value={nutritionDraft[key] ?? ""}
                                      onChange={(e) =>
                                        setNutritionDraft((d) => ({ ...d, [key]: e.target.value }))
                                      }
                                      className="field mt-0.5 w-full !px-1.5 !py-1 !text-xs tabular-nums"
                                    />
                                  </label>
                                ))}
                              </div>
                              <div className="mt-2 flex gap-2">
                                <button type="submit" className="btn btn-primary !py-1 !text-xs">
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setNutritionEditId(null)}
                                  className="btn !py-1 !text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : facts ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                              {NUTRIENTS.map(({ key, label, suffix }) => {
                                const value = facts[key];
                                if (value === null) return null;
                                return (
                                  <span key={key}>
                                    {key === "calories"
                                      ? `${Math.round(value)} cal`
                                      : `${value}${suffix} ${label.toLowerCase()}`}
                                  </span>
                                );
                              })}
                              <button
                                onClick={() =>
                                  startNutritionEdit(
                                    ingredient.id,
                                    ("override" in input ? input.override : null) ?? facts,
                                  )
                                }
                                className="text-accent hover:underline"
                              >
                                Edit
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => startNutritionEdit(ingredient.id, null)}
                              className="flex items-center gap-1 text-xs text-accent hover:underline"
                            >
                              <Plus size={12} />
                              Add nutrition facts
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <MethodBlock
          value={method}
          editing={editing}
          onChange={setMethod}
          onStartEditing={() => beginEdit()}
        />
      </div>

      {!editing && (
        <MadeItBar
          recipeId={recipe.id}
          calories={macros.calories}
          proteinG={macros.proteinG}
          madeToday={sinceLabel(recipe.lastCookedAt) === "today"}
        />
      )}

      <div className="mt-8">
        <NutritionPanel macros={macros} isEstimated={isEstimated} />
      </div>

      <PhotoGallery
        recipeId={recipe.id}
        photos={recipe.photos}
        uploadsEnabled={uploadsEnabled}
      />

      {editing && (
        <button
          onClick={() => {
            if (confirm(`Delete "${recipe.title}"? This can't be undone.`)) {
              startTransition(() => void deleteRecipe(recipe.id));
            }
          }}
          disabled={pending}
          className="btn mt-8 w-full justify-center !py-3 text-muted hover:!border-ink hover:text-ink"
        >
          <Trash2 size={15} />
          Delete recipe
        </button>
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
 * The formula, read-only but live: each slot's options as pills, the chosen
 * one filled. Tap another to switch (the amounts and calories follow), or the
 * dashed + to add an alternative right there.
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
    <section aria-label="Formula" className="space-y-2">
      {slots.map((slot) => (
        <div key={slot.name} className="rounded-[18px] bg-card p-3.5">
          <h2 className="eyebrow mb-2.5">{slot.name}</h2>
          <div className="flex flex-wrap gap-2">
            {slot.options.map((option) => (
              <button
                key={option.id}
                onClick={() => !option.selected && onPick(option)}
                aria-pressed={option.selected}
                className={clsx(
                  "max-w-full truncate rounded-full px-3.5 py-2 text-[15px] leading-[18px] transition-colors",
                  option.selected
                    ? "bg-ink font-bold text-white"
                    : "border-[1.5px] border-[#e4e0d8] bg-white font-medium hover:border-faint",
                )}
              >
                {option.name ?? option.raw}
              </button>
            ))}
            <AddOptionPill recipeId={recipeId} slot={slot.options[0].slot ?? slot.name} />
          </div>
        </div>
      ))}
    </section>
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
        className="flex h-[38px] w-[38px] items-center justify-center rounded-full border-[1.5px] border-dashed border-[#c9c3b8] text-[#a8a39a] hover:border-muted hover:text-muted"
      >
        <Plus size={15} strokeWidth={2.4} />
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
        className="w-40 rounded-full border-[1.5px] border-ink bg-white px-3.5 py-[7px] text-[15px] leading-[18px] outline-none"
      />
      {pending && <Loader2 size={15} className="animate-spin text-muted" />}
    </form>
  );
}

/**
 * The formula, editable: rename a slot, add or remove its options, choose
 * which one you make, move an option into another slot (how a recipe that
 * arrived as one-ingredient-per-slot gets regrouped), add a slot.
 */
function SlotEditor({
  slots,
  onChange,
}: {
  slots: DraftSlot[];
  onChange: (next: DraftSlot[]) => void;
}) {
  const updateSlot = (index: number, next: DraftSlot | null) =>
    onChange(
      next === null
        ? slots.filter((_, i) => i !== index)
        : slots.map((slot, i) => (i === index ? next : slot)),
    );

  const moveOption = (from: number, optionIndex: number, to: number) => {
    const option = slots[from].options[optionIndex];
    const next = slots.map((slot, i) => {
      if (i === from) return { ...slot, options: slot.options.filter((_, j) => j !== optionIndex) };
      if (i === to)
        return {
          ...slot,
          // Joining a slot as an alternative, not as a second chosen option.
          options: [...slot.options, { ...option, selected: false }],
        };
      return slot;
    });
    onChange(next.filter((slot) => slot.options.length));
  };

  return (
    <div className="space-y-2">
      {slots.map((slot, si) => (
        <div key={si} className="rounded-[18px] border-[1.5px] border-rule bg-white p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              value={slot.name}
              onChange={(e) => updateSlot(si, { ...slot, name: e.target.value })}
              placeholder="Slot name"
              aria-label="Slot name"
              className="eyebrow min-w-0 flex-1 rounded-lg bg-transparent px-1 py-1 outline-none focus:bg-stone"
            />
            <button
              onClick={() => updateSlot(si, null)}
              aria-label={`Remove ${slot.name || "slot"}`}
              className="shrink-0 p-1.5 text-faint hover:text-ink"
            >
              <Trash2 size={14} />
            </button>
          </div>

          <ul className="space-y-1">
            {slot.options.map((option, oi) => (
              <li key={oi} className="flex items-center gap-1.5">
                <button
                  onClick={() =>
                    updateSlot(si, {
                      ...slot,
                      options: slot.options.map((o, j) => ({ ...o, selected: j === oi })),
                    })
                  }
                  aria-label="Make this the chosen option"
                  aria-pressed={option.selected}
                  className={clsx(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                    option.selected ? "border-ink bg-ink text-white" : "border-[#d3ccbf]",
                  )}
                >
                  {option.selected && <Check size={11} strokeWidth={3.5} />}
                </button>
                <input
                  value={option.line}
                  onChange={(e) =>
                    updateSlot(si, {
                      ...slot,
                      options: slot.options.map((o, j) =>
                        j === oi ? { ...o, line: e.target.value } : o,
                      ),
                    })
                  }
                  placeholder="1 cup rice"
                  aria-label={`${slot.name} option ${oi + 1}`}
                  className="min-w-0 flex-1 rounded-lg border border-transparent px-1.5 py-1.5 text-[15px] outline-none hover:border-rule focus:border-ink"
                />
                {slots.length > 1 && (
                  <select
                    value=""
                    onChange={(e) => moveOption(si, oi, Number(e.target.value))}
                    aria-label="Move to another slot"
                    className="w-7 shrink-0 cursor-pointer appearance-none bg-transparent text-center text-faint hover:text-ink"
                  >
                    <option value="" disabled>
                      ⇄
                    </option>
                    {slots.map((target, ti) =>
                      ti === si ? null : (
                        <option key={ti} value={ti}>
                          Move to {target.name || `slot ${ti + 1}`}
                        </option>
                      ),
                    )}
                  </select>
                )}
                <button
                  onClick={() => {
                    const options = slot.options.filter((_, j) => j !== oi);
                    if (!options.length) return updateSlot(si, null);
                    if (option.selected) options[0] = { ...options[0], selected: true };
                    updateSlot(si, { ...slot, options });
                  }}
                  aria-label={`Remove option ${oi + 1}`}
                  className="shrink-0 p-1.5 text-faint hover:text-ink"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>

          <button
            onClick={() =>
              updateSlot(si, {
                ...slot,
                options: [...slot.options, { line: "", selected: slot.options.length === 0 }],
              })
            }
            className="mt-1 flex items-center gap-1.5 px-1 py-1.5 text-sm font-semibold text-muted hover:text-ink"
          >
            <Plus size={13} />
            Option
          </button>
        </div>
      ))}

      <button
        onClick={() => onChange([...slots, { name: "", options: [{ line: "", selected: true }] }])}
        className="flex items-center gap-1.5 px-1 py-2 text-[15px] font-bold"
      >
        <Plus size={15} strokeWidth={2.6} />
        Add slot
      </button>
    </div>
  );
}

/** Flat rows. A hierarchy of type sizes made these harder to read, not easier. */
function NutritionPanel({
  macros,
  isEstimated,
}: {
  macros: Macros;
  isEstimated: boolean;
}) {
  if (macros.calories === null && macros.proteinG === null) return null;

  return (
    <div className="rounded-[18px] bg-card p-4">
      <h2 className="eyebrow mb-2">Per serving</h2>
      <dl className="space-y-1">
        {NUTRIENTS.map(({ key, label, suffix }) => {
          const value = macros[key];
          return (
            <div key={key} className="flex justify-between text-[15px]">
              <dt className="text-muted">{label}</dt>
              <dd className="tabular-nums">
                {value === null ? "—" : `${Math.round(value)}${suffix}`}
              </dd>
            </div>
          );
        })}
      </dl>
      {isEstimated && (
        <p className="mt-2.5 border-t border-rule pt-2 text-xs text-muted">
          Added up from the ingredients
        </p>
      )}
    </div>
  );
}

/**
 * Free text, shown as numbered steps. One line is one step, which is why it's
 * quick to write and fine to leave empty.
 */
function MethodBlock({
  value,
  editing,
  onChange,
  onStartEditing,
}: {
  value: string;
  editing: boolean;
  onChange: (next: string) => void;
  onStartEditing: () => void;
}) {
  const steps = value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div>
      <h2 className="eyebrow mb-2 px-1">How &amp; notes</h2>

      {editing ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={14}
          placeholder={"Grill 6 min a side.\n400°F, 25 min.\nDon't crowd the pan."}
          className="field resize-y leading-relaxed"
        />
      ) : (
        <button
          onClick={onStartEditing}
          className="w-full rounded-[18px] border-[1.5px] border-transparent px-1 py-1 text-left hover:border-rule"
        >
          {steps.length === 0 ? (
            <span className="text-faint">Tap to write how you make it.</span>
          ) : (
            <ol className="space-y-3">
              {steps.map((step, index) => (
                <li key={index} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone text-xs font-bold tabular-nums text-muted">
                    {index + 1}
                  </span>
                  <span className="text-base leading-[23px] font-medium">{step}</span>
                </li>
              ))}
            </ol>
          )}
        </button>
      )}
    </div>
  );
}

/** Which part of the day this belongs to — sets where Today deals it. */
function MealPicker({ recipeId, value }: { recipeId: number; value: string | null }) {
  const [current, setCurrent] = useState(value);
  const [, startTransition] = useTransition();

  const choose = (key: string) => {
    const next = current === key ? null : key;
    setCurrent(next);
    startTransition(() => setMealPeriod(recipeId, next));
  };

  return (
    <div className="no-print -mx-5 mt-4 flex gap-2 overflow-x-auto px-5" role="group" aria-label="Meal">
      {MEAL_PERIODS.map(({ key, label }) => (
        <button
          key={key}
          onClick={() => choose(key)}
          aria-pressed={current === key}
          className={clsx("chip", current === key && "chip-on")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Calories on the left, Made it on the right — the end of the recipe. */
function MadeItBar({
  recipeId,
  calories,
  proteinG,
  madeToday,
}: {
  recipeId: number;
  calories: number | null;
  proteinG: number | null;
  madeToday: boolean;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="no-print mt-8 flex items-center justify-between gap-4">
      <div>
        {calories != null && (
          <>
            <p className="text-[26px] leading-7 font-bold tabular-nums">{Math.round(calories)}</p>
            <p className="text-xs font-semibold text-[#555]">
              kcal{proteinG != null && ` · ${Math.round(proteinG)} g protein`}
            </p>
          </>
        )}
      </div>
      <button
        onClick={() =>
          startTransition(() => (madeToday ? undoLastCook(recipeId) : logCook(recipeId)))
        }
        disabled={pending}
        className={clsx(
          "flex items-center gap-2 rounded-full px-6 py-3.5 text-[17px] leading-5 font-bold transition-colors",
          madeToday
            ? "border-[1.5px] border-rule bg-white text-ink"
            : "bg-ink text-white shadow-[0_6px_18px_rgba(28,27,25,0.18)]",
          pending && "opacity-60",
        )}
      >
        {pending ? <Loader2 size={16} className="animate-spin" /> : <Check size={17} strokeWidth={3} />}
        {madeToday ? "Made today" : "Made it"}
      </button>
    </div>
  );
}
