"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { SearchBar } from "./search-bar";

/** A round search button that opens into a field across the top of the page. */
export function LibrarySearch({ initial, meal }: { initial: string; meal?: string }) {
  const [open, setOpen] = useState(Boolean(initial));

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} aria-label="Search" className="icon-btn">
        <Search size={18} strokeWidth={2.4} />
      </button>
    );
  }

  return (
    <div className="fixed inset-x-0 top-0 z-40 flex items-center gap-2 bg-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-3 shadow-[0_8px_24px_rgba(28,27,25,0.06)] sm:pt-8">
      <div className="mx-auto flex w-full max-w-5xl items-center gap-2">
        <div className="flex-1">
          <SearchBar
            initial={initial}
            basePath="/library"
            keep={meal ? { meal } : undefined}
            autoFocus
          />
        </div>
        <button onClick={() => setOpen(false)} aria-label="Close search" className="icon-btn">
          <X size={18} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
