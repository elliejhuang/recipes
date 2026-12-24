"use client";

import { clsx } from "clsx";

const TABS = [
  { key: "ingredients", label: "Ingredients" },
  { key: "steps", label: "Steps" },
] as const;
export type DetailTab = (typeof TABS)[number]["key"];

/**
 * Ingredients or how to make it, on the Plan cards and the recipe sheet alike. Feedback r6: "it can be just like text and
 * then a divider line and then one of them is dark and one of them is inactive ... that should be consistent".
 */
export function DetailTabs({ label, tab, onTab, panelId, idFor, className }: { label: string; tab: DetailTab; onTab(t: DetailTab): void; panelId: string; idFor(t: DetailTab): string; className?: string }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={clsx("flex gap-6 border-b border-black/10", className)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const to = tab === "steps" ? "ingredients" : "steps";
        onTab(to);
        document.getElementById(idFor(to))?.focus();
      }}
    >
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
          className={clsx(
            "h-11 rounded-sm text-[15px] leading-5 font-medium transition-colors duration-150 focus-visible:outline-ink",
            // The inactive grey is as light as it can go and still read on all three card colours (4.6:1 on thistle).
            tab === t.key ? "text-ink" : "text-[#5c5e74]",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
