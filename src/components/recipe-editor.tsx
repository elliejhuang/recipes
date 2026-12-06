"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, Loader2, Plus, X } from "lucide-react";
import { clsx } from "clsx";
import {
  deleteRecipe,
  saveRecipe,
  type PhotoCrop,
  type RecipeInput,
  type RecipeKind,
} from "@/lib/actions";
import { estimateMacros, type LearnedFoods } from "@/lib/nutrition";
import { joinAmount, parseIngredientLine, splitAmount } from "@/lib/parse-ingredient";
import { selectedLines, type DraftSlot } from "@/lib/slots";
import { RecipeImage } from "./recipe-image";
import { shrinkPhoto } from "@/lib/shrink-photo";

/** Everything the editor carries, so nothing an import brought in is lost on save. */
export type EditorDraft = Omit<RecipeInput, "id" | "ingredientLines" | "slots" | "kind"> & {
  slots: DraftSlot[];
  kind: RecipeKind;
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
  mealPeriods: [],
  photoCrop: { x: 50, y: 50, zoom: 1 },
  kind: "formula",
  // A fresh recipe opens on one empty slot, waiting for its name.
  slots: [{ name: "", options: [] }],
};

// The Add screen's own labels — "Snack" here, where it names one recipe.
const MEALS = [
  { key: "breakfast", label: "Breakfast" },
  { key: "main", label: "Lunch & Dinner" },
  { key: "snack", label: "Snack" },
] as const;

const KINDS = [
  { key: "formula", label: "Formula" },
  { key: "recipe", label: "Recipe" },
] as const;

const CENTRE: PhotoCrop = { x: 50, y: 50, zoom: 1 };

const PILL = "rounded-full px-3.5 py-[7px] text-[15px] leading-[18px] border-[1.5px]";

/**
 * Add and Edit are the same screen: a photo (and where its circle crops), a
 * name, which meals it's for, then either the formula as slots of pills or —
 * for a recipe — a plain ingredient list. In a formula, tap a pill to choose it; tap the chosen one to
 * retype it (clear it to remove it); the dashed + adds another.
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
      // A recipe is one line per ingredient: whatever alternatives a formula
      // carried, only the chosen lines in each slot survive the switch.
      const slots =
        draft.kind === "recipe"
          ? draft.slots.map((s) => ({ ...s, options: s.options.filter((o) => o.selected) }))
          : draft.slots;
      const id = await saveRecipe({
        ...draft,
        id: recipeId,
        ingredientLines: selectedLines(slots),
        slots,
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
          className="flex items-center gap-1.5 rounded-full bg-ink px-5 py-[11px] text-[15px] leading-[18px] font-semibold text-white disabled:opacity-60"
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
              if (file) {
                setPhoto(file);
                // A new photo starts its circle in the middle again.
                set("photoCrop", CENTRE);
              }
              e.target.value = "";
            }}
          />
        </div>
      )}

      {shownPhoto && (
        <CropCircle
          src={shownPhoto}
          crop={draft.photoCrop ?? CENTRE}
          onChange={(crop) => set("photoCrop", crop)}
        />
      )}

      <div className="pt-5 pb-3">
        <input
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
          aria-label="Recipe name"
          placeholder="Recipe name"
          autoFocus={mode === "new"}
          className="w-full bg-transparent text-[32px] leading-[38px] font-bold tracking-[-0.022em] caret-faint outline-none placeholder:text-faint"
        />
      </div>

      <div className="-mx-5 mb-5 flex gap-2 overflow-x-auto px-5" role="group" aria-label="Meals">
        {MEALS.map(({ key, label }) => {
          const meals = draft.mealPeriods ?? [];
          const on = meals.includes(key);
          return (
            <button
              key={key}
              onClick={() =>
                set("mealPeriods", on ? meals.filter((m) => m !== key) : [...meals, key])
              }
              aria-pressed={on}
              className={clsx("chip", on && "chip-on")}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div
        role="radiogroup"
        aria-label="Kind"
        className="mb-4 flex w-fit rounded-full bg-stone p-[3px]"
      >
        {KINDS.map(({ key, label }) => (
          <button
            key={key}
            role="radio"
            aria-checked={draft.kind === key}
            onClick={() => set("kind", key)}
            className={clsx(
              "rounded-full px-4 py-[7px] text-sm leading-[18px] transition-colors",
              draft.kind === key
                ? "bg-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                : "font-semibold text-muted",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {draft.kind === "formula" ? (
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
      ) : (
        <IngredientList slots={draft.slots} onChange={(slots) => set("slots", slots)} />
      )}

      <div className="flex flex-col gap-[18px] pt-3.5 pb-10">
        <div className="flex items-center justify-between">
          {draft.kind === "formula" ? (
            <button
              onClick={() => {
                setFocusSlot(draft.slots.length);
                set("slots", [...draft.slots, { name: "", options: [] }]);
              }}
              className="flex items-center gap-1.5 text-[15px] leading-[18px] font-semibold"
            >
              <Plus size={14} strokeWidth={2.8} />
              Add slot
            </button>
          ) : (
            <span />
          )}
          {kcal != null && (
            <span className="text-sm leading-[18px] font-medium text-muted">
              ≈ {Math.round(kcal)} kcal
            </span>
          )}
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

/**
 * Where the photo's circle crops — the round version Today's wheel and the
 * Library show. Drag the photo inside the circle to move it; the slider zooms
 * in around wherever it's centred.
 */
