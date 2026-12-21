"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { clsx } from "clsx";

const HOME = ["/", "/deck-preview"];

function Tabs() {
  const pathname = usePathname();
  const recipes = useSearchParams().get("view") === "recipes";
  if (!HOME.includes(pathname)) return null;
  const thisWeek = !recipes;

  const tab = (on: boolean) =>
    clsx(
      "flex h-11 w-[96px] items-center justify-center rounded-full text-[15px] leading-5 font-medium",
      on ? "bg-ink text-white" : "text-secondary hover:bg-black/[0.04]",
    );

  return (
    <nav
      aria-label="Primary"
      className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[calc(1.75rem+env(safe-area-inset-bottom))]"
    >
      <div className="pointer-events-auto flex w-fit items-center gap-1 rounded-full bg-white p-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.14)]">
        <Link href={pathname} aria-current={thisWeek ? "page" : undefined} className={tab(thisWeek)}>
          This week
        </Link>
        <Link href="/?view=recipes" aria-current={!thisWeek ? "page" : undefined} className={tab(!thisWeek)}>
          Recipes
        </Link>
      </div>
    </nav>
  );
}

/** Floating pill: This week | Recipes. The round voice button beside it lives on the deck. */
export function BottomNav() {
  return (
    <Suspense>
      <Tabs />
    </Suspense>
  );
}
