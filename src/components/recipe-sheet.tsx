"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { loadRecipeForSheet } from "@/lib/recipe-sheet-actions";
import { RecipeView } from "./recipe-view";
import { useFocusTrap } from "./deck/use-focus-trap";

type Loaded = Awaited<ReturnType<typeof loadRecipeForSheet>>;

/**
 * Feedback r1: a recipe as a tall bottom sheet over the Recipes view (instead of a separate page), tinted like the meal cards.
 * Glides up; swipe the top down, tap the backdrop, press Escape or the close button to dismiss.
 */
export function RecipeSheet({ id, color, onClose }: { id: number; color: string; onClose(): void }) {
  const [data, setData] = useState<Loaded | "missing" | null>(null);
  const [shown, setShown] = useState(false);
  const [dragY, setDragY] = useState<number | null>(null);
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; t: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const close = () => {
    setShown(false);
    setDragY(null);
    timer.current = setTimeout(onClose, 240);
  };

  useEffect(() => {
    let live = true;
    loadRecipeForSheet(id).then((d) => live && setData(d ?? "missing"), () => live && setData("missing"));
    const raf = requestAnimationFrame(() => {
      setShown(true);
      panel.current?.focus();
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer.current);
    };
  }, [id]);

  useFocusTrap(panel);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loaded = data && data !== "missing" ? data : null;

  return (
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden
        onClick={close}
        className={clsx("absolute inset-0 bg-black/25 transition-opacity duration-200 ease-out", shown ? "opacity-100" : "opacity-0")}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={loaded?.recipe.title ?? "Recipe"}
        tabIndex={-1}
        className={clsx(
          "absolute inset-x-0 top-[10dvh] bottom-0 mx-auto flex max-w-md flex-col rounded-t-[28px] text-ink outline-none",
          dragY === null && "transition-transform duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:duration-150",
          shown ? "translate-y-0" : "translate-y-full motion-reduce:translate-y-0 motion-reduce:opacity-0",
        )}
        style={{ backgroundColor: color, ...(dragY !== null ? { transform: `translateY(${dragY}px)` } : null) }}
      >
        {/* Handle + close: drag down to dismiss */}
        <div
          className="relative flex touch-none items-center justify-between px-4 pt-2.5 pb-1"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            start.current = { y: e.clientY, t: performance.now() };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (start.current) setDragY(Math.max(0, e.clientY - start.current.y));
          }}
          onPointerUp={(e) => {
            const s = start.current;
            start.current = null;
            if (!s) return;
            const dy = e.clientY - s.y;
            const v = dy / Math.max(1, performance.now() - s.t);
            if (dy > 110 || (v > 0.6 && dy > 30)) close();
            else setDragY(null);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDragY(null);
          }}
        >
          {/* Feedback r1b: Edit and close share one row (Edit left, X right) instead of stacking. */}
          <button
            type="button"
            onClick={() => router.push(`/recipes/${id}?edit=1`)}
            className="inline-flex min-h-11 items-center rounded-full bg-black/[0.06] px-5 text-sm leading-[18px] font-semibold hover:bg-black/10"
          >
            Edit
          </button>
          <div aria-hidden className="pointer-events-none absolute top-5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-black/20" />
          <button type="button" onClick={close} aria-label="Close" className="flex size-11 items-center justify-center rounded-full bg-black/[0.06] hover:bg-black/10">
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          {loaded ? (
            <RecipeView sheet recipe={loaded.recipe} uploadsEnabled={loaded.uploadsEnabled} learnedFoods={loaded.learnedFoods} />
          ) : data === "missing" ? (
            <p className="py-10 text-center text-[15px] text-secondary">Couldn&apos;t open that recipe.</p>
          ) : (
            <p className="py-10 text-center text-[15px] text-secondary" aria-live="polite">
              Opening…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