function CropCircle({
  src,
  crop,
  onChange,
}: {
  src: string;
  crop: PhotoCrop;
  onChange: (crop: PhotoCrop) => void;
}) {
  const SIZE = 96;
  const drag = useRef<{ x: number; y: number; start: PhotoCrop } | null>(null);
  const clamp = (v: number) => Math.min(100, Math.max(0, v));

  return (
    <div className="mt-3 flex items-center gap-4 rounded-[18px] bg-card p-3">
      <div
        role="img"
        aria-label="Circle crop preview. Drag to move the photo."
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, start: crop };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          // Dragging the photo right brings more of its left side into the
          // circle, so the focus moves the opposite way to the finger. One
          // circle's width of drag crosses the whole photo at 1×.
          const per = 100 / (SIZE * d.start.zoom);
          onChange({
            ...d.start,
            x: clamp(d.start.x - (e.clientX - d.x) * per),
            y: clamp(d.start.y - (e.clientY - d.y) * per),
          });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDragStart={(e) => e.preventDefault()}
        className="relative shrink-0 cursor-grab touch-none overflow-hidden rounded-full bg-placeholder shadow-[0_0_0_2px_white,0_0_0_3.5px_var(--color-rule)] select-none active:cursor-grabbing"
        style={{ width: SIZE, height: SIZE }}
      >
        <RecipeImage src={src} sizes="192px" draggable={false} crop={crop} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <p className="text-sm leading-[18px] font-semibold">
          Circle crop
          <span className="block text-[13px] leading-4 font-medium text-muted">
            Drag the photo to place it
          </span>
        </p>
        <label className="flex items-center gap-2.5">
          <span className="sr-only">Zoom</span>
          <span aria-hidden className="text-[13px] font-semibold text-muted">−</span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => onChange({ ...crop, zoom: Number(e.target.value) })}
            className="h-1 min-w-0 flex-1 accent-ink"
          />
          <span aria-hidden className="text-[13px] font-semibold text-muted">+</span>
        </label>
      </div>
    </div>
  );
}

/**
 * One option: its amount as a small chip at the front ("¾ cup"), tapped to
 * type a new one, then the food — tap to pick it or unpick it, hold (or
 * double-click) to retype the whole line.
 */
