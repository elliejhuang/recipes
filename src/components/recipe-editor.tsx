"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, Loader2, Plus, X } from "lucide-react";
import { clsx } from "clsx";
import { deleteRecipe, saveRecipe, type RecipeInput } from "@/lib/actions";
import { estimateMacros, type LearnedFoods } from "@/lib/nutrition";
import { joinAmount, parseIngredientLine, splitAmount } from "@/lib/parse-ingredient";
import { selectedLines, type DraftSlot } from "@/lib/slots";
import { RecipeImage } from "./recipe-image";
import { shrinkPhoto } from "@/lib/shrink-photo";

/** Everything the editor carries, so nothing an import brought in is lost on save. */
export type EditorDraft = Omit<RecipeInput, "id" | "ingredientLines" | "slots"> & {
  slots: DraftSlot[];
};

export const EMPTY_DRAFT: EditorDraft = {
  title: "",
  imageUrl: null,
  sourceUrl: null,
  sourceName: null,
  servings: 1,
  prepMinutes: null,
  cookMinutes: null,
  tags: [],
  method: "",
  notes: "",
  nutrition: null,
  nutritionSource: null,
  mealPeriod: null,
  // A fresh recipe opens on one empty slot, waiting for its name.
  slots: [{ name: "", options: [] }],
};

// The Add screen's own labels — "Snack" here, where it names one recipe.
const MEALS = [
  { key: "breakfast", label: "Breakfast" },
  { key: "main", label: "Lunch & dinner" },
  { key: "snack", label: "Snack" },
] as const;

const PILL = "rounded-full px-3.5 py-[7px] text-[15px] leading-[18px] border-[1.5px]";

/**
 * Add and Edit are the same screen: a photo, a name, the formula as slots of
 * pills, and which meal it's for. Tap a pill to choose it; tap the chosen one
 * to retype its amount (clear it to remove it); the dashed + adds another.
 */
