/**
 * The "Your week" check-in: what is stored on the device, and the one text "Copy for Claude" builds.
 * Pure and framework-free, so it can be unit-tested.
 */
import { CLAUDE_PROMPT } from "./prompt";
import { PERIOD_LABEL, type PlanPeriod } from "./types";

export type MadeMeal = { id: number; date: string; period: PlanPeriod; title: string; minutes: number | null; rating: number | null; note: string | null; photoUrl: string | null; recipeId?: number; inRotation?: boolean };

/** What she didn't cook: skipped, or swapped (and for what). */
export type MissedMeal = { id: number; date: string; period: PlanPeriod; title: string; swappedFor: string | null };
/** One rating she gave, from any week. */
export type Rated = { id?: number; title: string; rating: number; date: string; thisWeek: boolean; period?: PlanPeriod; minutes?: number | null; photoUrl?: string | null };
/** One time she made (or rated) something, in any week. */
export type HistoryMeal = MadeMeal & { recipeId: number; inRotation: boolean; thisWeek: boolean };
export type LastWeek = { made: MadeMeal[]; missed: MissedMeal[]; targets: string; ratings?: Rated[]; history?: HistoryMeal[] };

const sameDish = (title: string) => title.trim().toLowerCase();
/** Feedback r7: one rating per recipe, the latest she gave it, newest first. */
export function latestRatings(all: Rated[]): Rated[] {
  const seen = new Set<string>();
  return [...all].sort((a, b) => b.date.localeCompare(a.date)).filter((r) => !seen.has(sameDish(r.title)) && seen.add(sameDish(r.title)));
}
/** The ratings inside the history, in the shape the copy uses. */
export const ratingsOf = (history: HistoryMeal[]): Rated[] => history.flatMap((h) => (h.rating ? [{ ...h, rating: h.rating }] : []));

/** One dish in "Recipes I've made": the cook that holds her latest rating, when she last made it, and how many times. */
export type Dish = HistoryMeal & { lastMade: string; times: number };
export function dishes(history: HistoryMeal[]): Dish[] {
  const byDish = new Map<string, HistoryMeal[]>();
  for (const h of [...history].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)) {
    const key = sameDish(h.title);
    byDish.set(key, [...(byDish.get(key) ?? []), h]);
  }
  return [...byDish.values()].map((cooks) => ({ ...(cooks.find((c) => c.rating) ?? cooks[0]), lastMade: cooks[0].date, times: cooks.length }));
}
export const TASTES = ["All", "Liked", "Didn’t like"] as const;
export type Taste = (typeof TASTES)[number];
/** Liked is 4 or 5 stars and didn't like is 1 or 2, the same cut-offs Claude is given. */
export const byTaste = (all: Dish[], taste: Taste) =>
  taste === "All" ? all : all.filter((d) => d.rating !== null && (taste === "Liked" ? d.rating >= 4 : d.rating <= 2));

/** Ratings of meals she left out of the copy don't count, this week or later. */
const counted = (all: Rated[], leftOut: number[]) => latestRatings(all.filter((r) => r.id === undefined || !leftOut.includes(r.id)));
/** "Recipes I don't like" is whatever she rated 1 or 2. */
export const disliked = (all: Rated[], leftOut: number[] = []) => counted(all, leftOut).filter((r) => r.rating <= 2);

export type CheckinState = {
  /** Free text by field: "how" and "leftovers". */
  text: Record<string, string>;
  /** Additional notes. */
  notes: string;
  /** Food preferences and foods to avoid. */
  prefs: string;
  avoid: string;
  goals: string[];
  /** One goal in her own words, beside the tiles. */
  otherGoal: string;
  activity: string;
  weight: string;
  /** "auto" follows the date; otherwise the season she picked instead. */
  season: string;
  seasonOn: boolean;
  cycle: string;
  cycleOn: boolean;
  /** Meals she swiped out of the copy, by id, so they stay out. */
  leftOut: number[];
};

export const GOALS = ["Lose fat", "Build muscle", "More energy", "Maintain"] as const;
export const ACTIVITY = ["Light", "Moderate", "Active", "Intense"] as const;
/** What each level means, shown beside it and sent to Claude with it. */
export const ACTIVITY_MEANS: Record<(typeof ACTIVITY)[number], string> = {
  Light: "Mostly sitting, exercise 1 to 3 days a week",
  Moderate: "On your feet a bit, exercise 3 to 5 days a week",
  Active: "Hard exercise 6 or 7 days a week",
  Intense: "Hard training every day, or a physical job too",
};
export const SEASONS = ["Winter", "Spring", "Summer", "Autumn"] as const;
export const CYCLE = ["Period", "Follicular", "Ovulation", "Luteal"] as const;
export const AUTO = "auto";

export const EMPTY_STATE: CheckinState = {
  text: {}, notes: "", prefs: "", avoid: "", goals: [], otherGoal: "", activity: "", weight: "",
  season: AUTO, seasonOn: true, cycle: CYCLE[0].toLowerCase(), cycleOn: false, leftOut: [],
};

export const STORAGE_KEY = "recipe-box:week-checkin@1";
export const PHOTO_KEY = "recipe-box:profile-photo@1";
/** The uncropped photo and where its circle sits, so it can be adjusted again later. */
export const PHOTO_SOURCE_KEY = "recipe-box:profile-photo-source@1";

// Section ids the page used to store; anything else was a section she added herself.
const BUILT_IN = ["last", "how", "leftovers", "this", "media"];

const str = (v: unknown) => (typeof v === "string" ? v : "");
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * Reads what was saved, tolerating missing or odd data. Older saves carried their own section list: it is ignored,
 * except that what she wrote in a section of her own moves into Additional notes (once: the next save drops the list).
 */
