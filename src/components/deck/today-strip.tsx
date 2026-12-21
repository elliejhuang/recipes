import type { DayProgress, PlanMacros } from "@/lib/plan/types";
import { num } from "./format";

const ROWS = [
  { key: "calories", label: "Calories", unit: "" },
  { key: "proteinG", label: "Protein", unit: " g" },
  { key: "fatG", label: "Fat", unit: " g" },
  { key: "fiberG", label: "Fiber", unit: " g" },
] as const;

/** The daily count: eaten / target for calories, protein, fat and fiber, with a thin bar each. */
export function TodayStrip({ eaten, targets }: { eaten: PlanMacros; targets: DayProgress["targets"] }) {
  const rows = ROWS.filter((r) => targets[r.key]);
  if (!rows.length) return null;
  return (
    <section aria-label="Today" className="mt-4 rounded-[20px] bg-card p-4">
      <h2 className="text-[13px] leading-5 font-medium text-secondary">Today</h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3">
        {rows.map((r) => {
          const t = targets[r.key] as number;
          const v = eaten[r.key];
          return (
            <div key={r.key} className="min-w-0">
              <dt className="truncate text-[13px] leading-5 text-secondary">{r.label}</dt>
              <dd className="mt-0.5 text-[15px] leading-5 font-medium text-ink tabular-nums">
                {num(v)}
                <span className="font-normal text-secondary"> / {num(t)}</span>
              </dd>
              <div role="presentation" className="mt-2 h-1 overflow-hidden rounded-full bg-black/10">
                <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (v / t) * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