export function RecipeEditor({
  initial,
  recipeId,
  coverUrl = null,
  uploadsEnabled,
  learnedFoods,
  mode,
  onClose,
  onSaved,
}: {
  initial: EditorDraft;
  recipeId?: number;
  /** The photo on screen now — an uploaded cover beats the source's image. */
  coverUrl?: string | null;
  uploadsEnabled: boolean;
  learnedFoods: LearnedFoods;
  mode: "new" | "edit" | "import";
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusSlot, setFocusSlot] = useState<number | null>(mode === "new" ? 0 : null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const shownPhoto = preview ?? coverUrl ?? draft.imageUrl ?? null;

  const set = <K extends keyof EditorDraft>(key: K, value: EditorDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const setSlot = (index: number, next: DraftSlot) =>
    set(
      "slots",
      draft.slots.map((s, i) => (i === index ? next : s)),
    );

  // A total from the recipe site, or one you typed in, stays authoritative;
  // anything else is added up live.
  const fixedTotal = draft.nutritionSource === "imported" || draft.nutritionSource === "manual";
  const kcal = useMemo(() => {
    if (fixedTotal && draft.nutrition?.calories != null) {
      return draft.nutrition.calories;
    }
    const estimate = estimateMacros(
      selectedLines(draft.slots).map(parseIngredientLine),
      draft.servings,
      learnedFoods,
    );
    return estimate.matched > 0 ? estimate.perServing.calories : null;
  }, [draft.slots, draft.servings, draft.nutrition, fixedTotal, learnedFoods]);

  const dirty =
    photo !== null || JSON.stringify(draft) !== JSON.stringify(initial);

  const close = () => {
    if (dirty && !confirm("Discard your changes?")) return;
    onClose();
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      const id = await saveRecipe({
        ...draft,
        id: recipeId,
        ingredientLines: selectedLines(draft.slots),
        slots: draft.slots,
        // Anything the source published stays; an estimate is recomputed from
        // whatever the slots now say.
        nutrition: fixedTotal ? draft.nutrition : null,
        nutritionSource: fixedTotal ? draft.nutritionSource : null,
      });

      if (photo) {
        const form = new FormData();
        form.set("recipeId", String(id));
        form.set("cover", "1");
        form.append("files", await shrinkPhoto(photo));
        try {
          const response = await fetch("/api/photos", { method: "POST", body: form });
          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            setError(data.error ?? "The recipe saved, but the photo didn't upload.");
          }
        } catch {
          setError("The recipe saved, but the photo didn't upload.");
        }
      }
      onSaved(id);
    });

  return (
    <div>
      <div className="-mt-1 mb-3.5 flex items-center justify-between">
        <button
          onClick={close}
          aria-label="Close"
          className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-stone"
        >
          <X size={16} strokeWidth={2.4} />
        </button>
        <button
          onClick={save}
          disabled={pending}
          className="flex items-center gap-1.5 rounded-full bg-ink px-5 py-[11px] text-[15px] leading-[18px] font-bold text-white disabled:opacity-60"
        >
          {pending && <Loader2 size={14} className="animate-spin" />}
          Save
        </button>
      </div>

      {(shownPhoto || uploadsEnabled) && (
        <div className="relative h-[190px] overflow-hidden rounded-3xl bg-placeholder sm:h-[300px]">
          {shownPhoto && (
            <RecipeImage src={shownPhoto} sizes="(max-width: 640px) 100vw, 640px" eager />
          )}
          {uploadsEnabled && (
            <button
              onClick={() => fileRef.current?.click()}
              className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-white/92 px-3 py-[7px] text-[13px] leading-4 font-semibold"
            >
              <Camera size={14} strokeWidth={2.2} />
              {shownPhoto ? "Change" : "Add photo"}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) setPhoto(file);
              e.target.value = "";
            }}
          />
        </div>
      )}

      <div className="pt-5 pb-4">
        <input
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
          aria-label="Recipe name"
          placeholder="Recipe name"
          autoFocus={mode === "new"}
          className="w-full bg-transparent text-[32px] leading-[38px] font-bold tracking-[-0.03em] caret-faint outline-none placeholder:text-faint"
        />
      </div>

      <div className="flex flex-col gap-2">
        {draft.slots.map((slot, index) => (
          <SlotCard
            key={index}
            slot={slot}
            autoFocusName={focusSlot === index}
            onChange={(next) => setSlot(index, next)}
          />
        ))}
      </div>

      <div className="flex flex-col gap-[18px] pt-3.5 pb-10">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              setFocusSlot(draft.slots.length);
              set("slots", [...draft.slots, { name: "", options: [] }]);
            }}
            className="flex items-center gap-1.5 text-[15px] leading-[18px] font-bold"
          >
            <Plus size={14} strokeWidth={2.8} />
            Add slot
          </button>
          {kcal != null && (
            <span className="text-sm leading-[18px] font-medium text-muted">
              ≈ {Math.round(kcal)} kcal
            </span>
          )}
        </div>

        <div className="-mx-5 flex gap-2 overflow-x-auto px-5" role="group" aria-label="Meal">
          {MEALS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => set("mealPeriod", draft.mealPeriod === key ? null : key)}
              aria-pressed={draft.mealPeriod === key}
              className={clsx("chip", draft.mealPeriod === key && "chip-on")}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-2">
          <span className="eyebrow leading-4">How &amp; notes</span>
          <textarea
            value={draft.method ?? ""}
            onChange={(e) => set("method", e.target.value)}
            placeholder="Cook the protein, warm the veg, pile it on rice."
            rows={3}
            className="field-sizing-content min-h-[96px] w-full resize-none rounded-[18px] bg-card px-4 py-3 text-base leading-[23px] font-medium outline-none placeholder:text-faint focus:ring-[1.5px] focus:ring-ink"
          />
        </label>

        {error && <p className="text-sm font-semibold text-[#a33]">{error}</p>}

        {mode === "new" && (
          <Link
            href="/recipes/import"
            className="self-start text-sm leading-[18px] font-semibold text-muted underline decoration-1 [text-underline-position:from-font]"
          >
            Paste a link instead
          </Link>
        )}
        {mode === "edit" && recipeId && (
          <button
            onClick={() => {
              if (confirm(`Delete "${draft.title || "this recipe"}"? This can't be undone.`)) {
                startTransition(() => void deleteRecipe(recipeId));
              }
            }}
            disabled={pending}
            className="self-start text-sm leading-[18px] font-semibold text-muted underline decoration-1 [text-underline-position:from-font]"
          >
            Delete recipe
          </button>
        )}
      </div>
    </div>
  );
}

/** What a pill says: the ingredient, not the amount. */
/**
 * One option: its amount as a small chip at the front ("¾ cup"), tapped to
 * type a new one, then the food, tapped to choose it (or, once chosen, to
 * retype the whole line).
 */
function OptionPill({
  line,
  selected,
  editingAmount,
  onEditAmount,
  onAmountDone,
  onTap,
}: {
  line: string;
  selected: boolean;
  editingAmount: boolean;
  onEditAmount: () => void;
  onAmountDone: (amount: string) => void;
  onTap: () => void;
}) {
  const { amount, rest } = splitAmount(line);
  const food = rest || parseIngredientLine(line).name || line;
  const chip = "rounded-full px-[9px] py-[3px] text-[13px] leading-[18px] font-semibold";

  return (
    <div
      className={clsx(
        "flex max-w-full items-center gap-1.5 rounded-full border-[1.5px] py-[4px] pr-3.5 pl-[4px] text-[15px] leading-[18px]",
        selected ? "border-ink bg-ink text-white" : "border-[#e4e0d8] bg-white",
      )}
    >
      {editingAmount ? (
        <AmountChipInput initial={amount} food={food} onDone={onAmountDone} />
      ) : (
        <button
          onClick={onEditAmount}
          aria-label={amount ? `Amount of ${food}: ${amount}. Change it` : `Add an amount for ${food}`}
          className={clsx(
            chip,
            "shrink-0",
            amount
              ? selected
                ? "bg-white/16 text-white"
                : "bg-stone text-[#555]"
              : clsx(
                  "border-[1.5px] border-dashed px-2 py-[1.5px]",
                  selected ? "border-white/40 text-white/70" : "border-[#c9c3b8] text-[#8c867b]",
                ),
          )}
        >
          {amount || "+ amount"}
        </button>
      )}
      <button
        onClick={onTap}
        title={line}
        aria-pressed={selected}
        className={clsx("min-w-0 truncate", selected ? "font-bold" : "font-medium")}
      >
        {food}
      </button>
    </div>
  );
}

