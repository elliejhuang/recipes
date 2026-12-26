"use client";

/**
 * Feedback r9: "All of those functionalities should be in the bottom sheet". What the "Photo, meals and more" page did,
 * as small sheets that open over the recipe sheet: its photo, its meals, and deleting it.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { clsx } from "clsx";
import { setPhotoCrop, setPlate, type PhotoCrop } from "@/lib/actions";
import { uploadCoverPhoto } from "@/lib/photo-upload";
import { PLATES, PLATE_LABEL, type PlateName } from "@/lib/plates";
import { turnCrop, turnPhoto } from "@/lib/turn-photo";
import { useFocusTrap } from "./deck/use-focus-trap";
import { FoodIcon } from "./food-icons";
import { CENTRE, PhotoCropper } from "./photo-crop";
import { Rim } from "./plate";

/** Fills the sheet it opens over (which is transformed, so `absolute` is all it needs). */
function EditSheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useFocusTrap(panel);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  return (
    <div className="absolute inset-0 z-20 flex items-end" onClick={(e) => !panel.current?.contains(e.target as Node) && onClose()}>
      <div aria-hidden className="fade-in absolute inset-0 bg-black/25" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // Or the recipe sheet underneath would close with it.
          e.stopPropagation();
          onClose();
        }}
        className="sheet-up relative max-h-full w-full overflow-y-auto rounded-t-[28px] bg-white px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-ink outline-none"
      >
        <div className="flex items-center justify-between">
          <h3 id={id} className="text-[17px] leading-6 font-semibold">{title}</h3>
          <button type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className="-mr-3 flex size-11 items-center justify-center rounded-full hover:opacity-60">
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The nine plates, small, in a row that scrolls sideways. */
function PlatePicker({ value, onChange }: { value: PlateName; onChange(plate: PlateName): void }) {
  const row = useRef<HTMLDivElement>(null);
  // Opens with the plate it's on in view. The row itself is scrolled, so the sheet stays where it is.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2;
  }, []);
  return (
    <div ref={row} role="radiogroup" aria-label="Plate" className="relative -mx-5 flex gap-3 self-stretch overflow-x-auto px-5 py-1.5 [scrollbar-width:none]">
      {PLATES.map((name) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={name === value}
          aria-label={PLATE_LABEL[name]}
          onClick={() => onChange(name)}
          className={clsx("relative size-14 shrink-0 rounded-full", name === value ? "shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-ink)]" : "shadow-[0_0_0_1px_var(--color-rule)]")}
        >
          <Rim name={name} />
        </button>
      ))}
    </div>
  );
}

export function PhotoSheet({ recipeId, src, crop, plate, uploads, onSaved, onClose }: { recipeId: number; src: string | null; crop: PhotoCrop; plate: PlateName; uploads: boolean; onSaved(): Promise<void>; onClose(): void }) {
  const [at, setAt] = useState(crop);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [on, setOn] = useState(plate);
  // The photo as it was before any turns, so turning it all the way round loses nothing.
  const unturned = useRef<{ photo: Blob; quarters: number } | null>(null);
  const [turning, setTurning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.url)), [picked]);
  const shown = picked?.url ?? src;

  const turn = async () => {
    if (!shown) return;
    setTurning(true);
    setError(null);
    try {
      const from = unturned.current ?? { photo: picked?.file ?? (await (await fetch(shown)).blob()), quarters: 0 };
      const quarters = (from.quarters + 1) % 4;
      const file = await turnPhoto(from.photo, quarters);
      unturned.current = { photo: from.photo, quarters };
      setPicked({ file, url: URL.createObjectURL(file) });
      setAt(turnCrop);
    } catch {
      setError("This photo can’t be turned. Choose it again from your phone.");
    } finally {
      setTurning(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const failed = picked && (await uploadCoverPhoto(recipeId, picked.file, fetch, "Couldn’t upload that photo. Try again."));
      if (failed) return setError(failed);
      if (shown) await setPhotoCrop(recipeId, at);
      if (on !== plate) await setPlate(recipeId, on);
      await onSaved();
      onClose();
    } catch {
      setError("Couldn’t save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <EditSheet title="Photo" onClose={onClose}>
      <div className="flex flex-col items-center gap-3 pt-4">
        {shown && <PhotoCropper src={shown} crop={at} onChange={setAt} size={186} plate={on} onTurn={uploads ? () => void turn() : undefined} turning={turning || saving} />}
        <PlatePicker value={on} onChange={setOn} />
        {uploads && (
          <>
            <button type="button" onClick={() => input.current?.click()} disabled={saving} className="btn w-full border-transparent bg-stone">
              <Camera aria-hidden size={18} strokeWidth={1.75} />
              {shown ? "Choose another photo" : "Choose a photo"}
            </button>
            <input
              ref={input}
              type="file"
              accept="image/*"
              aria-label="Photo file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                unturned.current = null;
                setPicked({ file, url: URL.createObjectURL(file) });
                setAt(CENTRE);
              }}
            />
          </>
        )}
        {error && <p role="alert" className="text-[13px] leading-5 text-warn">{error}</p>}
        {(shown || on !== plate) && (
          <button type="button" onClick={() => void save()} disabled={saving || turning} className="btn btn-primary w-full">
            {saving && <Loader2 aria-hidden size={16} className="animate-spin" />}
            {shown ? "Save photo" : "Save plate"}
          </button>
        )}
      </div>
    </EditSheet>
  );
}

const MEALS = [
  { period: "breakfast", label: "Breakfast", icon: "breakfast" },
  // Two chips for one shared pool, so they go on and off together.
  { period: "main", label: "Lunch", icon: "lunch" },
  { period: "main", label: "Dinner", icon: "dinner" },
  { period: "snack", label: "Snack", icon: "snack" },
] as const;

export function MealsSheet({ value, onChange, onClose }: { value: string[]; onChange(next: string[]): void; onClose(): void }) {
  return (
    <EditSheet title="Meals" onClose={onClose}>
      <div role="group" aria-label="Meals" className="flex flex-wrap gap-2 pt-3">
        {MEALS.map(({ period, label, icon }) => {
          const on = value.includes(period);
          return (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              // With no meal at all it would drop off the wheel, so the last one stays.
              disabled={on && value.length === 1}
              onClick={() => onChange(on ? value.filter((p) => p !== period) : [...value, period])}
              className={clsx("chip gap-2 pl-3", on && "chip-on")}
            >
              <FoodIcon name={icon} size={24} onFig={on} />
              {label}
            </button>
          );
        })}
      </div>
      <p className="pt-3 text-[13px] leading-5 text-secondary">Lunch and dinner go together. Keep at least one.</p>
    </EditSheet>
  );
}

export function DeleteSheet({ onDelete, onClose }: { onDelete(): Promise<void>; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  return (
    <EditSheet title="Delete this recipe?" onClose={onClose}>
      <p className="pt-1 text-[15px] leading-[22px] text-secondary">Its photos and steps go too, for good.</p>
      <div className="flex flex-col gap-2 pt-5">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onDelete();
            setBusy(false);
          }}
          className="btn w-full border-transparent bg-warn text-white hover:bg-warn/90"
        >
          Delete recipe
        </button>
        <button type="button" disabled={busy} onClick={onClose} className="btn w-full border-transparent bg-stone">
          Keep it
        </button>
      </div>
    </EditSheet>
  );
}