export function reviveState(raw: string | null): CheckinState {
  if (!raw) return EMPTY_STATE;
  try {
    const o = record(JSON.parse(raw));
    const text = record(o.text);
    const choice = record(o.choice);
    const carried = (Array.isArray(o.sections) ? o.sections : []).flatMap((entry) => {
      const sec = record(entry);
      const id = str(sec.id);
      if (!id || BUILT_IN.includes(id)) return [];
      const value = [str(text[id]).trim(), str(choice[id]).trim()].filter(Boolean).join(", ");
      return value ? [`${str(sec.name) || "Note"}: ${value}`] : [];
    });
    const phase = CYCLE.map((c) => c.toLowerCase()).find((c) => c === str(o.cycle).toLowerCase());
    return {
      text: { how: str(text.how), leftovers: str(text.leftovers) },
      notes: [str(o.notes), ...carried].filter(Boolean).join("\n"),
      prefs: str(o.prefs),
      avoid: str(o.avoid),
      goals: Array.isArray(o.goals) ? GOALS.filter((g) => (o.goals as unknown[]).includes(g)) : [],
      otherGoal: str(o.otherGoal),
      activity: str(o.activity),
      weight: str(o.weight),
      season: (SEASONS as readonly string[]).includes(str(o.season)) ? str(o.season) : AUTO,
      seasonOn: typeof o.seasonOn === "boolean" ? o.seasonOn : true,
      cycle: phase ?? EMPTY_STATE.cycle,
      cycleOn: typeof o.cycleOn === "boolean" ? o.cycleOn : phase !== undefined,
      leftOut: Array.isArray(o.leftOut) ? o.leftOut.filter((x): x is number => Number.isInteger(x)) : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

/** Northern-hemisphere meteorological seasons, read from the date. */
export function seasonOf(d: Date): string {
  const m = d.getMonth();
  return m === 11 || m <= 1 ? "Winter" : m <= 4 ? "Spring" : m <= 7 ? "Summer" : "Autumn";
}

export const cycleLabel = (value: string) => CYCLE.find((c) => c.toLowerCase() === value) ?? CYCLE[0];

const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });

const oneLine = (v: string | undefined) => (v ?? "").trim().replace(/\n+/g, " / ");

export function mealLine(m: MadeMeal) {
  return `${dayName(m.date)} ${PERIOD_LABEL[m.period].toLowerCase()}: ${m.title}${m.rating ? ` — rated ${m.rating}/5` : ""}${oneLine(m.note ?? "") ? ` — "${oneLine(m.note ?? "")}"` : ""}`;
}

const missedLine = (m: MissedMeal) =>
  `${dayName(m.date)} ${PERIOD_LABEL[m.period].toLowerCase()}: ${m.title} — ${m.swappedFor ? `swapped for ${m.swappedFor}` : "skipped"}`;


/** Everything Claude gets: each filled field on its own line, the ratings, then the reply-format instructions. */
export function buildCopyText(s: CheckinState, meals: MadeMeal[] | null, today: Date, photos: number, rest: Omit<LastWeek, "made"> = { missed: [], targets: "" }): string {
  const out: string[] = ["My week check-in from Recipe Box", ""];
  const block = (...lines: (string | false)[]) => {
    const filled = lines.filter((l): l is string => Boolean(l));
    if (filled.length) out.push(...filled, "");
  };
  const field = (label: string, value: string | undefined) => oneLine(value) !== "" && `${label}: ${oneLine(value)}`;

  const lastWeek = [...(meals ?? []).map(mealLine), ...rest.missed.map(missedLine)];
  block("Last week:", ...(lastWeek.length ? lastWeek.map((l) => `- ${l}`) : [meals ? "- nothing logged" : "- couldn't be loaded; ask me about it"]));
  block(field("Last week's daily targets", rest.targets));
  block(field("How last week went", s.text.how));
  block(field("Leftovers to use", s.text.leftovers));
  // A meal of this week's that she swiped out of the copy stays out of the history too.
  const told = new Set((meals ?? []).map((m) => sameDish(m.title)));
  const rated = counted(rest.ratings ?? [], s.leftOut).filter((r) => !r.thisWeek || told.has(sameDish(r.title)));
  const line = (rs: Rated[]) => rs.map((r) => `${r.title.trim()} (${r.rating}/5)`).join(", ");
  block(
    field("Recipes I don't like", line(rated.filter((r) => r.rating <= 2))),
    field("Rated in earlier weeks", line(rated.filter((r) => r.rating > 2 && !r.thisWeek).slice(0, 40))),
  );
  const meaning = ACTIVITY_MEANS[s.activity as (typeof ACTIVITY)[number]];
  const about = [
    field("Goals", [...s.goals, s.otherGoal.trim()].filter(Boolean).join(", ")),
    field("Activity level", s.activity && `${s.activity}${meaning ? ` (${meaning.toLowerCase()})` : ""}`),
    s.weight.trim() !== "" && `Weight: ${s.weight.trim()} lb`,
    field("Food preferences", s.prefs),
    field("Foods to avoid", s.avoid),
  ].filter((l): l is string => Boolean(l));
  if (about.length) block("About me:", ...about);
  block(
    s.seasonOn && `Season: ${s.season === AUTO ? seasonOf(today) : s.season}`,
    s.cycleOn && `Cycle phase: ${cycleLabel(s.cycle)}`,
  );
  block(photos > 0 && `Media: ${photos} photo${photos === 1 ? "" : "s"} attached in this chat`);
  block(field("Additional notes", s.notes));
  out.push("Plan my next week from this, and reply in exactly the format below.", "", CLAUDE_PROMPT);
  return out.join("\n");
}
