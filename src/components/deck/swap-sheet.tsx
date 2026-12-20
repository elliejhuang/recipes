"use client";

import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { PERIOD_LABEL, type DeckMeal, type SwapOption } from "@/lib/plan/types";
import { Chevron } from "./icons";
import { PeriodIcon } from "./icons";
import { grams, num } from "./format";

const GROUPS: { source: SwapOption["source"]; label: string }[] = [
  { source: "alternate", label: "Claude's alternates" },
  { source: "week", label: "Elsewhere this week" },
  { source: "rotation", label: "Your rotation" },
];

/** A bottom sheet of replacements for one card, grouped by where they come from. */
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
  const start = useRef<{ y: number; t: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const close = (then?: () => void) => {
    setShown(false);
    setDragY(null);
    timer.current = setTimeout(() => {
      onClose();
      then?.();
    }, 240);
  };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      setShown(true);
      panel.current?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer.current);
      opener?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = GROUPS.map((gr) => ({ ...gr, items: meal.swapOptions.filter((o) => o.source === gr.source) })).filter(
    (gr) => gr.items.length > 0,
  );

  return (
    <div className="fixed inset-0 z-40">
      <div
        aria-hidden
        onClick={() => close()}
        className={clsx(
          "absolute inset-0 bg-black/25 transition-opacity duration-200 ease-out",
          shown ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={`Swap ${PERIOD_LABEL[meal.period].toLowerCase()}`}
        tabIndex={-1}
        className={clsx(
          "material absolute inset-x-0 bottom-0 mx-auto flex max-h-[82dvh] max-w-md flex-col rounded-t-[32px] bg-white/85 shadow-[0_-10px_40px_rgba(0,0,0,0.14)] outline-none backdrop-blur-2xl backdrop-saturate-[1.8]",
          dragY === null && "transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:duration-150",
          shown ? "translate-y-0 opacity-100" : "translate-y-full opacity-100 motion-reduce:translate-y-0 motion-reduce:opacity-0",
        )}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        {/* Handle + header: drag down to dismiss */}
        <div
          className="touch-none px-5 pt-2.5 pb-3"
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
          <div aria-hidden className="mx-auto h-1 w-9 rounded-full bg-black/15" />
          <h2 className="mt-3 text-[22px] leading-7 font-semibold tracking-[-0.02em] text-ink">
            Swap {PERIOD_LABEL[meal.period].toLowerCase()}
          </h2>
          <p className="truncate text-[14px] leading-5 text-secondary">Instead of {meal.title}</p>
        </div>

        <div className="overflow-y-auto overscroll-contain px-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {groups.length === 0 ? (
            <div className="rounded-[22px] bg-card px-5 py-8 text-center">
              <p className="text-[15px] font-medium text-ink">No swaps for this one</p>
              <p className="mx-auto mt-1 max-w-[18rem] text-[14px] leading-5 text-secondary">
                Nothing else fits this slot yet. You can keep it, or skip it from the card.
              </p>
              <button type="button" onClick={() => close()} className="btn btn-primary mt-4">
                Keep it
              </button>
            </div>
          ) : (
            groups.map((gr) => (
              <section key={gr.source} className="mb-3">
                <h3 className="eyebrow px-2 pb-1.5">{gr.label}</h3>
                <ul className="overflow-hidden rounded-[22px] bg-card">
                  {gr.items.map((o, i) => (
                    <li key={o.key} className={clsx(i > 0 && "border-t border-black/[0.06]")}>
                      <button
                        type="button"
                        onClick={() => close(() => onPick(o))}
                        className="flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left"
                      >
                        <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-placeholder text-secondary">
                          {o.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={o.imageUrl} alt="" className="size-full object-cover" />
                          ) : (
                            <PeriodIcon period={meal.period} />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-[15px] leading-5 font-medium text-ink [overflow-wrap:anywhere]">
                            {o.title}
                          </span>
                          <span className="block truncate text-[13px] leading-[18px] text-secondary">
                            {num(o.macros.calories)} cal · {grams(o.macros.proteinG)} protein
                            {o.minutes ? ` · ${o.minutes} min` : ""}
                          </span>
                        </span>
                        <span className="text-faint">
                          <Chevron />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
