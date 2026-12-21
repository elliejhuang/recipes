"use client";

/** The inputs that shape a plan, editable. Blank clears a value; Claude can change them too. */
import { useState, useTransition } from "react";
import { savePlanInputsAction } from "@/lib/plan/actions";
import { DEFAULT_CYCLE_WEEKS, type PlanInputs } from "@/lib/plan/inputs";

const SEASONS = ["spring", "summer", "fall", "winter"];
const str = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-[13px] leading-5 text-secondary">{label}</span>
      {children}
    </label>
  );
}

export function InputsForm({ initial, weeksAdvanced }: { initial: PlanInputs; weeksAdvanced: number }) {
  const [v, setV] = useState({
    season: str(initial.season),
    cycle_week: str(initial.cycle_week),
    cycle_length_weeks: str(initial.cycle_length_weeks),
    weight: str(initial.weight),
    weight_unit: initial.weight_unit ?? "lb",
    goal: str(initial.goal),
    preferences: str(initial.preferences),
    calories: str(initial.targets?.calories),
    protein_g: str(initial.targets?.protein_g),
    fat_g: str(initial.targets?.fat_g),
    fiber_g: str(initial.targets?.fiber_g),
  });
  const [status, setStatus] = useState<"idle" | "saved">("idle");
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, start] = useTransition();
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((prev) => ({ ...prev, [key]: e.target.value }));
    setStatus("idle");
  };

  function save() {
    setErrors([]);
    start(async () => {
      const r = await savePlanInputsAction({
        season: orNull(v.season),
        cycle_week: orNull(v.cycle_week),
        cycle_length_weeks: orNull(v.cycle_length_weeks),
        weight: orNull(v.weight),
        weight_unit: v.weight_unit,
        goal: orNull(v.goal),
        preferences: orNull(v.preferences),
        targets: {
          calories: orNull(v.calories),
          protein_g: orNull(v.protein_g),
          fat_g: orNull(v.fat_g),
          fiber_g: orNull(v.fiber_g),
        },
      });
      if (r.ok) setStatus("saved");
      else setErrors(r.errors);
    });
  }

  return (
    <form
      className="mt-6 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h2 className="text-[15px] leading-6 font-medium">What shapes this week</h2>
      {weeksAdvanced > 0 && (
        <p className="text-[13px] leading-5 text-secondary">
          Carried forward from last week: the cycle week and season moved on by themselves. Change them if that&rsquo;s off.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Season">
          <select className="field w-full" value={v.season} onChange={set("season")}>
            <option value="">Not set</option>
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Cycle week (of ${v.cycle_length_weeks || DEFAULT_CYCLE_WEEKS})`}>
          <input className="field w-full" inputMode="numeric" value={v.cycle_week} onChange={set("cycle_week")} />
        </Field>
        <Field label="Weight">
          <input className="field w-full" inputMode="decimal" value={v.weight} onChange={set("weight")} />
        </Field>
        <Field label="Weight unit">
          <select className="field w-full" value={v.weight_unit} onChange={set("weight_unit")}>
            <option value="lb">lb</option>
            <option value="kg">kg</option>
          </select>
        </Field>
      </div>

      <Field label="Goal">
        <input className="field w-full" value={v.goal} onChange={set("goal")} />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-[13px] leading-5 text-secondary">Daily targets</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Calories">
            <input className="field w-full" inputMode="numeric" value={v.calories} onChange={set("calories")} />
          </Field>
          <Field label="Protein (g)">
            <input className="field w-full" inputMode="numeric" value={v.protein_g} onChange={set("protein_g")} />
          </Field>
          <Field label="Fat (g)">
            <input className="field w-full" inputMode="numeric" value={v.fat_g} onChange={set("fat_g")} />
          </Field>
          <Field label="Fiber (g)">
            <input className="field w-full" inputMode="numeric" value={v.fiber_g} onChange={set("fiber_g")} />
          </Field>
        </div>
      </fieldset>

      <Field label="Saved preferences">
        <textarea
          className="field min-h-[110px] w-full resize-y"
          rows={4}
          value={v.preferences}
          onChange={set("preferences")}
        />
      </Field>

      {errors.length > 0 && (
        <ul className="space-y-1 text-[13px] leading-5 text-warn">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? "Saving…" : "Save inputs"}
        </button>
        <span role="status" className="text-[13px] leading-5 text-secondary">
          {status === "saved" ? "Saved" : ""}
        </span>
      </div>
    </form>
  );
}
