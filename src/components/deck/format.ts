import type { PlanMacros, PlanPeriod } from "@/lib/plan/types";

/** A pastel per period, light mode. Solid, so the cards stacked underneath never show through. */
export const TINT: Record<PlanPeriod, { from: string; to: string; blob: string }> = {
  breakfast: { from: "oklch(95.5% 0.055 85)", to: "oklch(94% 0.055 45)", blob: "oklch(90% 0.09 70)" },
  lunch: { from: "oklch(94.5% 0.04 350)", to: "oklch(93% 0.05 290)", blob: "oklch(88% 0.08 320)" },
  snack: { from: "oklch(95.5% 0.05 160)", to: "oklch(94% 0.045 205)", blob: "oklch(89% 0.08 180)" },
  dinner: { from: "oklch(93.5% 0.045 270)", to: "oklch(92% 0.05 230)", blob: "oklch(86% 0.08 250)" },
  dessert: { from: "oklch(95.5% 0.05 20)", to: "oklch(94% 0.055 335)", blob: "oklch(89% 0.09 5)" },
};

export const tintBackground = (p: PlanPeriod) =>
  `linear-gradient(145deg, ${TINT[p].from}, ${TINT[p].to})`;

/** Whole number with grouping, or a dash when the value is missing or not a number. */
export function num(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : "–";
}

export const grams = (n: number | null | undefined) => (num(n) === "–" ? "–" : `${num(n)}g`);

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
