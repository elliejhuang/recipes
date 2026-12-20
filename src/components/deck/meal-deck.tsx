"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DeckActions, DeckData, DeckMeal, MealStatus, PlanMacros, SwapOption } from "@/lib/plan/types";
import { PERIOD_LABEL } from "@/lib/plan/types";
import { TINT, tintBackground } from "./format";
import { Check } from "./icons";
import { SwapSheet } from "./swap-sheet";
import { TodayStrip } from "./today-strip";
import { TopCard } from "./top-card";
import { useReducedMotion } from "./use-reduced-motion";

type Override = { status: MealStatus; swap?: SwapOption };
type Toast = { id: number; text: string; undo?: { mealId: number; prev: Override | undefined } };

const TOAST_MS = 5000;

/* The viewer's own calendar date, for "Today" / "Tomorrow" on the card. Read
   in the browser only (the server doesn't know her time zone), once a minute. */
function subscribeMinute(callback: () => void) {
  const id = setInterval(callback, 60_000);
  return () => clearInterval(id);
}
function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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
          swapOptions: m.swapOptions.filter((x) => x.key !== s.key),
        }
      : null),
  };
};

/**
 * The meal deck: this week's meals as a stack in eating order, the next one on
 * top. State is optimistic: the card moves at once, `actions.*` runs behind it,
 * and a failure puts the card back and says so.
 *
 * `importHref` (optional) is where the empty state sends her to bring in next week.
 */
export function MealDeck({
  data,
  actions,
  importHref,
}: {
  data: DeckData;
  actions: DeckActions;
  importHref?: string;
}) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const clockDate = useSyncExternalStore(subscribeMinute, localDate, () => null);
  const [over, setOver] = useState<Record<number, Override>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);

  const meals = useMemo(() => data.meals.map((m) => effective(m, over[m.id])), [data.meals, over]);
  const queue = meals.filter((m) => m.status === "queued");
  const top = queue[0];
  const upcoming = queue.slice(1, 3);

  // Today's eaten total = what the server says + what was marked done in this session.
  const eaten = useMemo<PlanMacros>(() => {
    const sum = { ...data.today.eaten };
    for (const m of meals) {
      if (m.date !== data.today.date || over[m.id]?.status !== "done") continue;
      const orig = data.meals.find((x) => x.id === m.id);
      if (orig?.status === "done") continue;
      sum.calories += m.macros.calories;
      sum.proteinG += m.macros.proteinG;
      sum.fatG += m.macros.fatG;
      sum.fiberG += m.macros.fiberG;
    }
    return sum;
  }, [meals, over, data]);

  // The toast clears itself.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = useCallback((text: string, undo?: Toast["undo"]) => {
    setToast({ id: ++seq.current, text, undo });
  }, []);

  const run = useCallback(
    (meal: DeckMeal, next: Override, text: string, call: () => Promise<void>) => {
      const prev = over[meal.id];
      setOver((o) => ({ ...o, [meal.id]: next }));
      notify(text, { mealId: meal.id, prev });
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
    const u = toast?.undo;
    if (!u) return;
    setToast(null);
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

  const swapMeal = swapFor !== null ? (queue.find((m) => m.id === swapFor) ?? null) : null;

  // Empty
  if (!top && !swapMeal) {
    return (
      <div className="mx-auto max-w-md">
        <TodayStrip eaten={eaten} targets={data.today.targets} />
        <div className="mt-6 flex flex-col items-center rounded-[32px] bg-card px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-leaf-soft text-leaf">
            <Check />
          </span>
          <h2 className="mt-4 text-[28px] leading-8 font-light tracking-[-0.02em] text-ink">All caught up</h2>
          <p className="mt-2 max-w-[19rem] text-[15px] leading-[22px] text-secondary">
            Every meal for this week is handled. Next week’s plan is the next thing to import.
          </p>
          {importHref && (
            <Link href={importHref} className="btn btn-primary mt-6">
              Import next week
            </Link>
          )}
        </div>
        <Toasts toast={toast} onUndo={undo} />
      </div>
    );
  }

  const shown = top ?? swapMeal!;
  return (
    <div className="relative isolate mx-auto max-w-md">
      {/* A soft wash in the colour of whatever's on top */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-16 top-24 -z-10 h-[460px] rounded-full opacity-60 blur-3xl transition-[background-color] duration-700 motion-reduce:transition-none"
        style={{ backgroundColor: TINT[shown.period].blob }}
      />

      <TodayStrip eaten={eaten} targets={data.today.targets} />

      <div className="mt-5 mb-3 flex items-baseline justify-between px-1">
        <h1 className="text-[13px] leading-4 font-semibold tracking-[0.03em] text-muted uppercase">Up next</h1>
        <p className="text-[13px] leading-4 text-muted tabular-nums">
          {queue.length} {queue.length === 1 ? "meal" : "meals"} left
        </p>
      </div>

      <div className="relative pb-8">
        {/* Cards waiting underneath, peeking out below the top one */}
        {queue.slice(1, 3).map((m, i) => {
          const depth = i + 1 - progress; // 1 → 0 as the top card leaves
          return (
            <div
              key={m.id}
              aria-hidden
              className="absolute inset-x-0 top-0 bottom-8 rounded-[32px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_10px_26px_rgba(40,30,80,0.08)] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
              style={{
                background: tintBackground(m.period),
                transformOrigin: "bottom center",
                transform: `translateY(${depth * 16}px) scale(${1 - depth * 0.045})`,
              }}
            />
          );
        })}

        {top && (
          <TopCard
            key={top.id}
            meal={top}
            upcoming={upcoming}
            todayDate={clockDate ?? data.today.date}
            reduced={reduced}
            onProgress={setProgress}
            onDone={() => {
              setProgress(0);
              run(top, { status: "done" }, `Marked ${PERIOD_LABEL[top.period].toLowerCase()} done`, () =>
                actions.done(top.id),
              );
            }}
            onSkip={() => {
              setProgress(0);
              run(top, { status: "skipped" }, `Skipped ${PERIOD_LABEL[top.period].toLowerCase()}`, () =>
                actions.skip(top.id),
              );
            }}
            onSwap={() => setSwapFor(top.id)}
            onOpen={() => router.push(`/recipes/${top.recipeId}`)}
          />
        )}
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

      {/* Not over the sheet: its rows are what she's reading */}
      <Toasts toast={swapMeal ? null : toast} onUndo={undo} />
    </div>
  );
}

function Toasts({ toast, onUndo }: { toast: Toast | null; onUndo(): void }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-5"
    >
      {toast && (
        <div
          key={toast.id}
          className="wheel-fade pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-ink/90 py-1.5 pr-1.5 pl-4 text-white shadow-[0_10px_30px_rgba(0,0,0,0.2)] backdrop-blur-xl"
        >
          <span className="truncate text-[14px] leading-5 font-medium">{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={onUndo}
              className="h-8 shrink-0 rounded-full bg-white/18 px-3.5 text-[14px] font-semibold text-white"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
