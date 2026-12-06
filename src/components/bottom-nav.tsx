"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";

const PAGES = [
  { href: "/", label: "Today" },
  { href: "/library", label: "Library" },
] as const;
const NEW = "/recipes/new";

const isActive = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

/**
 * A small floating bar: New on its own at the far left, in the warm stone
 * colour so it reads as an action rather than a place, then Today | Library.
 * It shows on those three screens only: a recipe has its own back button.
 */
export function BottomNav() {
  const pathname = usePathname();
  const onNew = isActive(NEW, pathname);
  if (!onNew && !PAGES.some(({ href }) => isActive(href, pathname))) return null;

  return (
    <nav
      aria-label="Primary"
      className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[calc(1.75rem+env(safe-area-inset-bottom))]"
    >
      <div className="material pointer-events-auto flex items-center gap-[5px] rounded-full bg-white/72 p-[5px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_10px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl backdrop-saturate-[1.8]">
        <Link
          href={NEW}
          aria-current={onNew ? "page" : undefined}
          className={clsx(
            "rounded-full px-[18px] py-2.5 text-sm leading-[18px] font-semibold transition-colors",
            onNew ? "bg-ink text-white" : "bg-placeholder text-ink hover:bg-pill",
          )}
        >
          New
        </Link>
        <span aria-hidden className="h-5 w-px rounded-full bg-black/10" />
        <div className="flex w-[180px]">
          {PAGES.map(({ href, label }) => {
            const active = isActive(href, pathname);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "flex-1 rounded-full py-2.5 text-center text-sm leading-[18px] transition-colors",
                  active ? "bg-ink font-semibold text-white" : "font-semibold text-muted hover:text-ink",
                )}
              >
                {label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
