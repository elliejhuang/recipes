"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { FoodIcon } from "../food-icons";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal, type SwapOption } from "@/lib/plan/types";
import { Chevron } from "./icons";
import { createFlick } from "@/lib/flick";
import { useFocusTrap } from "./use-focus-trap";
import { dedupeSwaps, grams, num } from "./format";

/** A bottom sheet of replacements for one card. Feedback r7: one plain list, whatever each one comes from. */
export function SwapSheet({
  meal,
  onPick,
  onClose,
}: {
  meal: DeckMeal;
  onPick(option: SwapOption): void;
  onClose(): void;
}) {
  const [shown, setShown] = useState(false);
  const [dragY, setDragY] = useState<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; flick: ReturnType<typeof createFlick> } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const finish = useRef<(() => void) | null>(null);
  const close = (then?: () => void) => {
    if (finish.current) return;
    setShown(false);
    setDragY(null);
    finish.current = () => {
      finish.current = null;
      clearTimeout(timer.current);
      onClose();
      then?.();
    };
    // Normally the end of the slide closes it (below); this is for when there is no slide to end.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => finish.current?.(), 450);
  };

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setShown(true);
      panel.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer.current);
    };
  }, []);

  useFocusTrap(panel);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Feedback r6: "you shouldn't repeat": each dish once, whatever days it's on. The deck lists the soonest day first,
  // and has already left out days that can't be traded.
  const offered = dedupeSwaps(meal.swapOptions, meal.title);

  return (
    <div className="fixed inset-0 z-40">
      <div
        aria-hidden
        onClick={() => close()}
        className={clsx(
          "absolute inset-0 bg-white/60 backdrop-blur-sm transition-opacity duration-200 ease-out",
          shown ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={`Swap ${PERIOD_LABEL[meal.period].toLowerCase()}`}
        tabIndex={-1}
        onTransitionEnd={(e) => e.target === e.currentTarget && finish.current?.()}
        className={clsx(
          "absolute inset-x-0 bottom-0 mx-auto flex max-h-[82dvh] max-w-md flex-col rounded-t-[28px] border border-b-0 border-black/[0.06] bg-white shadow-[0_-8px_32px_rgba(0,0,0,0.08)] outline-none",
          dragY === null && "transition-[transform,opacity] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:duration-150",
          // Leaves the way it came, downwards, from wherever the finger let go. Reduced motion only fades.
          dragY === null && (shown ? "[transform:translateY(0)]" : "[transform:translateY(100%)] motion-reduce:opacity-0"),
          dragY === null && "motion-reduce:![transform:none]",
        )}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        {/* Handle + header: drag down to dismiss */}
        <div
          className="touch-none px-5 pt-2.5 pb-3"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            start.current = { y: e.clientY, flick: createFlick() };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            start.current.flick.add(e.clientY, performance.now());
            setDragY(Math.max(0, e.clientY - start.current.y));
          }}
          onPointerUp={(e) => {
            const s = start.current;
            start.current = null;
            if (!s) return;
            const dy = e.clientY - s.y;
            const v = s.flick.speed(performance.now());
            if (dy > 110 || (v > 0.6 && dy > 30)) close();
            else setDragY(null);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDragY(null);
          }}
        >
          <div aria-hidden className="mx-auto h-1 w-9 rounded-full bg-black/15" />
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-[20px] leading-7 font-medium text-ink">
                <FoodIcon name={meal.period} size={26} className="shrink-0" />
                Swap {PERIOD_LABEL[meal.period].toLowerCase()}
              </h2>
            </div>
            <button type="button" onClick={() => close()} aria-label="Close" className="icon-btn">
              <X size={20} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {offered.length === 0 ? (
            <div className="rounded-[20px] bg-card px-5 py-8 text-center">
              <p className="text-[15px] font-medium text-ink">No swaps for this one</p>
              <p className="mt-1 text-[13px] leading-5 text-secondary">Nothing else fits this slot yet.</p>
              <button type="button" onClick={() => close()} className="btn btn-primary mt-4 px-6">
                Keep it
              </button>
            </div>
          ) : (
            // Ellie, Dec 26: each option is a card in the colour its meal has on Plan, with its photo when there is one.
            <ul className="flex flex-col gap-2">
              {offered.map((o) => (
                <li key={o.key} data-swap-option>
                  <button
                    type="button"
                    onClick={() => close(() => onPick(o))}
                    style={{ backgroundColor: PERIOD_COLOR[meal.period] }}
                    className="flex min-h-20 w-full items-center gap-3 rounded-[20px] py-3 pr-4 pl-3 text-left hover:brightness-[0.97] focus-visible:outline-ink"
                  >
                    {o.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={o.imageUrl} alt="" className="meal-photo size-14 shrink-0" />
                    )}
                    <span className={clsx("min-w-0 flex-1", !o.imageUrl && "pl-2")}>
                      <span className="line-clamp-2 text-[15px] leading-5 font-medium text-ink [overflow-wrap:anywhere]">
                        {o.title}
                      </span>
                      <span className="block truncate text-[13px] leading-[18px] text-fig">
                        {o.when ? `${o.when} · ` : ""}
                        {num(o.macros.calories)} kcal · {grams(o.macros.proteinG)} protein
                        {o.minutes ? ` · ${o.minutes} min` : ""}
                      </span>
                    </span>
                    <span className="text-fig">
                      <Chevron />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
