"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

const NAV = [
  { href: "/", label: "Today" },
  { href: "/library", label: "Library" },
] as const;

/**
 * A small floating Today | Library toggle. It only shows on those two screens:
 * a recipe has its own back button, and adding one lives in the top-right +.
 */
export function BottomNav() {
  const pathname = usePathname();
  if (pathname !== "/" && !pathname.startsWith("/library")) return null;

  return (
    <nav
      aria-label="Primary"
      className="no-print fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[calc(1.75rem+env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="pointer-events-auto flex w-[180px] rounded-full border-[1.5px] border-rule bg-white/94 p-[5px] shadow-[0_8px_24px_rgba(28,27,25,0.10)] backdrop-blur-[16px]">
        {NAV.map(({ href, label }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "flex-1 rounded-full py-2.5 text-center text-sm leading-[18px] transition-colors",
                active ? "bg-ink font-bold text-white" : "font-semibold text-muted hover:text-ink",
              )}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