function OptionPill({
  line,
  selected,
  editingAmount,
  onEditAmount,
  onAmountDone,
  onTap,
  onRetype,
}: {
  line: string;
  selected: boolean;
  editingAmount: boolean;
  onEditAmount: () => void;
  onAmountDone: (amount: string) => void;
  onTap: () => void;
  onRetype: () => void;
}) {
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  const { amount, rest } = splitAmount(line);
  const food = rest || parseIngredientLine(line).name || line;
  const chip = "rounded-full px-[9px] py-[3px] text-[13px] leading-[18px] font-semibold";

  return (
    <div
      className={clsx(
        "flex max-w-full items-center gap-1.5 rounded-full border-[1.5px] py-[4px] pr-3.5 pl-[4px] text-[15px] leading-[18px]",
        selected ? "border-ink bg-ink text-white" : "border-rule bg-white",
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
                : "bg-stone text-secondary"
              : clsx(
                  "border-[1.5px] border-dashed px-2 py-[1.5px]",
                  selected ? "border-white/40 text-white/70" : "border-strong text-muted",
                ),
          )}
        >
          {amount || "+ amount"}
        </button>
      )}
      <button
        onPointerDown={() => {
          held.current = false;
          cancelHold();
          hold.current = setTimeout(() => {
            held.current = true;
            onRetype();
          }, 450);
        }}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        onPointerCancel={cancelHold}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => !held.current && onTap()}
        onDoubleClick={onRetype}
        title={`${line} — hold to retype`}
        aria-pressed={selected}
        className={clsx(
          "min-w-0 truncate select-none [-webkit-touch-callout:none]",
          selected ? "font-semibold" : "font-medium",
        )}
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
        // Cleared: the option goes.
        onChange({ ...slot, options: slot.options.filter((_, i) => i !== typing) });
      }
    }
    setTyping(null);
  };

  return (
    <div
      className={clsx(
        "flex flex-col gap-2.5 rounded-[18px] p-3.5",
        empty ? "border-[1.5px] border-dashed border-strong" : "bg-card",
      )}
    >
      <input
        value={slot.name}
        onChange={(e) => onChange({ ...slot, name: e.target.value })}
        aria-label="Slot name"
        placeholder="Slot name"
        autoFocus={autoFocusName}
        className="w-full bg-transparent text-xs leading-[14px] font-semibold tracking-[0.04em] text-muted uppercase caret-ink outline-none placeholder:text-faint"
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
              onRetype={() => setTyping(i)}
              onTap={() => {
                onChange({
                  ...slot,
                  options: slot.options.map((o, j) => (j === i ? { ...o, selected: !o.selected } : o)),
                });
              }}
            />
          ),
        )}
        {typing === "new" ? (
          <PillInput initial="" onDone={commit} />
        ) : (
          <button
            onClick={() => setTyping("new")}
            aria-label={`Add an option${slot.name ? ` to ${slot.name}` : ""}`}
            className={clsx(PILL, "border-dashed border-strong px-[13px] font-semibold text-faint")}
          >
            +
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A recipe's ingredients, one per line: the amount as a chip you can retype,
 * then the food — tap it to retype the whole line, clear it to remove it.
 * Each line is still a one-option slot underneath, so a recipe can become a
 * formula later without losing anything.
 */
function IngredientList({
  slots,
  onChange,
}: {
  slots: DraftSlot[];
  onChange: (slots: DraftSlot[]) => void;
}) {
  // Every chosen line, slot by slot (a formula slot can have several);
  // empty slots (a fresh draft's waiting one) show nothing. Rows are keyed
  // "slot:option".
  const rows = slots.flatMap((slot, s) =>
    slot.options.flatMap((o, i) =>
      o.selected && o.line.trim() ? [{ index: `${s}:${i}`, s, i, line: o.line }] : [],
    ),
  );
  const [typing, setTyping] = useState<string | null>(rows.length ? null : "new");
  const [amountFor, setAmountFor] = useState<string | null>(null);

  const setLine = (s: number, i: number, line: string) =>
    onChange(
      slots.map((slot, j) =>
        j === s
          ? {
              ...slot,
              options: slot.options.length
                ? slot.options.map((o, k) => (k === i ? { ...o, line } : o))
                : [{ line, selected: true }],
            }
          : slot,
      ),
    );

  const remove = (s: number, i: number) =>
    onChange(
      slots
        .map((slot, j) => {
          if (j !== s) return slot;
          const options = slot.options.filter((_, k) => k !== i);
          // Unchosen alternatives don't show here, so a slot left with no
          // pick goes entirely.
          return options.some((o) => o.selected) ? { ...slot, options } : { ...slot, options: [] };
        })
        .filter((slot) => slot.options.length),
    );

  const commit = (value: string) => {
    const line = value.trim();
    const row = rows.find((r) => r.index === typing);
    if (typing === "new") {
      if (line) {
        // Fill the waiting empty slot first, if there is one.
        const empty = slots.findIndex((s) => !s.options.some((o) => o.line.trim()));
        if (empty >= 0) setLine(empty, 0, line);
        else onChange([...slots, { name: "", options: [{ line, selected: true }] }]);
      }
    } else if (row) {
      if (line) setLine(row.s, row.i, line);
      else remove(row.s, row.i);
    }
    setTyping(null);
  };

  const setAmount = (s: number, i: number, amount: string, line: string) => {
    setAmountFor(null);
    const { amount: before, rest } = splitAmount(line);
    if (amount.trim() !== before) setLine(s, i, joinAmount(amount, rest));
  };

  return (
    <div className="flex flex-col rounded-[18px] bg-card px-3.5 py-1.5">
      <span className="eyebrow pt-2 pb-1 leading-4">Ingredients</span>
      {rows.map(({ index, s, i, line }) => {
        if (typing === index) {
          return (
            <div key={index} className="py-1.5">
              <PillInput initial={line} onDone={commit} />
            </div>
          );
        }
        const { amount, rest } = splitAmount(line);
        const food = rest || parseIngredientLine(line).name || line;
        return (
          <div
            key={index}
            className="flex items-center gap-2.5 border-b border-rule py-2.5 text-[15px] leading-[18px] last:border-b-0"
          >
            {amountFor === index ? (
              <AmountChipInput
                initial={amount}
                food={food}
                onDone={(value) => setAmount(s, i, value, line)}
              />
            ) : (
              <button
                onClick={() => setAmountFor(index)}
                aria-label={amount ? `Amount of ${food}: ${amount}. Change it` : `Add an amount for ${food}`}
                className={clsx(
                  "shrink-0 rounded-full px-[9px] py-[3px] text-[13px] leading-[18px] font-semibold",
                  amount
                    ? "bg-white text-secondary"
                    : "border-[1.5px] border-dashed border-strong px-2 py-[1.5px] text-muted",
                )}
              >
                {amount || "+ amount"}
              </button>
            )}
            <button
              onClick={() => setTyping(index)}
              title={line}
              className="min-w-0 flex-1 truncate text-left font-semibold"
            >
              {food}
            </button>
          </div>
        );
      })}
      <div className="py-2">
        {typing === "new" ? (
          <PillInput initial="" onDone={commit} />
        ) : (
          <button
            onClick={() => setTyping("new")}
            className="flex items-center gap-1.5 py-1 text-[15px] leading-[18px] font-semibold"
          >
            <Plus size={14} strokeWidth={2.8} />
            Add ingredient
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
