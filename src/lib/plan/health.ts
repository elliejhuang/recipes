/**
 * Apple Health, read by the iPhone app (ios/MyTable/HealthReader.swift) and turned into About me's weight and activity.
 * Pure apart from `healthReader`, so it can be unit-tested.
 */
import type { ACTIVITY, CheckinState } from "./checkin";

export type HealthData = {
  days: number;
  weightLb?: number;
  /** When that weight was taken, in ms. */
  weightAt?: number;
  exerciseMinutes: number;
  steps: number;
  /** Start and end of each workout, in ms. */
  workouts: [number, number][];
};
export type HealthResult = { data: HealthData } | { error: string };

/** What was last taken from Health, so a value she types over it stays until Health has something newer. */
export type HealthLink = { on: boolean; weightAt: number; activity: string };

export const HEALTH_KEY = "recipe-box:health@1";
export const NO_LINK: HealthLink = { on: false, weightAt: 0, activity: "" };

export function reviveLink(raw: string | null): HealthLink {
  try {
    const o = JSON.parse(raw ?? "null") as Partial<HealthLink> | null;
    return {
      on: o?.on === true,
      weightAt: typeof o?.weightAt === "number" ? o.weightAt : 0,
      activity: typeof o?.activity === "string" ? o.activity : "",
    };
  } catch {
    return NO_LINK;
  }
}

/** Only the iPhone app has this, and only from the version that can read Health. */
export function healthReader(): (() => Promise<HealthResult>) | null {
  const native = (window as { __myTableNative?: { readHealth?: () => Promise<HealthResult> } }).__myTableNative;
  return typeof native?.readHealth === "function" ? () => native.readHealth!() : null;
}

/** Total workout minutes, counting time once when two apps saved the same workout. */
export function workoutMinutes(workouts: [number, number][]): number {
  let total = 0;
  let until = -Infinity;
  for (const [start, end] of [...workouts].sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, until));
    until = Math.max(until, end);
  }
  return total / 60_000;
}

/**
 * Her activity level from the average week. 150 to 300 active minutes a week is the usual health guideline, so Moderate
 * and Active sit around it. Lots of walking lifts Light to Moderate. Null when Health has nothing to go on.
 */
export function activityOf(d: HealthData): (typeof ACTIVITY)[number] | null {
  const minutes = (Math.max(d.exerciseMinutes, workoutMinutes(d.workouts)) / d.days) * 7;
  const steps = d.steps / d.days;
  if (!minutes && !steps) return null;
  if (minutes >= 420) return "Intense";
  if (minutes >= 210) return "Active";
  if (minutes >= 90 || steps >= 8000) return "Moderate";
  return "Light";
}

/** What to change in About me, and what to remember having taken. */
export function applyHealth(d: HealthData, link: HealthLink): { patch: Partial<CheckinState>; link: HealthLink; found: boolean } {
  const patch: Partial<CheckinState> = {};
  const next: HealthLink = { ...link, on: true };
  const hasWeight = d.weightLb !== undefined && d.weightLb > 0 && d.weightAt !== undefined;
  if (hasWeight && d.weightAt! > link.weightAt) {
    patch.weight = String(Math.round(d.weightLb! * 10) / 10);
    next.weightAt = d.weightAt!;
  }
  const activity = activityOf(d);
  if (activity && activity !== link.activity) patch.activity = next.activity = activity;
  return { patch, link: next, found: hasWeight || activity !== null };
}
