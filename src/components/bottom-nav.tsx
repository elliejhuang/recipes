"use client";

import { Suspense, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { clsx } from "clsx";
import { useSlidingPill } from "@/lib/motion/use-sliding-pill";
import { BookOpen, CalendarDays, Apple } from "lucide-react";

const SHOWN = ["/", "/deck-preview", "/groceries", "/groceries/preview"];

function Tabs() {
  const pathname = usePathname();
  const recipes = useSearchParams().get("view") === "recipes";
  const preview = pathname.endsWith("preview");
  const groceries = pathname.startsWith("/groceries");
  const current = groceries ? "groceries" : recipes && pathname === "/" ? "recipes" : "plan";
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, slider, current);
  if (!SHOWN.includes(pathname)) return null;

  const tabs = [
    { id: "plan", label: "Plan", href: preview ? "/deck-preview" : "/", Icon: CalendarDays },
    { id: "recipes", label: "Recipes", href: "/?view=recipes", Icon: BookOpen },
    { id: "groceries", label: "Groceries", href: preview ? "/groceries/preview" : "/groceries?list=week", Icon: Apple },
  ];

  return (
    <nav
      aria-label="Primary"
      data-tab-bar
      className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-30"
    >
      {/* Feedback r1b: a Dusty Grape island (inset 16px, 30px radius, soft shadow + top highlight); the active tab is a white pill. Voice mode opens from a meal's card, not from here (Ellie, Dec 26). */}
      <div className="mx-auto max-w-md px-4">
        <div ref={track} className="pointer-events-auto relative isolate flex h-[68px] items-center gap-1 rounded-[30px] bg-grape p-1.5 shadow-[0_10px_30px_rgba(75,78,109,0.35),inset_0_1px_0_rgba(255,255,255,0.18)]">
          <span ref={slider} aria-hidden className="pointer-events-none absolute inset-0 bg-white opacity-0" />
          {tabs.map(({ id, label, href, Icon }) => {
            const on = id === current;
            return (
              <Link
                key={id}
                href={href}
                data-pill={id}
                aria-current={on ? "page" : undefined}
                className={clsx(
                  "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] leading-3 font-medium focus-visible:outline-white",
                  on ? "bg-white text-ink" : "text-white/90 hover:bg-white/10",
                )}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden />
                {label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

/** Floating tab pill: Plan | Recipes | Groceries. */
export function BottomNav() {
  return (
    <Suspense>
      <Tabs />
    </Suspense>
  );
}
