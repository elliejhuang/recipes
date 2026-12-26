"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { FigPhoto } from "@/components/fig";
import { Stars } from "@/components/week-checkin/made-card";
import { EASE, wantsLessMotion } from "@/lib/motion/curves";
import { TabFig } from "./tab-fig";
import { useSlidingPill } from "@/lib/motion/use-sliding-pill";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";

const TABS = [
  { key: "todo", label: "Make" },
  { key: "history", label: "History" },
] as const;
export type WeekTab = (typeof TABS)[number]["key"];

/** Ellie, Dec 26: "split the top tab into make, and then history". */
export function WeekTabs({ tab, onTab, skipped, plan, children }: {
  tab: WeekTab;
  onTab(t: WeekTab): void;
  /** How many meals are skipped this week. */
  skipped: number;
  /** What Make shows. */
  plan: ReactNode;
  /** What History shows. */
  children: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const historyLabel = useRef<HTMLSpanElement>(null);
  useSlidingPill(track, slider, tab);

  // The pill says which way; the list only fades in, so nothing in it is moving when a thumb reaches for it.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    panel.current?.querySelector(`#week-panel-${tab}`)?.animate({ opacity: [0, 1] }, { duration: 200, easing: EASE });
  }, [tab]);

  // A skipped card folds away; the word History answers, so it's clear where the meal went. Made it has its own ending.
  const skippedBefore = useRef(skipped);
  useLayoutEffect(() => {
    const more = skipped > skippedBefore.current;
    skippedBefore.current = skipped;
    if (more && !wantsLessMotion()) historyLabel.current?.animate({ transform: ["none", "scale(1.15)", "none"] }, { duration: 320, easing: "ease-out" });
  }, [skipped]);

  return (
    <div ref={panel}>
      <div
        ref={track}
        role="tablist"
        aria-label="This week's meals"
        className="relative isolate mt-7 flex rounded-btn bg-lilac px-[3px]"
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
            <span data-pill={t.key} className={clsx("flex h-[38px] flex-1 items-center justify-center rounded-[11px] transition-colors duration-150", tab === t.key ? "bg-white text-ink" : "text-fig")}>
              <span ref={t.key === "history" ? historyLabel : undefined} className="inline-block">{t.label}</span>
            </span>
          </button>
        ))}
        <TabFig eaten={tab === "history"} />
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
          <span aria-hidden data-row-photo={meal.id} className="relative size-14 shrink-0 overflow-hidden rounded-full" style={{ backgroundColor: PERIOD_COLOR[meal.period] }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a thumbnail of her upload or an imported picture */}
            {meal.imageUrl ? <img src={meal.imageUrl} alt="" className="size-full object-cover" /> : <FigPhoto />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[15px] leading-5 font-medium text-ink [overflow-wrap:anywhere]">{meal.title}</span>
            <span className="line-clamp-2 text-[13px] leading-5 text-secondary [overflow-wrap:anywhere]">{line}</span>
          </span>
        </button>
        {end}
      </div>
      {children && <div className="flex gap-5 pl-[68px]">{children}</div>}
    </li>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-6 py-12 text-center text-[15px] leading-6 text-secondary">{children}</p>;

const FIRST = 10; // meals from earlier weeks shown before "Show all"
const text = "-my-1 flex h-11 items-center rounded-sm text-[13px] leading-5 font-medium text-fig hover:text-ink focus-visible:outline-ink disabled:opacity-50";

/**
 * Ellie, Dec 26: "history can show both skipped and rated. The ones that say skip should just say like skipped instead of
 * the rating. And then you should be able to like remake them". This week first, then every week before it, newest first.
 */
export function History({ meals, earlier, today, busy, canUndoSwap, onOpen, onRate, onAgain, onUndo }: {
  meals: DeckMeal[];
  earlier: DeckMeal[];
  today: string;
  /** One is being added to the plan. */
  busy: boolean;
  /** False once the meal that took its place has been made, skipped or swapped itself. */
  canUndoSwap(m: DeckMeal): boolean;
  onOpen(m: DeckMeal): void;
  onRate(m: DeckMeal): void;
  onAgain(m: DeckMeal): void;
  onUndo(m: DeckMeal): void;
}) {
  const [all, setAll] = useState(false);
  if (!meals.length && !earlier.length) return <Empty>Nothing here yet. Meals you make or skip show up here.</Empty>;
  const row = (m: DeckMeal, when: string, thisWeek: boolean) => {
    const made = m.status === "done";
    const swapped = m.status === "swapped";
    // A skip can only be undone while its day is still ahead; after that, today is the way back.
    const undoable = thisWeek && !made && (swapped ? canUndoSwap(m) : m.date > today);
    return (
      <Row
        key={m.id}
        meal={m}
        line={swapped ? `${when} · ${m.swappedFor ?? "Something else"} instead` : when}
        onOpen={() => onOpen(m)}
        end={
          made ? (
            <button type="button" onClick={() => onRate(m)} aria-label={`${m.rating ? "Change rating" : "Rate"}: ${m.title}`} className={m.rating ? "flex h-11 shrink-0 items-center rounded-btn px-1 focus-visible:outline-ink" : `${quiet} shrink-0`}>
              {m.rating ? <Stars rating={m.rating} /> : "Rate"}
            </button>
          ) : (
            <span className="shrink-0 px-1 text-[13px] leading-5 text-secondary">{swapped ? "Swapped" : "Skipped"}</span>
          )
        }
      >
        <button type="button" disabled={busy} onClick={() => onAgain(m)} className={text}>
          {made ? "Make again" : "Make today"}
        </button>
        {undoable && (
          <button type="button" onClick={() => onUndo(m)} className={text}>
            {swapped ? "Undo swap" : "Undo skip"}
          </button>
        )}
      </Row>
    );
  };
  const shown = all ? earlier : earlier.slice(0, FIRST);
  return (
    <>
      {meals.length > 0 && (
        <section aria-label="This week" className="mt-6">
          <h2 className={heading}>This week</h2>
          <ul className="px-1">{meals.map((m) => row(m, slot(m), true))}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section aria-label="Earlier weeks" className="mt-6">
          <h2 className={heading}>Earlier weeks</h2>
          <ul className="px-1">{shown.map((m) => row(m, `${utc(m.date, { month: "short", day: "numeric" })} · ${PERIOD_LABEL[m.period]}`, false))}</ul>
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
