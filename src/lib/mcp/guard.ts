/** Whether saving a plan would lose something. Pure, so it can be unit-tested. */
export type WeekNow = {
  weekOf: string;
  meals: { date: string; status: string; rating: number | null }[];
  /** Something on its grocery list is ticked off. */
  shopped?: boolean;
};

const MARKED = ["done", "skipped", "swapped"];

/** Twelve hours behind UTC, so tonight's dinner in any US time zone still counts as to come. */
export const cautiousToday = (now = new Date()) => new Date(now.getTime() - 12 * 3_600_000).toISOString().slice(0, 10);

/** The date in Eastern time, for telling whether a week has begun. */
export const easternToday = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * The app shows only the newest import, so a save replaces whatever is on
 * screen. Returns why that needs a yes first, or null when nothing is lost.
 * Two dates, both erring towards asking: `today` runs late, so a meal counts
 * as to come for longer, and `begun` turns over at midnight.
 */
export function replaceProblem(current: WeekNow | null, newWeekOf: string, today: string, begun = today): string | null {
  if (!current) return null;
  const { weekOf, meals, shopped } = current;
  if (newWeekOf < weekOf) return `The app already shows a later week (${weekOf}), and this plan would cover it.`;
  const marked = meals.some((m) => MARKED.includes(m.status) || m.rating !== null);
  if (marked && newWeekOf === weekOf) return `Meals in the week of ${weekOf} are already marked or rated, and saving it again would start it from blank.`;
  const toCome = meals.filter((m) => m.status === "queued" && m.date >= today).length;
  if (!toCome) return null;
  const left = `${toCome} ${toCome === 1 ? "meal" : "meals"} still to come`;
  if (marked || weekOf <= begun) return `The week of ${weekOf} is under way with ${left}, and this plan would replace it.`;
  if (shopped) return `Groceries for the week of ${weekOf} are already ticked off, and this plan would replace that list and its ${left}.`;
  if (newWeekOf !== weekOf) return `The week of ${weekOf} has ${left}, and this plan would hide it: the app shows one week at a time.`;
  return null;
}
