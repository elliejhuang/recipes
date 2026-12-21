"use client";

import Link from "next/link";
import { ArrowDownToLine, Plus, ShoppingBasket } from "lucide-react";

const base = "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] leading-5 font-medium";
const pill = `${base} bg-black/[0.04] text-ink hover:bg-black/[0.08]`;
const dark = `${base} fade-in bg-ink text-white hover:bg-black/80`;

/** Title row with Groceries on the right; Import week, Add recipe (and Undo) as a chip row below. */
export function TopBar({
  title,
  onUndo,
  groceriesHref = "/groceries",
  chips = true,
}: {
  title: string;
  onUndo?: () => void;
  groceriesHref?: string;
  chips?: boolean;
}) {
  return (
    <header className="mb-4">
      <div className="flex items-center justify-between">
        <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-ink">{title}</h1>
        <Link href={groceriesHref} className={pill}>
          <ShoppingBasket size={16} strokeWidth={1.75} aria-hidden />
          Groceries
        </Link>
      </div>
      {chips && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link href="/plan/import" className={pill}>
            <ArrowDownToLine size={16} strokeWidth={1.75} aria-hidden />
            Import week
          </Link>
          <Link href="/recipes/new" className={pill}>
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            Add recipe
          </Link>
          {onUndo && (
            <button type="button" onClick={onUndo} className={dark}>
              Undo
            </button>
          )}
        </div>
      )}
    </header>
  );
}
