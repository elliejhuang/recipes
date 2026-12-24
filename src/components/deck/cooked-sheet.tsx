"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, Star, X } from "lucide-react";
import { clsx } from "clsx";
import { shrinkPhoto } from "@/lib/shrink-photo";
import { useFocusTrap } from "./use-focus-trap";
import type { CookedMeal } from "@/lib/plan/types";

export type CookedActions = {
  /** rating null = not rated; a note can be saved on its own. */
  rate(mealId: number, rating: number | null, note: string): Promise<void>;
  saveToWheel(mealId: number): Promise<void>;
  /** Uploads a photo to the recipe and returns its URL. `replace` makes it the one shown. Defaults to POST /api/photos. */
  uploadPhoto?(recipeId: number, file: File, replace: boolean): Promise<string>;
};

export async function uploadToRecipe(recipeId: number, file: File, replace: boolean): Promise<string> {
  const form = new FormData();
  form.set("recipeId", String(recipeId));
  if (replace) {
    form.set("cover", "1");
    form.set("resetCrop", "1"); // the old photo's circle means nothing on a new one
  }
  form.append("files", await shrinkPhoto(file));
  const res = await fetch("/api/photos", { method: "POST", body: form });
  const json = (await res.json().catch(() => null)) as { photos?: { url: string }[]; error?: string } | null;
  if (!res.ok || !json?.photos?.[0]) throw new Error(json?.error ?? "Upload failed.");
  return json.photos[0].url;
}

/**
 * After a meal is made: a photo, a 1 to 5 rating, a note, and whether it joins
 * the wheel. A light sheet over a light backdrop. Done saves what changed.
 */
export function CookedSheet({
  meal,
  actions,
  onClose,
}: {
  meal: CookedMeal;
  actions: CookedActions;
  onClose(): void;
}) {
  const [photo, setPhoto] = useState<string | null>(meal.photoUrl);
  const [busy, setBusy] = useState<"photo" | "save" | null>(null);
  const [rating, setRating] = useState(meal.rating ?? 0);
  const [note, setNote] = useState(meal.note ?? "");
  const [wheel, setWheel] = useState(meal.inRotation);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const saveRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && void saveRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useFocusTrap(panel);

  const rate = (n: number) => {
    pickStars(n);
    setTimeout(() => panel.current?.querySelector<HTMLElement>(`[role=radio][data-n="${n}"]`)?.focus(), 0);
  };

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setBusy("photo");
    try {
      setPhoto(await (actions.uploadPhoto ?? uploadToRecipe)(meal.recipeId, f, photo !== null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t add that photo.");
    } finally {
      setBusy(null);
    }
  }

  // Stars are saved as they're tapped, one after another, so closing the app before Done doesn't lose them.
  const stars = useRef({ saved: meal.rating ?? 0, queue: Promise.resolve() });
  function pickStars(n: number) {
    setRating(n);
    const { mealId, note: savedNote } = meal;
    stars.current.queue = stars.current.queue
      .then(() => actions.rate(mealId, n > 0 ? n : null, savedNote ?? ""))
      // Done tries again, and says so if that fails too.
      .then(() => void (stars.current.saved = n), () => {});
  }

  const saving = useRef(false);
  async function save() {
    // Esc or a backdrop tap while Done is already saving would save twice.
    if (saving.current) return;
    saving.current = true;
    setError(null);
    setBusy("save");
    try {
      // A note alone is worth keeping: don't make a rating the price of saving it.
      await stars.current.queue;
      if (rating !== stars.current.saved || note.trim() !== (meal.note ?? "")) {
        await actions.rate(meal.mealId, rating > 0 ? rating : null, note);
      }
      if (wheel && !meal.inRotation) await actions.saveToWheel(meal.mealId);
      onClose();
    } catch {
      saving.current = false;
      setError("Couldn’t save that. Try again.");
      setBusy(null);
    }
  }

  useEffect(() => {
    saveRef.current = save;
  });

  return (
    <div className="fixed inset-0 z-40">
      <div aria-hidden onClick={() => void save()} className="fade-in absolute inset-0 bg-white/60 backdrop-blur-sm" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Cooked"
        tabIndex={-1}
        className="sheet-up absolute inset-x-0 bottom-0 mx-auto max-w-md rounded-t-[28px] border border-b-0 border-black/[0.06] bg-white px-6 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(0,0,0,0.08)] outline-none"
      >
        <div className="-mt-0.5 flex min-h-11 items-center pr-12">
          <div className="min-w-0">
            <h2 className="text-[20px] leading-7 font-medium text-ink">How did it go?</h2>
            <p className="truncate text-[13px] leading-5 text-secondary">{meal.title}</p>
          </div>
          <button
            type="button"
            onClick={() => void save()}
            aria-label="Save and close"
            className="icon-btn !absolute right-4 top-4"
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3">
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" className="size-12 shrink-0 rounded-2xl border border-black/[0.06] object-cover" />
          )}
          <button
            type="button"
            onClick={() => file.current?.click()}
            disabled={busy === "photo"}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-stone px-5 text-[15px] font-medium text-ink hover:bg-pill disabled:opacity-50"
          >
            <Camera size={20} strokeWidth={1.75} />
            {busy === "photo" ? "Adding…" : photo ? "Change photo" : "Add photo"}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>

        <div role="radiogroup" aria-label="Rating" className="mt-4 flex justify-between px-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              data-n={n}
              aria-checked={rating === n}
              aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
              tabIndex={n === (rating || 1) ? 0 : -1}
              onClick={() => pickStars(rating === n ? 0 : n)}
              onKeyDown={(e) => {
                const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                rate(Math.min(5, Math.max(1, n + d)));
              }}
              className="inline-flex size-11 items-center justify-center rounded-full hover:bg-stone"
            >
              <Star
                size={24}
                strokeWidth={1.75}
                className={clsx(n <= rating ? "fill-ink text-ink" : "text-faint")}
              />
            </button>
          ))}
        </div>

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          aria-label="Note"
          placeholder="Add a note"
          className="field mt-2 resize-none text-[15px] leading-5"
        />

        <button
          type="button"
          role="switch"
          aria-checked={wheel}
          onClick={() => setWheel(!wheel)}
          className="mt-4 flex h-12 w-full items-center justify-between gap-3 rounded-full border border-black/[0.06] pr-3 pl-5 text-left text-[15px] font-medium text-ink hover:bg-card"
        >
          Save to wheel
          <span
            aria-hidden
            className={clsx(
              "flex size-6 shrink-0 items-center justify-center rounded-full border",
              wheel ? "border-ink bg-ink text-white" : "border-strong text-transparent",
            )}
          >
            <Check size={16} strokeWidth={2} />
          </span>
        </button>

        {error && (
          <p role="alert" className="mt-3 text-[13px] leading-5 text-warn">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() => void save()}
          disabled={busy !== null}
          className="mt-4 h-12 w-full rounded-full bg-ink text-[15px] font-medium text-white hover:bg-black/80 disabled:opacity-50"
        >
          {busy === "save" ? "Saving…" : "Done"}
        </button>
      </div>
    </div>
  );
}
