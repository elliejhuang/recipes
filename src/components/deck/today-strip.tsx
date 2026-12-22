import type { DayProgress, PlanMacros } from "@/lib/plan/types";
import { num } from "./format";
import { MacroRing } from "./macro-ring";

const ROWS = [
  { key: "calories", label: "Calories" },
  { key: "proteinG", label: "Protein" },
  { key: "fatG", label: "Fat" },
  { key: "fiberG", label: "Fiber" },
] as const;

/** The daily count as four rings: eaten / target for calories, protein, fat and fiber. */
export function TodayStrip({ eaten, targets }: { eaten: PlanMacros; targets: DayProgress["targets"] }) {
  const rows = ROWS.filter((r) => targets[r.key]);
  if (!rows.length) return null;
  return (
    <section aria-label="Today" className="mt-4">
      <h2 className="sr-only">Today</h2>
      <dl className="grid grid-cols-4 gap-x-1">
        {rows.map((r) => {
          const t = targets[r.key] as number;
          const v = eaten[r.key];
          return (
            <div key={r.key} className="flex min-w-0 flex-col items-center">
              <dt className="order-last mt-1.5 text-[13px] leading-5 text-grape">{r.label}</dt>
              {/* The ring, with eaten over target inside it. */}
              <dd className="relative tabular-nums">
                <MacroRing label={r.label} fraction={v / t} size={72} stroke={6} inside={false} below={false} />
                <span className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[15px] leading-5 font-medium text-ink">{num(v)}</span>
                  <span className="text-[11px] leading-4 text-grape">/ {num(t)}</span>
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
