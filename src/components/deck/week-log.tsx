import { useId, useState } from "react";
import { Check, ChevronsRight } from "lucide-react";
import { clsx } from "clsx";
import { Stars } from "@/components/week-checkin/made-card";
import { Fold } from "@/components/week-checkin/fold";
import { PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";

const weekday = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
};

const btn = "h-11 rounded-full px-4 text-[15px] leading-5 font-medium focus-visible:outline-ink";

function Sign({ meal }: { meal: DeckMeal }) {
  if (meal.status === "done" && meal.rating) return <Stars rating={meal.rating} />;
  const [Icon, label] = meal.status === "done" ? [Check, "Made"] as const : [ChevronsRight, "Skipped"] as const;
  return (
    <span role="img" aria-label={label} className={clsx("shrink-0", meal.status === "done" ? "text-ink" : "text-secondary")}>
      <Icon aria-hidden size={18} strokeWidth={2} />
    </span>
  );
}

/**
 * Feedback r8: "act more like a log of the things you made and the things you skipped, in case I want to go back to them".
 * Plain lines under the plan. Tap one for its recipe; a skipped one can also move to today, which takes it off the log.
 */
export function WeekLog({ meals, onOpen, onToday, onRate }: { meals: DeckMeal[]; onOpen(m: DeckMeal): void; onToday(m: DeckMeal): void; onRate(m: DeckMeal): void }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const uid = useId();
  if (!meals.length) return null;
  return (
    <section aria-label="Earlier this week" className="mt-8 px-1">
      <h2 className="text-[13px] leading-5 font-medium text-secondary">Earlier this week</h2>
      <ul className="mt-1">
        {meals.map((m) => {
          const open = openId === m.id;
          return (
            <li key={m.id}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${uid}-${m.id}`}
                onClick={() => setOpenId(open ? null : m.id)}
                className="flex min-h-14 w-full items-center gap-4 rounded-xl py-2 text-left focus-visible:outline-2 focus-visible:outline-ink"
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[15px] leading-5 text-ink [overflow-wrap:anywhere]">{m.title}</span>
                  <span className="block text-[13px] leading-5 text-secondary">
                    {weekday(m.date)} {PERIOD_LABEL[m.period].toLowerCase()}
                  </span>
                </span>
                <Sign meal={m} />
              </button>
              <Fold id={`${uid}-${m.id}`} open={open}>
                {open && (
                  <div className="flex gap-2 pt-1 pb-3">
                    <button type="button" onClick={() => onOpen(m)} className={`${btn} bg-card text-ink hover:bg-[#e9e9ee]`}>
                      Open recipe
                    </button>
                    {m.status === "skipped" ? (
                      <button type="button" onClick={() => onToday(m)} className={`${btn} bg-lemon text-ink hover:bg-[#e6e1a8]`}>
                        Move to today
                      </button>
                    ) : (
                      <button type="button" onClick={() => onRate(m)} className={`${btn} bg-card text-ink hover:bg-[#e9e9ee]`}>
                        Rate
                      </button>
                    )}
                  </div>
                )}
              </Fold>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
