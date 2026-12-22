"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { clsx } from "clsx";
import { BookOpen, CalendarDays, ShoppingBasket } from "lucide-react";

const SHOWN = ["/", "/deck-preview", "/groceries", "/groceries/preview"];

function Tabs() {
  const pathname = usePathname();
  const recipes = useSearchParams().get("view") === "recipes";
  if (!SHOWN.includes(pathname)) return null;
  const preview = pathname.endsWith("preview");
  const groceries = pathname.startsWith("/groceries");
  const current = groceries ? "groceries" : recipes && pathname === "/" ? "recipes" : "plan";

  const tabs = [
    { id: "plan", label: "Meal plan", href: preview ? "/deck-preview" : "/", Icon: CalendarDays },
    { id: "recipes", label: "Recipes", href: "/?view=recipes", Icon: BookOpen },
    { id: "groceries", label: "Groceries", href: preview ? "/groceries/preview" : "/groceries?list=week", Icon: ShoppingBasket },
  ];

  return (
    <nav
      aria-label="Primary"
      className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] z-30"
    >
      <div className="mx-auto flex h-16 max-w-md items-center px-4">
        <div className="pointer-events-auto flex items-center rounded-full bg-white p-1 shadow-[0_6px_24px_rgba(0,0,0,0.14)]">
          {tabs.map(({ id, label, href, Icon }) => {
            const on = id === current;
            return (
              <Link
                key={id}
                href={href}
                aria-current={on ? "page" : undefined}
                className={clsx(
                  "flex h-12 w-[66px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] leading-3 font-medium focus-visible:outline-ink",
                  on ? "bg-black/[0.06] text-ink" : "text-grape hover:bg-black/[0.04]",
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

/** Floating tab pill: Meal plan | Recipes | Groceries. The round voice button sits at its right on the meal plan. */
export function BottomNav() {
  return (
    <Suspense>
      <Tabs />
    </Suspense>
  );
}
