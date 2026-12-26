"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { Stars } from "@/components/week-checkin/made-card";
import { EASE, wantsLessMotion } from "@/lib/motion/curves";
import { useSlidingPill } from "@/lib/motion/use-sliding-pill";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";

const TABS = [
  { key: "todo", label: "To make" },
  { key: "skipped", label: "Skipped" },
  { key: "made", label: "Made" },
] as const;
export type WeekTab = (typeof TABS)[number]["key"];

/** Ellie, Dec 25: "I want to be able to see the meals that I didn't skip in like a clearer way, or the meals I did skip ... And the meals that I made". */
export function WeekTabs({ tab, onTab, counts, plan, children }: {
  tab: WeekTab;
  onTab(t: WeekTab): void;
  counts: Record<WeekTab, number>;
  /** What "To make" shows. */
  plan: ReactNode;
  /** What the other two show. */
  children: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const skippedCount = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, slider, tab);

  // The pill says which way; the list only fades in, so nothing in it is moving when a thumb reaches for it.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    panel.current?.querySelector(`#week-panel-${tab}`)?.animate({ opacity: [0, 1] }, { duration: 200, easing: EASE });
  }, [tab]);

  // A skipped card folds away; its count answers, so it's clear where the meal went. Made it has its own ending.
  const skippedBefore = useRef(counts.skipped);
  useLayoutEffect(() => {
    const more = counts.skipped > skippedBefore.current;
    skippedBefore.current = counts.skipped;
    if (more && !wantsLessMotion()) skippedCount.current?.animate({ transform: ["none", "scale(1.4)", "none"] }, { duration: 320, easing: "ease-out" });
  }, [counts.skipped]);

  return (
    <div ref={panel}>
      <div
        ref={track}
        role="tablist"
        aria-label="This week's meals"
        className="relative isolate mt-6 flex rounded-btn bg-card px-[3px]"
        onKeyDown={(e) => {
          const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!by) return;
          e.preventDefault();
          const to = TABS[(TABS.findIndex((t) => t.key === tab) + by + TABS.length) % TABS.length].key;
          onTab(to);
          document.getElementById(`week-tab-${to}`)?.focus();
        }}
      >
        <span ref={slider} aria-hidden className="pointer-events-none absolute inset-0 bg-white opacity-0" />
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`week-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={tab === t.key ? `week-panel-${t.key}` : undefined}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => onTab(t.key)}
            // The whole 44px takes the tap; the white part sits 3px inside it, as on Ingredients and Steps.
            className="relative flex h-11 flex-1 items-center rounded-btn text-[15px] leading-5 font-medium focus-visible:outline-ink"
          >
            <span data-pill={t.key} className={clsx("flex h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[11px] transition-colors duration-150", tab === t.key ? "bg-white text-ink" : "text-secondary")}>
              {t.label}
              <span ref={t.key === "skipped" ? skippedCount : undefined} className="inline-block text-[13px] tabular-nums opacity-70">{counts[t.key]}</span>
            </span>
          </button>
        ))}
      </div>
      {/* Out of sight, not removed: a card that was just skipped is still sliding away, and only then says so. It keeps its
          width too, or every card would measure its height again on the way back. */}
      <div role="tabpanel" id="week-panel-todo" aria-labelledby="week-tab-todo" inert={tab !== "todo"} className={tab === "todo" ? undefined : "invisible h-0 overflow-hidden"}>
        {plan}
      </div>
      {tab !== "todo" && (
        <div role="tabpanel" id={`week-panel-${tab}`} aria-labelledby={`week-tab-${tab}`}>
          {children}
        </div>
      )}
    </div>
  );
}

const utc = (iso: string, o: Intl.DateTimeFormatOptions) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
};
export const weekday = (iso: string) => utc(iso, { weekday: "long" });
const slot = (m: DeckMeal) => `${weekday(m.date)} ${PERIOD_LABEL[m.period].toLowerCase()}`;

const btn = "h-11 rounded-btn px-4 text-[15px] leading-5 font-medium focus-visible:outline-ink";
const heading = "px-1 text-[13px] leading-5 font-medium text-secondary";
const quiet = `${btn} bg-card text-ink hover:bg-[#e9e9ee]`;

/** A meal's round photo, name and day. Tap it for the recipe. */
function Row({ meal, line, onOpen, end, children }: { meal: DeckMeal; line: string; onOpen(): void; end?: ReactNode; children?: ReactNode }) {
  return (
    <li className="py-2">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onOpen} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-ink">
          <span aria-hidden data-row-photo={meal.id} className="size-14 shrink-0 overflow-hidden rounded-full" style={{ backgroundColor: PERIOD_COLOR[meal.period] }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a thumbnail of her upload or an imported picture */}
            {meal.imageUrl && <img src={meal.imageUrl} alt="" className="size-full object-cover" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[15px] leading-5 font-medium text-ink [overflow-wrap:anywhere]">{meal.title}</span>
            <span className="line-clamp-2 text-[13px] leading-5 text-secondary [overflow-wrap:anywhere]">{line}</span>
          </span>
        </button>
        {end}
      </div>
      {children && <div className="flex pl-[68px]">{children}</div>}
    </li>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-6 py-12 text-center text-[15px] leading-6 text-secondary">{children}</p>;

/** What was skipped or swapped out this week, each with a way back into the plan. */
export function SkippedMeals({ meals, today, canUndoSwap, onOpen, onToday, onUndo }: {
  meals: DeckMeal[];
  today: string;
  /** False once the meal that took its place has been made, skipped or swapped itself. */
  canUndoSwap(m: DeckMeal): boolean;
  onOpen(m: DeckMeal): void;
  onToday(m: DeckMeal): void;
  onUndo(m: DeckMeal): void;
}) {
  if (!meals.length) return <Empty>Nothing skipped this week. Meals you skip or swap out wait here in case you want them.</Empty>;
  return (
    // Ellie, Dec 26: laid out like Made, with "Make today" where the rating is.
    <section aria-label="This week" className="mt-6">
    <h2 className={heading}>This week</h2>
    <ul className="px-1">
      {meals.map((m) => {
        const swapped = m.status === "swapped";
        // A skip can only be undone while its day is still ahead; after that, today is the way back.
        const undoable = swapped ? canUndoSwap(m) : m.date > today;
        return (
          <Row
            key={m.id}
            meal={m}
            onOpen={() => onOpen(m)}
            end={
              <button type="button" onClick={() => onToday(m)} className="relative h-9 shrink-0 rounded-btn-sm bg-lemon px-3 text-[13px] leading-5 font-medium text-ink after:absolute after:-inset-1 hover:bg-[#e6e1a8] focus-visible:outline-ink">
                Make today
              </button>
            }
            line={swapped ? `${slot(m)} · Swapped for ${m.swappedFor ?? "something else"}` : `${slot(m)} · Skipped`}
          >
            {undoable && (
              <button type="button" onClick={() => onUndo(m)} className="-my-1 flex h-11 items-center rounded-sm text-[13px] leading-5 font-medium text-grape hover:text-ink focus-visible:outline-ink">
                {swapped ? "Undo swap" : "Undo skip"}
              </button>
            )}
          </Row>
        );
      })}
    </ul>
    </section>
  );
}

const FIRST = 10; // meals from earlier weeks shown before "Show all"

/** Everything made: this week first, then every week before it, newest first. */
export function MadeMeals({ meals, earlier, onOpen, onRate }: { meals: DeckMeal[]; earlier: DeckMeal[]; onOpen(m: DeckMeal): void; onRate(m: DeckMeal): void }) {
  const [all, setAll] = useState(false);
  if (!meals.length && !earlier.length) return <Empty>Nothing made yet. Swipe a meal right when you’ve made it.</Empty>;
  const row = (m: DeckMeal, line: string) => (
    <Row
      key={m.id}
      meal={m}
      line={line}
      onOpen={() => onOpen(m)}
      end={
        <button type="button" onClick={() => onRate(m)} aria-label={`${m.rating ? "Change rating" : "Rate"}: ${m.title}`} className={m.rating ? "flex h-11 shrink-0 items-center rounded-btn px-1 focus-visible:outline-ink" : `${quiet} shrink-0`}>
          {m.rating ? <Stars rating={m.rating} /> : "Rate"}
        </button>
      }
    />
  );
  const shown = all ? earlier : earlier.slice(0, FIRST);
  return (
    <>
      {meals.length > 0 && (
        <section aria-label="This week" className="mt-6">
          <h2 className={heading}>This week</h2>
          <ul className="px-1">{meals.map((m) => row(m, slot(m)))}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section aria-label="Earlier weeks" className="mt-6">
          <h2 className={heading}>Earlier weeks</h2>
          <ul className="px-1">{shown.map((m) => row(m, `${utc(m.date, { month: "short", day: "numeric" })} · ${PERIOD_LABEL[m.period]}`))}</ul>
          {shown.length < earlier.length && (
            <button type="button" onClick={() => setAll(true)} className={`${quiet} mt-2 w-full`}>
              Show all {earlier.length}
            </button>
          )}
        </section>
      )}
    </>
  );
}
