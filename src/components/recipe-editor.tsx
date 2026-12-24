"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { Camera, Loader2, Plus, X } from "lucide-react";
import { clsx } from "clsx";
import {
  deleteRecipe,
  saveRecipe,
  type PhotoCrop,
  type RecipeInput,
} from "@/lib/actions";
import { estimateMacros, type LearnedFoods } from "@/lib/nutrition";
import { joinAmount, parseIngredientLine, splitAmount } from "@/lib/parse-ingredient";
import { selectedLines, type DraftSlot } from "@/lib/slots";
import { RecipeImage } from "./recipe-image";
import { leaveAfterSave, uploadCoverPhoto } from "@/lib/photo-upload";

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
  mealPeriods: [],
  photoCrop: { x: 50, y: 50, zoom: 1 },
  slots: [],
};

// The Add screen's own labels — "Snack" here, where it names one recipe.
const MEALS = [
  { key: "breakfast", label: "Breakfast" },
  // Feedback r6: two chips for one shared pool, so they go on and off together.
  { key: "main", label: "Lunch" },
  { key: "main", label: "Dinner" },
  { key: "snack", label: "Snack" },
] as const;

const CENTRE: PhotoCrop = { x: 50, y: 50, zoom: 1 };

/** The cover photo's hidden file input — a `photoMenu`'s "Add photo" is a `<label htmlFor>` to this. */
export const COVER_PHOTO_INPUT_ID = "recipe-cover-photo";

const PILL = "rounded-full px-3.5 py-[7px] text-[15px] leading-[18px] border-[1.5px]";

/**
 * Add and Edit are the same screen: a photo (and where its circle crops), a
 * name, which meals it's for, then the ingredients — any of which can carry
 * swaps — and how you make it.
 */
