"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Orb } from "@/components/voice/orb";
import type { CookedMeal, DeckActions, DeckData, DeckMeal, MealStatus, PlanMacros, SwapOption } from "@/lib/plan/types";
import { PERIOD_LABEL } from "@/lib/plan/types";
import { CookedSheet, type CookedActions } from "./cooked-sheet";
import { SwapSheet } from "./swap-sheet";
import { TodayStrip } from "./today-strip";
import { TopBar } from "./top-bar";
import { MealCard } from "./meal-card";
import { useReducedMotion } from "./use-reduced-motion";
import { useToday } from "./use-today";
import { dayLabel } from "./format";

type Override = { status: MealStatus; swap?: SwapOption };
type Undo = { mealId: number; prev: Override | undefined };
type Toast = { id: number; text: string; undo?: Undo };

const TOAST_MS = 8000;

/** iOS only lets speech play after a tap: a silent utterance on the press unlocks it for the voice screen. */
function primeSpeech() {
  if (!(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis?.speak(u);
  } catch {}
}

/** "Monday, Dec 21" from an ISO date; "Today · Wednesday, Dec 16" when it's near. */
const dayHeader = (iso: string, today: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const near = dayLabel(iso, today);
  return ["Today", "Tomorrow", "Yesterday"].includes(near) ? `${near} · ${date}` : date;
};

const NOTHING: PlanMacros = { calories: 0, proteinG: 0, fatG: 0, fiberG: 0, carbsG: 0 };

const effective = (m: DeckMeal, o: Override | undefined): DeckMeal => {
  if (!o) return m;
  const s = o.swap;
  return {
    ...m,
    status: o.status,
    ...(s
      ? {
          title: s.title,
          macros: s.macros,
          minutes: s.minutes,
          imageUrl: s.imageUrl,
          leftoverOf: null,
          ingredients: [],
          swapOptions: m.swapOptions.filter((x) => x.key !== s.key),
        }
      : null),
  };
};

/**
 * The meal deck: this week's meals as a list in eating order, the next one first. State is optimistic: the card moves at once, `actions.*` runs behind it,
 * and a failure puts the card back and says so.
 *
 * `importHref` (optional) is where the empty state sends her to bring in next week.
 */
export function MealDeck({
  data,
  actions,
  cookedActions,
  initialCooked,
  importHref,
  cookHref = (id) => `/cook/${id}`,
}: {
  data: DeckData;
  actions: DeckActions;
  cookedActions: CookedActions;
  /** Opens the cooked sheet on load (`?cooked=<mealId>`). */
  initialCooked?: CookedMeal | null;
  importHref?: string;
  /** Where a card or the voice button goes. */
  cookHref?: (mealId: number) => string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const [over, setOver] = useState<Record<number, Override>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [cooked, setCooked] = useState<CookedMeal | null>(initialCooked ?? null);
  const [last, setLast] = useState<Undo | null>(null);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);
  const refocus = useRef<number | null>(null);
  const raf = useRef(0);

  const meals = useMemo(() => data.meals.map((m) => effective(m, over[m.id])), [data.meals, over]);
  const queue = meals.filter((m) => m.status === "queued");
  const top = queue[0];

  const today = useToday(data.today.date);

  // Today's eaten total = what the server says + what was marked done in this session.
  const eaten = useMemo<PlanMacros>(() => {
    const sum = { ...(data.today.eatenByDate[today] ?? NOTHING) };
    for (const m of meals) {
      if (m.date !== today || over[m.id]?.status !== "done") continue;
      const orig = data.meals.find((x) => x.id === m.id);
      if (orig?.status === "done") continue;
      sum.calories += m.macros.calories;
      sum.proteinG += m.macros.proteinG;
      sum.fatG += m.macros.fatG;
      sum.fiberG += m.macros.fiberG;
    }
    return sum;
  }, [meals, over, data, today]);

  // The toast clears itself.
  // Its clock starts once the sheets are out of the way, so it's seen for its full 8 s.
  const covered = cooked !== null || swapFor !== null;
  useEffect(() => {
    if (!toast || covered) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast, covered]);

  // The top-bar Undo is good for two minutes, then it's a stale action and goes.
  useEffect(() => {
    if (!last || toast || covered) return;
    const t = setTimeout(() => setLast(null), 120_000);
    return () => clearTimeout(t);
  }, [last, toast, covered]);

  const notify = useCallback((text: string, undo?: Toast["undo"]) => {
    setToast({ id: ++seq.current, text, undo });
  }, []);

  const run = useCallback(
    (meal: DeckMeal, next: Override, text: string, call: () => Promise<void>) => {
      const prev = over[meal.id];
      setOver((o) => ({ ...o, [meal.id]: next }));
      const u = { mealId: meal.id, prev };
      setLast(u);
      notify(text, u);
      pending.current = call().catch(() => {
        setOver((o) => {
          if (o[meal.id] !== next) return o;
          const copy = { ...o };
          if (prev) copy[meal.id] = prev;
          else delete copy[meal.id];
          return copy;
        });
        notify("Couldn’t save that. The card is back.");
      });
    },
    [over, notify],
  );

  const undo = () => {
    const u = last;
    if (!u) return;
    setLast(null);
    setToast(null);
    setCooked((c) => (c?.mealId === u.mealId ? null : c));
    setOver((o) => {
      const copy = { ...o };
      if (u.prev) copy[u.mealId] = u.prev;
      else delete copy[u.mealId];
      return copy;
    });
    pending.current = pending.current
      .then(() => actions.undo(u.mealId))
      .catch(() => notify("Couldn’t undo that. Try again in a moment."));
  };

  /** Opening one card closes another: hold the tapped card still on screen while the other folds. */
  const toggle = (id: number, el: HTMLElement) => {
    const top0 = el.getBoundingClientRect().top;
    // Only a card that closes ABOVE the tapped one can shift it.
    const prev = openId !== null && openId !== id ? document.querySelector<HTMLElement>(`[data-meal-toggle="${openId}"]`)?.closest("article") : null;
    const above = prev && prev.getBoundingClientRect().top < top0 ? prev : null;
    const h0 = above?.offsetHeight ?? 0;
    setOpenId((o) => (o === id ? null : id));
    cancelAnimationFrame(raf.current);
    if (!above) return;
    let t0 = 0;
    const hold = (now: number) => {
      t0 ||= now;
      if (el.isConnected && above.isConnected && above.offsetHeight !== h0) {
        const d = el.getBoundingClientRect().top - top0;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const to = Math.min(max, Math.max(0, window.scrollY + d));
        if (Math.abs(d) > 0.5 && to !== window.scrollY) window.scrollTo({ top: to, behavior: "instant" });
      }
      if (now - t0 < 320) raf.current = requestAnimationFrame(hold);
    };
    raf.current = requestAnimationFrame(hold);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const closeCooked = () => {
    setCooked(null);
    if (initialCooked) router.replace(pathname);
  };

  const openCooked = (m: DeckMeal) =>
    setCooked({
      mealId: m.id,
      recipeId: m.recipeId,
      title: m.title,
      rating: null,
      note: null,
      inRotation: !!m.inRotation,
      photoUrl: null,
    });

  const swapMeal = swapFor !== null ? (queue.find((m) => m.id === swapFor) ?? null) : null;

  // After Made it / Skip removes a card, focus would fall to <body>: send it to the toast's Undo, else the next card.
  useEffect(() => {
    if (refocus.current === null || cooked || swapFor !== null) return;
    const target =
      document.querySelector<HTMLElement>("[data-toast-undo]") ??
      document.querySelector<HTMLElement>(`[data-meal-toggle="${refocus.current}"]`);
    if (target) {
      target.focus({ preventScroll: true });
      refocus.current = null;
    }
  }, [cooked, swapFor, toast, queue.length]);

  const sheets = (
    <>
      {cooked && <CookedSheet key={cooked.mealId} meal={cooked} actions={cookedActions} onClose={closeCooked} />}
      <Toasts toast={swapMeal || cooked ? null : toast} onUndo={undo} />
    </>
  );

  // Empty
  if (!top && !swapMeal) {
    return (
      <div className="mx-auto max-w-md">
        <TopBar title="Meal plan" action="import" onUndo={last && !toast ? undo : undefined} />
        <TodayStrip eaten={eaten} targets={data.today.targets} />
        <div className="mt-6 flex flex-col items-center rounded-[28px] border border-black/[0.06] px-6 py-12 text-center shadow-[0_8px_32px_rgba(0,0,0,0.08)]">
          <h2 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-ink">All caught up</h2>
          <p className="mt-2 max-w-[19rem] text-[15px] leading-6 text-secondary">
            Every meal for this week is handled.
          </p>
          {importHref && (
            <Link href={importHref} className="btn btn-primary mt-6">
              Import week
            </Link>
          )}
        </div>
        {sheets}
      </div>
    );
  }

  return (
    <div className="relative mx-auto max-w-md">
      <TopBar title="Meal plan" action="import" onUndo={last && !toast ? undo : undefined} />
      <TodayStrip eaten={eaten} targets={data.today.targets} />

      {top && (
        <div className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] z-30">
          <div className="mx-auto flex h-16 max-w-md items-center justify-end px-4">
            <Link
              href={`${cookHref(top.id)}?listen=1`}
              aria-label="Voice mode"
              onPointerDown={primeSpeech}
              className="pointer-events-auto flex size-16 items-center justify-center overflow-hidden rounded-full bg-white shadow-[0_0_0_2px_rgba(75,78,109,0.35),0_6px_24px_rgba(75,78,109,0.28)]"
            >
              <Orb state="idle" readLevel={() => 0} size={64} />
            </Link>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 pb-[calc(7rem+env(safe-area-inset-bottom))]">
        {queue.map((m, i) => (
          <Fragment key={m.id}>
            {(i === 0 || queue[i - 1].date !== m.date) && (
              <h2 className={`${i === 0 ? "" : "mt-4 "}px-1 text-[13px] leading-5 font-medium text-secondary`}>
                {dayHeader(m.date, today)}
              </h2>
            )}
            <MealCard
              meal={m}
              next={i === 0}
              open={openId === m.id}
              reduced={reduced}
              cookHref={cookHref(m.id)}
              targets={data.today.targets}
              onToggle={(el) => toggle(m.id, el)}
              onDone={() => {
                refocus.current = queue[i + 1]?.id ?? queue[i - 1]?.id ?? -1;
                run(m, { status: "done" }, `Marked ${PERIOD_LABEL[m.period].toLowerCase()} done`, () => actions.done(m.id));
                openCooked(m);
              }}
              onSkip={() => {
                refocus.current = queue[i + 1]?.id ?? queue[i - 1]?.id ?? -1;
                run(m, { status: "skipped" }, `Skipped ${PERIOD_LABEL[m.period].toLowerCase()}`, () => actions.skip(m.id));
              }}
              onSwap={() => setSwapFor(m.id)}
            />
          </Fragment>
        ))}
      </div>

      {swapMeal && (
        <SwapSheet
          meal={swapMeal}
          onClose={() => setSwapFor(null)}
          onPick={(o) =>
            run(swapMeal, { status: "queued", swap: o }, `Swapped for ${o.title}`, () => actions.swap(swapMeal.id, o.key))
          }
        />
      )}

      {sheets}
    </div>
  );
}

function Toasts({ toast, onUndo }: { toast: Toast | null; onUndo(): void }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(7.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-5"
    >
      {toast && (
        <div
          key={toast.id}
          className="wheel-fade pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-ink py-1 pr-1 pl-5 text-white shadow-[0_8px_32px_rgba(0,0,0,0.16)]"
        >
          <span className="truncate text-[15px] leading-5">{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={onUndo}
              data-toast-undo
              className="h-11 shrink-0 rounded-full px-4 text-[15px] font-medium text-white hover:bg-white/15 focus-visible:outline-white"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
