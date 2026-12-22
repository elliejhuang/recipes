/**
 * The "Your week" check-in: what is stored on the device, and the one text "Copy for Claude" builds.
 * Pure and framework-free, so it can be unit-tested.
 */
import { CLAUDE_PROMPT } from "./prompt";
import { PERIOD_LABEL, type PlanPeriod } from "./types";

export type MadeMeal = { id: number; date: string; period: PlanPeriod; title: string; minutes: number | null; rating: number | null };

export type SectionKind = "last" | "text" | "about" | "media" | "choices";
export type Section = { id: string; name: string; kind: SectionKind; visible: boolean; choices?: string[] };

export type CheckinState = {
  sections: Section[];
  /** Free-text values by section id (built-in "how" and "leftovers", and custom text sections). Kept even when a section is hidden. */
  text: Record<string, string>;
  /** The chosen option of each custom choices section. */
  choice: Record<string, string>;
  goals: string[];
  activity: string;
  weight: string;
  cycle: string;
};

export const GOALS = ["Lose fat", "Build muscle", "More energy", "Maintain"] as const;
export const ACTIVITY = ["Light", "Moderate", "Active", "Intense"] as const;
export const CYCLE = ["Period", "Follicular", "Ovulation", "Luteal", "Not tracking"] as const;
export const NOT_TRACKING = "not tracking";

export const DEFAULT_SECTIONS: Section[] = [
  { id: "last", name: "Last week", kind: "last", visible: true },
  { id: "how", name: "How last week went", kind: "text", visible: true },
  { id: "leftovers", name: "Leftovers", kind: "text", visible: true },
  { id: "this", name: "This week", kind: "about", visible: true },
  { id: "media", name: "Media", kind: "media", visible: true },
];

export const EMPTY_STATE: CheckinState = { sections: DEFAULT_SECTIONS, text: {}, choice: {}, goals: [], activity: "", weight: "", cycle: NOT_TRACKING };

export const STORAGE_KEY = "recipe-box:week-checkin@1";

/** Reads what was saved, tolerating missing or odd data; built-in sections that went missing are put back at the end. */
export function reviveState(raw: string | null): CheckinState {
  if (!raw) return EMPTY_STATE;
  try {
    const o = JSON.parse(raw) as Partial<CheckinState>;
    const sections = Array.isArray(o.sections) ? o.sections.filter((s) => s && typeof s.id === "string" && typeof s.name === "string") : [];
    for (const d of DEFAULT_SECTIONS) if (!sections.some((s) => s.id === d.id)) sections.push(d);
    return {
      sections,
      text: { ...o.text },
      choice: { ...o.choice },
      goals: Array.isArray(o.goals) ? o.goals.filter((g) => (GOALS as readonly string[]).includes(g)) : [],
      activity: typeof o.activity === "string" ? o.activity : "",
      weight: typeof o.weight === "string" ? o.weight : "",
      cycle: typeof o.cycle === "string" && o.cycle ? o.cycle : NOT_TRACKING,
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

export const cycleLabel = (value: string) => CYCLE.find((c) => c.toLowerCase() === value) ?? "Not tracking";
export const cycleValue = (label: string) => label.toLowerCase();

/** The one line under "About you" while it is collapsed. */
export function aboutSummary(s: CheckinState): string {
  const parts = [s.goals.join(", "), s.weight.trim() ? `${s.weight.trim()} lb` : "", s.activity].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Goals, weight and activity";
}

const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });

export function mealLine(m: MadeMeal) {
  return `${dayName(m.date)} ${PERIOD_LABEL[m.period].toLowerCase()}: ${m.title}${m.rating ? ` — rated ${m.rating}/5` : ""}`;
}

/** Everything Claude gets: each visible field on its own line, the ratings, then the reply-format instructions. */
export function buildCopyText(s: CheckinState, meals: MadeMeal[], today: Date, photos: number): string {
  const out: string[] = ["My week check-in from Recipe Box", ""];
  for (const sec of s.sections) {
    if (!sec.visible) continue;
    if (sec.kind === "last") {
      out.push(`${sec.name}:`, ...(meals.length ? meals.map((m) => `- ${mealLine(m)}`) : ["- nothing logged"]), "");
    } else if (sec.kind === "text") {
      const v = (s.text[sec.id] ?? "").trim();
      if (v) out.push(`${sec.name}: ${v.replace(/\n+/g, " / ")}`, "");
    } else if (sec.kind === "choices") {
      const v = s.choice[sec.id];
      if (v) out.push(`${sec.name}: ${v}`, "");
    } else if (sec.kind === "about") {
      out.push(`${sec.name}:`);
      if (s.goals.length) out.push(`Goals: ${s.goals.join(", ")}`);
      if (s.activity) out.push(`Activity level: ${s.activity}`);
      if (s.weight.trim()) out.push(`Weight: ${s.weight.trim()} lb`);
      out.push(`Season: ${seasonOf(today)}`);
      if (s.cycle !== NOT_TRACKING) out.push(`Cycle phase: ${cycleLabel(s.cycle)}`);
      out.push("");
    } else if (sec.kind === "media" && photos > 0) {
      out.push(`${sec.name}: ${photos} photo${photos === 1 ? "" : "s"} attached in this chat`, "");
    }
  }
  out.push("Plan my next week from this, and reply in exactly the format below.", "", CLAUDE_PROMPT);
  return out.join("\n");
}
