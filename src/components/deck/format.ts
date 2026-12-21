import type { PlanMacros } from "@/lib/plan/types";

/** Whole number with grouping, or a dash when the value is missing or not a number. */
export function num(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : "–";
}

/** One unit format everywhere on these screens: "22 g". */
export const grams = (n: number | null | undefined) => (num(n) === "–" ? "–" : `${num(n)} g`);

/** The four macros the card shows, in the order Ellie reads them. */
export function macroRow(m: PlanMacros) {
  return [
    { label: "Calories", value: num(m.calories) },
    { label: "Protein", value: grams(m.proteinG) },
    { label: "Fat", value: grams(m.fatG) },
    { label: "Fiber", value: grams(m.fiberG) },
  ];
}

const DAY = 86_400_000;
const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** "Today", "Tomorrow", "Yesterday", else the weekday. */
export function dayLabel(date: string, today: string): string {
  const diff = Math.round((utc(date) - utc(today)) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return new Date(utc(date)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

/** The same meal can come from alternates, the week and the rotation: keep the first of each title, and never the current one. */
export function dedupeSwaps<T extends { title: string }>(options: T[], ownTitle: string): T[] {
  const seen = new Set([ownTitle.trim().toLowerCase()]);
  return options.filter((o) => {
    const k = o.title.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** "Week of 2026-12-21" reads as "Week of Dec 21". Other names are left alone. */
export function humanListName(name: string): string {
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
  // "Week of 2026-12-21" → "Dec 21–27" (or "Dec 28–Jan 3" across months).
  const week = name.match(/^Week of (\d{4})-(\d{2})-(\d{2})$/);
  if (week) {
    const start = new Date(Date.UTC(+week[1], +week[2] - 1, +week[3]));
    const end = new Date(start.getTime() + 6 * 86_400_000);
    const sameMonth = start.getUTCMonth() === end.getUTCMonth();
    return `${fmt(start, { month: "short", day: "numeric" })}–${fmt(end, sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" })}`;
  }
  return name.replace(/(\d{4})-(\d{2})-(\d{2})/g, (_m, y, mo, d) =>
    fmt(new Date(Date.UTC(+y, +mo - 1, +d)), { month: "short", day: "numeric" }),
  );
}

/**
 * "1 bag" + "Quest protein chips (32 g)" reads better as "32 g" + "Quest protein chips" with "1 bag" as a note.
 * Only a gram/ml weight in parentheses triggers it; anything else is returned unchanged.
 */
export function splitIngredient(amount: string, name: string): { amount: string; name: string; note: string | null } {
  const m = name.match(/\s*\(\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\s*\)/i);
  if (!m) return { amount, name, note: null };
  const clean = name.replace(m[0], "").replace(/\s{2,}/g, " ").trim();
  return { amount: `${m[1]} ${m[2].toLowerCase()}`, name: clean || name, note: amount.trim() || null };
}