export function RecipeEditor({
  initial,
  recipeId,
  coverUrl = null,
  uploadsEnabled,
  learnedFoods,
  mode,
  header,
  photoMenu,
  belowPhoto,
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
  /** Shown under the top bar: on the New screen, the ways to bring a recipe in. */
  header?: ReactNode;
  /**
   * The same ways to bring a recipe in, but meant for inside the empty photo
   * box on a phone — centred, left-aligned, "Add photo" among them. Shown in
   * place of the floating "Add photo" button until there's a photo. Its own
   * "Add photo" should be a `<label htmlFor={COVER_PHOTO_INPUT_ID}>`, so it
   * opens the box's own file picker without reaching for a ref.
   */
  photoMenu?: ReactNode;
  /** Shown right under the photo box, before the title — on the New screen
   *  (phone), the "Import recipe" link. */
  belowPhoto?: ReactNode;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const shownPhoto = preview ?? coverUrl ?? draft.imageUrl ?? null;

  const set = <K extends keyof EditorDraft>(key: K, value: EditorDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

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
      if (!draft.mealPeriods?.length) {
        setError("Pick at least one tag — Breakfast, Lunch, Dinner or Snack.");
        return;
      }

      let id: number;
      try {
        id = await saveRecipe({
          ...draft,
          id: recipeId ?? savedId ?? undefined,
          ingredientLines: selectedLines(draft.slots),
          slots: draft.slots,
          // Anything the source published stays; an estimate is recomputed
          // from whatever the slots now say.
          nutrition: fixedTotal ? draft.nutrition : null,
          nutritionSource: fixedTotal ? draft.nutritionSource : null,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't save that recipe.");
        return;
      }

      if (photo) {
        const uploadError = await uploadCoverPhoto(id, photo);
        if (!leaveAfterSave(uploadError)) {
          // The recipe is saved; stay here so the message can be read, and
          // remember its id so saving again updates it rather than adding a copy.
          setSavedId(id);
          setError(uploadError);
          return;
        }
      }
      onSaved(id);
    });

  return (
    <div className={clsx(mode === "new" && "pt-5 sm:pt-0")}>
      {/* Phone-only note: redundant on the New screen, where Close has no
          other reason to exist and Save was already a full-width button of
          its own below — dropped there instead of leaving an empty gap. Kept
          on phone for Edit too, now that Save there is this hugging button
          rather than the bottom one. */}
      <div
        className={clsx(
          "-mt-1 mb-3.5 flex items-center justify-between",
        )}
      >
        <button
          onClick={close}
          aria-label="Close"
          className="icon-btn"
        >
          <X size={20} strokeWidth={1.75} />
        </button>
        <button
          onClick={save}
          disabled={pending}
          className={clsx(
            "items-center gap-1.5 rounded-full bg-ink px-5 py-[11px] text-[15px] leading-[18px] font-semibold text-white disabled:opacity-60",
            mode === "edit" ? "flex" : "hidden sm:flex",
          )}
        >
          {pending && <Loader2 size={14} className="animate-spin" />}
          Save
        </button>
      </div>

      {header}

      {(shownPhoto || uploadsEnabled) && (
        <div className={clsx("relative overflow-hidden rounded-2xl bg-placeholder sm:h-[300px] sm:rounded-3xl", mode === "new" ? "h-24" : "h-[190px]")}>
          {shownPhoto && (
            <RecipeImage src={shownPhoto} sizes="(max-width: 640px) 100vw, 640px" eager />
          )}
          {!shownPhoto && photoMenu}
          {uploadsEnabled && (
            <button
              onClick={() => fileRef.current?.click()}
              className={clsx(
                "absolute right-3 bottom-3 items-center gap-1.5 rounded-full bg-white/92 px-3 py-[7px] text-[13px] leading-4 font-semibold",
                !shownPhoto && photoMenu ? "hidden sm:flex" : "flex",
              )}
            >
              <Camera size={14} strokeWidth={2.2} />
              {shownPhoto ? "Change" : "Add photo"}
            </button>
          )}
          <input
            ref={fileRef}
            id={COVER_PHOTO_INPUT_ID}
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

      {belowPhoto}

      {shownPhoto && (
        <CropCircle
          src={shownPhoto}
          crop={draft.photoCrop ?? CENTRE}
          onChange={(crop) => set("photoCrop", crop)}
        />
      )}

      <div className="pt-5 pb-4">
        <input
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
          aria-label="Recipe name"
          placeholder="Recipe name"
          autoFocus={mode === "new"}
          className="w-full bg-transparent text-[32px] leading-[38px] font-bold tracking-[-0.022em] caret-faint outline-none placeholder:text-faint"
        />
      </div>

      <div className="-mx-5 mb-5 px-5">
        <span className="eyebrow mb-2 block leading-4">Meal</span>
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Meals">
          {MEALS.map(({ key, label }) => {
            const meals = draft.mealPeriods ?? [];
            const on = meals.includes(key);
            return (
              <button
                key={label}
                onClick={() =>
                  set("mealPeriods", on ? meals.filter((m) => m !== key) : [...meals, key])
                }
                aria-pressed={on}
                // Phone-only note: same corner radius as .field (the text
                // inputs), rather than .chip's own full pill — back to the
                // pill shape at sm+, where .chip is also how the desktop
                // header's Scan photo/Paste text/Paste link read.
                className={clsx("chip rounded-[14px] sm:rounded-full", on && "chip-on")}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <IngredientsEditor
        slots={draft.slots}
        onChange={(slots) => set("slots", slots)}
      />

      <div className="flex flex-col gap-[18px] pt-3.5 pb-10">
        {kcal != null && (
          <span className="self-end text-sm leading-[18px] font-medium text-muted">
            ≈ {Math.round(kcal)} kcal
          </span>
        )}

        <label className="flex flex-col gap-2">
          <span className="eyebrow leading-4">Notes</span>
          <textarea
            value={draft.method ?? ""}
            onChange={(e) => set("method", e.target.value)}
            placeholder="Cook the protein, warm the veg, pile it on rice."
            rows={3}
            className="field-sizing-content min-h-[96px] w-full resize-none rounded-[18px] bg-card px-4 py-3 text-base leading-[23px] font-medium outline-none placeholder:text-faint focus:ring-[1.5px] focus:ring-ink"
          />
        </label>

        {error && <p className="text-sm font-semibold text-[#a33]">{error}</p>}

        <button
          onClick={save}
          disabled={pending}
          className={clsx("btn btn-primary w-full", mode === "edit" ? "hidden" : "sm:hidden")}
        >
          {pending && <Loader2 size={14} className="animate-spin" />}
          Save
        </button>

        {mode === "edit" &&
          recipeId &&
          (confirmingDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-sm leading-[18px] font-semibold text-warn">Delete this recipe?</span>
              <button
                onClick={() => startTransition(() => void deleteRecipe(recipeId))}
                disabled={pending}
                className="rounded-full bg-warn px-3.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-60"
              >
                Yes, delete
              </button>
              <button
                onClick={() => setConfirmingDelete(false)}
                disabled={pending}
                className="rounded-full bg-stone px-3.5 py-1.5 text-[13px] font-semibold"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmingDelete(true)}
              disabled={pending}
              className="self-start text-sm leading-[18px] font-semibold text-warn underline decoration-1 [text-underline-position:from-font]"
            >
              Delete recipe
            </button>
          ))}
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

/** The food alone, for labels: "120 g chicken thigh" → "chicken thigh". */
const foodOf = (line: string) => parseIngredientLine(line).name || line.trim();

/**
 * The ingredients. A plain one is a row: its amount as a chip, then the food —
 * tap it to retype, clear it to remove it — and Swap, to add something that
 * could go in its place. One with swaps becomes a row of pills: tap a pill to put it in or take it out (any number, or none), hold it
 * to retype, and the dashed + adds another swap. Take the swaps away and it's
 * a row again.
 */
function IngredientsEditor({
  slots,
  onChange,
}: {
  slots: DraftSlot[];
  onChange: (slots: DraftSlot[]) => void;
}) {
  // What's being typed into: "s:i" for a line that's there, "s:new" for a
  // new swap on ingredient s.
  const [typing, setTyping] = useState<string | null>(null);
  const [amountFor, setAmountFor] = useState<string | null>(null);
  // The always-there field at the bottom, for the next ingredient.
  const [newLine, setNewLine] = useState("");

  const setSlot = (s: number, next: DraftSlot | null) =>
    onChange(
      next
        ? slots.map((slot, j) => (j === s ? next : slot))
        : slots.filter((_, j) => j !== s),
    );

  /** A line typed into the field at the bottom becomes a new ingredient. */
  const addIngredient = (value: string) => {
    const line = value.trim();
    if (line) onChange([...slots, { name: "", options: [{ line, selected: true }] }]);
  };

  const commit = (value: string) => {
    const line = value.trim();
    const key = typing;
    setTyping(null);
    if (!key) return;
    const [sPart, iPart] = key.split(":");
    const s = Number(sPart);
    const slot = slots[s];
    if (!slot) return;

    if (iPart === "new") {
      if (!line) return;
      // A swap starts out not chosen: it's there for when you want it.
      setSlot(s, { ...slot, options: [...slot.options, { line, selected: false }] });
      return;
    }

    const i = Number(iPart);
    const old = slot.options[i];
    if (!old) return;
    if (line) {
      setSlot(s, {
        ...slot,
        options: slot.options.map((o, k) => (k === i ? { ...o, line } : o)),
      });
      return;
    }
    // Cleared: the line goes. Down to one, it's a plain ingredient again —
    // and in the recipe.
    const options = slot.options.filter((_, k) => k !== i);
    if (!options.length) return setSlot(s, null);
    setSlot(s, {
      ...slot,
      options: options.length === 1 ? [{ ...options[0], selected: true }] : options,
    });
  };

  const setAmount = (s: number, i: number, amount: string) => {
    setAmountFor(null);
    const slot = slots[s];
    const option = slot?.options[i];
    if (!option) return;
    const { amount: before, rest } = splitAmount(option.line);
    if (amount.trim() === before) return;
    setSlot(s, {
      ...slot,
      options: slot.options.map((o, k) => (k === i ? { ...o, line: joinAmount(amount, rest) } : o)),
    });
  };

  const toggle = (s: number, i: number) => {
    const slot = slots[s];
    setSlot(s, {
      ...slot,
      options: slot.options.map((o, k) => (k === i ? { ...o, selected: !o.selected } : o)),
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow leading-4">Ingredients</span>
      <div className="flex flex-col rounded-[18px] bg-card px-3.5 py-1.5">
      {slots.map((slot, s) => {
        if (!slot.options.length) return null;

        if (slot.options.length > 1) {
          return (
            <div key={s} className="border-b border-rule py-3">
              <div className="flex flex-wrap gap-2">
                {slot.options.map((option, i) =>
                  typing === `${s}:${i}` ? (
                    <PillInput key={i} initial={option.line} onDone={commit} />
                  ) : (
                    <OptionPill
                      key={i}
                      line={option.line}
                      selected={option.selected}
                      editingAmount={amountFor === `${s}:${i}`}
                      onEditAmount={() => setAmountFor(`${s}:${i}`)}
                      onAmountDone={(amount) => setAmount(s, i, amount)}
                      onRetype={() => setTyping(`${s}:${i}`)}
                      onTap={() => toggle(s, i)}
                    />
                  ),
                )}
                {typing === `${s}:new` ? (
                  <PillInput initial="" onDone={commit} />
                ) : (
                  <button
                    onClick={() => setTyping(`${s}:new`)}
                    aria-label={`Add another swap for ${foodOf(slot.options[0].line)}`}
                    className={clsx(PILL, "border-dashed border-strong px-[13px] font-semibold text-faint")}
                  >
                    +
                  </button>
                )}
              </div>
            </div>
          );
        }

        const [option] = slot.options;
        const { amount, rest } = splitAmount(option.line);
        const food = rest || parseIngredientLine(option.line).name || option.line;
        return (
          <div key={s} className="flex flex-col gap-2 border-b border-rule py-2.5">
            {typing === `${s}:0` ? (
              <PillInput initial={option.line} onDone={commit} />
            ) : (
              <div className="flex items-center gap-2.5 text-[15px] leading-[18px]">
                {amountFor === `${s}:0` ? (
                  <AmountChipInput
                    initial={amount}
                    food={food}
                    onDone={(value) => setAmount(s, 0, value)}
                  />
                ) : (
                  <button
                    onClick={() => setAmountFor(`${s}:0`)}
                    aria-label={amount ? `Amount of ${food}: ${amount}. Change it` : `Add an amount for ${food}`}
                    className={clsx(
                      "shrink-0 text-[13px] leading-[18px] font-semibold",
                      amount ? "text-muted" : "text-faint sm:underline sm:decoration-dashed sm:underline-offset-2",
                    )}
                  >
                    {amount ? (
                      amount
                    ) : (
                      <>
                        <span className="hidden sm:inline">+ amount</span>
                        <span
                          aria-hidden="true"
                          className="inline-block h-[13px] w-7 border-b border-dashed border-strong align-[-3px] sm:hidden"
                        />
                      </>
                    )}
                  </button>
                )}
                <button
                  onClick={() => setTyping(`${s}:0`)}
                  title={option.line}
                  className={clsx(
                    "min-w-0 flex-1 truncate text-left font-semibold",
                    !option.selected && "text-faint line-through",
                  )}
                >
                  {food}
                </button>
                {typing !== `${s}:new` && (
                  <button
                    onClick={() => setTyping(`${s}:new`)}
                    aria-label={`Add a swap for ${food}`}
                    className="shrink-0 px-[13px] py-[3px] text-[15px] leading-[18px] font-semibold text-faint"
                  >
                    +
                  </button>
                )}
              </div>
            )}
            {typing === `${s}:new` && (
              <PillInput initial="" placeholder={`Instead of ${food}…`} onDone={commit} />
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-1.5 py-2">
        <Plus size={14} strokeWidth={2.8} className="hidden shrink-0 text-faint sm:block" />
        <input
          value={newLine}
          onChange={(e) => setNewLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addIngredient(newLine);
            setNewLine("");
          }}
          placeholder="Add ingredient"
          className="w-full bg-transparent text-[15px] leading-[18px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-faint"
        />
      </div>
      </div>
    </div>
  );
}

/**
 * Typing a swap in or retyping one: plain inline text, not yet the pill it
 * becomes the moment it's done — a pill shape mid-edit reads as something
 * already committed, when it's still just being written.
 */
function PillInput({
  initial,
  placeholder = "120 g salmon",
  onDone,
}: {
  initial: string;
  placeholder?: string;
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
      placeholder={placeholder}
      className="w-44 bg-transparent py-[7px] text-[15px] leading-[18px] font-medium text-ink outline-none placeholder:text-faint"
    />
  );
}
