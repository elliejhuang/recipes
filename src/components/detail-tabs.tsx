"use client";

import { useRef } from "react";
import { clsx } from "clsx";
import { useSlidingPill } from "@/lib/motion/use-sliding-pill";

const TABS = [
  { key: "ingredients", label: "Ingredients" },
  { key: "steps", label: "Steps" },
] as const;
export type DetailTab = (typeof TABS)[number]["key"];

/**
 * Ingredients or how to make it, on the Plan cards and the recipe sheet alike. Feedback r10: "I like one control with
 * two halves ... make that toggle kind of like a rounded rectangle".
 */
export function DetailTabs({ label, tab, onTab, panelId, idFor, className }: { label: string; tab: DetailTab; onTab(t: DetailTab): void; panelId?: string; idFor(t: DetailTab): string; className?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, slider, tab);
  return (
    <div
      ref={track}
      role="tablist"
      aria-label={label}
      className={clsx("relative isolate flex w-max rounded-btn bg-grape/[0.14] px-[3px]", className)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const to = tab === "steps" ? "ingredients" : "steps";
        onTab(to);
        document.getElementById(idFor(to))?.focus();
      }}
    >
      <span ref={slider} aria-hidden className="pointer-events-none absolute inset-0 bg-white opacity-0" />
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          id={idFor(t.key)}
          aria-selected={tab === t.key}
          aria-controls={panelId}
          tabIndex={tab === t.key ? 0 : -1}
          onClick={() => onTab(t.key)}
          // The whole 44px takes the tap; the white half sits 3px inside it.
          className="relative flex h-11 items-center rounded-btn text-[15px] leading-5 font-medium focus-visible:outline-ink"
        >
          <span data-pill={t.key} className={clsx("flex h-[38px] items-center rounded-[11px] px-4 transition-colors duration-150", tab === t.key ? "bg-white text-ink" : "text-grape")}>{t.label}</span>
        </button>
      ))}
    </div>
  );
}
