/**
 * What shapes a week's plan: season, where I am in my cycle, weight, goal,
 * targets and saved preferences. Pure and shared: the app's form, the plan
 * importer and the MCP tools all read and write this one shape.
 */
import { z } from "zod";

const num = z.coerce.number({ error: "should be a number" }).finite();
const text = z.string().trim().optional().nullable();

export const inputsSchema = z.object({
  season: text,
  /** Which week of the cycle the planned week falls in (1 = the week the period starts). */
  cycle_week: num.int().min(1).max(8).optional().nullable(),
  cycle_length_weeks: num.int().min(1).max(8).optional().nullable(),
  weight: num.positive().optional().nullable(),
  weight_unit: z.enum(["lb", "kg"]).optional().nullable(),
  goal: text,
  preferences: text,
  targets: z
    .object({
      calories: num.optional().nullable(),
      protein_g: num.optional().nullable(),
      carbs_g: num.optional().nullable(),
      fat_g: num.optional().nullable(),
      fiber_g: num.optional().nullable(),
    })
    .optional(),
});

export type PlanInputs = z.infer<typeof inputsSchema>;

export const DEFAULT_CYCLE_WEEKS = 4;

const DAY = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** Northern-hemisphere meteorological seasons. */
export function seasonFor(iso: string): string {
  const month = new Date(utc(iso)).getUTCMonth();
  return ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "fall", "fall", "fall", "winter"][month];
}

/** The Monday on or after `today`: the week a plan made now is for. */
export function nextMonday(today = new Date()): string {
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

/** Overlays `patch` on `base`: a value replaces, null clears, undefined leaves alone; targets merge key by key. */
export function mergeInputs(base: PlanInputs, patch: PlanInputs): PlanInputs {
  const out: PlanInputs = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || key === "targets") continue;
    (out as Record<string, unknown>)[key] = value;
  }
  if (patch.targets) out.targets = { ...base.targets, ...Object.fromEntries(Object.entries(patch.targets).filter(([, v]) => v !== undefined)) };
  return out;
}

/**
 * Carries inputs forward from the week they describe (`asOf`) to the week being
 * planned. What moves on its own does: the cycle week steps forward once per
 * week and wraps, and the season follows the date. Everything else carries over.
 */
export function advanceInputs(inputs: PlanInputs, asOf: string | null, target: string): { inputs: PlanInputs; weeks: number } {
  const weeks = asOf ? Math.max(0, Math.round((utc(target) - utc(asOf)) / (7 * DAY))) : 0;
  if (weeks === 0) return { inputs, weeks };
  const next: PlanInputs = { ...inputs, season: seasonFor(target) };
  if (inputs.cycle_week) {
    const length = inputs.cycle_length_weeks ?? DEFAULT_CYCLE_WEEKS;
    next.cycle_week = ((inputs.cycle_week - 1 + weeks) % length) + 1;
  }
  return { inputs: next, weeks };
}
