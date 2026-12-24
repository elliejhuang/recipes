"use client";

import Link from "next/link";
import { Plus } from "lucide-react";

const base = "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] leading-5 font-medium";
const pill = `${base} bg-black/[0.05] text-ink hover:bg-black/[0.09]`;

const ACTIONS = {
  import: { href: "/plan/import", label: "Plan next week", Icon: null },
  add: { href: "/recipes/new", label: "Add recipe", Icon: Plus },
} as const;

/** Title on the left; one action on the right. Feedback r5: Undo lives only in the message after an action. */
export function TopBar({
  title,
  action,
}: {
  /** Feedback r1: optional; omit it when the page brings its own h1. */
  title?: string;
  action?: keyof typeof ACTIONS;
}) {
  const a = action ? ACTIONS[action] : null;
  return (
    <header className="mb-4 flex items-center justify-between gap-2">
      {title ? <h1 className="min-w-0 text-[28px] leading-9 font-medium tracking-[-0.02em] text-ink">{title}</h1> : <span />}
      <div className="flex shrink-0 items-center gap-2">
        {a && (
          <Link href={a.href} className={pill}>
            {a.Icon && <a.Icon size={16} strokeWidth={1.75} aria-hidden />}
            {a.label}
          </Link>
        )}
      </div>
    </header>
  );
}