function AmountChipInput({
  initial,
  food,
  onDone,
}: {
  initial: string;
  food: string;
  onDone: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone(initial);
      }}
      aria-label={`Amount of ${food}`}
      placeholder="100 g"
      size={Math.max(5, value.length + 1)}
      className="shrink-0 rounded-full bg-white px-[9px] py-[3px] text-[13px] leading-[18px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-faint"
    />
  );
}

function SlotCard({
  slot,
  autoFocusName,
  onChange,
}: {
  slot: DraftSlot;
  autoFocusName: boolean;
  onChange: (next: DraftSlot) => void;
}) {
  // Which pill is being typed into: an existing option's index, "new", or none.
  const [typing, setTyping] = useState<number | "new" | null>(null);
  const empty = slot.options.length === 0;
  // Which option's amount chip is being typed into.
  const [amountFor, setAmountFor] = useState<number | null>(null);

  const setAmount = (index: number, amount: string) => {
    setAmountFor(null);
    const option = slot.options[index];
    if (!option) return;
    const { amount: before, rest } = splitAmount(option.line);
    if (amount.trim() === before) return;
    onChange({
      ...slot,
      options: slot.options.map((o, i) =>
        i === index ? { ...o, line: joinAmount(amount, rest) } : o,
      ),
    });
  };

  const commit = (value: string) => {
    const line = value.trim();
    if (typing === "new") {
      if (line) onChange({ ...slot, options: [...slot.options, { line, selected: empty }] });
    } else if (typing !== null) {
      if (line) {
        onChange({
          ...slot,
          options: slot.options.map((o, i) => (i === typing ? { ...o, line } : o)),
        });
      } else {
        // Cleared: the option goes, and if it was the chosen one the first
        // remaining option takes its place.
        const options = slot.options.filter((_, i) => i !== typing);
        if (slot.options[typing]?.selected && options.length) {
          options[0] = { ...options[0], selected: true };
        }
        onChange({ ...slot, options });
      }
    }
    setTyping(null);
  };

  return (
    <div
      className={clsx(
        "flex flex-col gap-2.5 rounded-[18px] p-3.5",
        empty ? "border-[1.5px] border-dashed border-[#d3ccbf]" : "bg-card",
      )}
    >
      <input
        value={slot.name}
        onChange={(e) => onChange({ ...slot, name: e.target.value })}
        aria-label="Slot name"
        placeholder="Slot name"
        autoFocus={autoFocusName}
        className="w-full bg-transparent text-xs leading-[14px] font-bold tracking-[0.04em] text-[#8c867b] uppercase caret-ink outline-none placeholder:text-faint"
      />
      <div className="flex flex-wrap gap-2">
        {slot.options.map((option, i) =>
          typing === i ? (
            <PillInput key={i} initial={option.line} onDone={commit} />
          ) : (
            <OptionPill
              key={i}
              line={option.line}
              selected={option.selected}
              editingAmount={amountFor === i}
              onEditAmount={() => setAmountFor(i)}
              onAmountDone={(amount) => setAmount(i, amount)}
              onTap={() =>
                option.selected
                  ? setTyping(i)
                  : onChange({
                      ...slot,
                      options: slot.options.map((o, j) => ({ ...o, selected: j === i })),
                    })
              }
            />
          ),
        )}
        {typing === "new" ? (
          <PillInput initial="" onDone={commit} />
        ) : (
          <button
            onClick={() => setTyping("new")}
            aria-label={`Add an option${slot.name ? ` to ${slot.name}` : ""}`}
            className={clsx(PILL, "border-dashed border-[#c9c3b8] px-[13px] font-semibold text-[#a8a39a]")}
          >
            +
          </button>
        )}
      </div>
    </div>
  );
}

function PillInput({ initial, onDone }: { initial: string; onDone: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") onDone(initial);
      }}
      placeholder="120 g salmon"
      className={clsx(PILL, "w-44 border-ink bg-white font-medium outline-none")}
    />
  );
}
