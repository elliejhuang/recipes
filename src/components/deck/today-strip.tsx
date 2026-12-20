import type { DayProgress, PlanMacros } from "@/lib/plan/types";
import { num } from "./format";

const ITEMS = [
  { key: "calories", label: "Calories", unit: "" },
  { key: "proteinG", label: "Protein", unit: "g" },
  { key: "fatG", label: "Fat", unit: "g" },
  { key: "fiberG", label: "Fiber", unit: "g" },
] as const;

/** Eaten against target for the four numbers Ellie tracks. */
export function TodayStrip({ eaten, targets }: { eaten: PlanMacros; targets: DayProgress["targets"] }) {
  return (
    <section
      aria-label="Today so far"
      className="material grid grid-cols-4 gap-3 rounded-[22px] bg-white/65 px-4 py-3 shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_6px_20px_rgba(0,0,0,0.05)] backdrop-blur-xl backdrop-saturate-150"
    >
      {ITEMS.map(({ key, label, unit }) => {
        const have = eaten[key];
        const goal = targets[key];
        const pct = goal && Number.isFinite(have) ? Math.min(100, Math.max(0, (have / goal) * 100)) : 0;
        return (
          <div key={key} className="min-w-0">
            <p className="text-[11px] leading-4 font-semibold tracking-[0.02em] text-muted uppercase">{label}</p>
            <p className="mt-0.5 truncate text-[15px] leading-5 font-semibold tracking-[-0.01em] text-ink tabular-nums">
              {num(have)}
              {unit}
            </p>
            <p className="truncate text-[12px] leading-4 text-muted tabular-nums">
              {goal ? `of ${num(goal)}${unit}` : "no target"}
            </p>
            <div aria-hidden className="mt-1 h-[3px] overflow-hidden rounded-full bg-black/[0.07]">
              <div
                className="h-full rounded-full bg-leaf transition-[width] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}
