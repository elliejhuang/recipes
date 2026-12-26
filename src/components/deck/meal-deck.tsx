"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { CookedMeal, DeckActions, DeckData, DeckMeal, MealStatus, SwapOption } from "@/lib/plan/types";
import { PERIOD_COLOR, PERIOD_LABEL, byEatingOrder, slotPosition } from "@/lib/plan/types";
import { CookedSheet, type CookedActions } from "./cooked-sheet";
import { SwapSheet } from "./swap-sheet";
import { TopBar } from "./top-bar";
import { MealCard, type SwipeSide } from "./meal-card";
import { History, WeekTabs, weekday, type WeekTab } from "./week-tabs";
import { RecipeSheet } from "@/components/recipe-sheet";
import { joinAmount, shortenAmount, splitAmount } from "@/lib/parse-ingredient";
import { scaleLine, scaleWord } from "@/lib/scale-line";
import type { DeckIngredient } from "@/lib/plan/types";
import { returningTo, shrinkToCard } from "@/lib/motion/card-reveal";
import { TOAST_MS } from "@/lib/toast";
import { useReducedMotion } from "./use-reduced-motion";
import { useToday } from "./use-today";
import { dayLabel } from "./format";

type Place = { date: string; position: number };
/** `gone`: it left the plan, and nothing should show it. */
type Change = { status: MealStatus; swap?: SwapOption; place?: Place; gone?: boolean };
/** `from`: the status the server had when the change was made. Once the server says something else, the change has landed. */
type Override = Change & { from?: MealStatus };
/** How to take the last action back: what each card showed before, and the call that reverses it on the server. */
type Undo = { before: [id: number, prev: Override | undefined][]; saved: Promise<boolean>; call(): Promise<void> };
type Toast = { id: number; text: string; undo?: Undo };


/** Puts each card back to what it showed before. */
const revert = (o: Record<number, Override>, before: Undo["before"]) => {
  const copy = { ...o };
  for (const [id, prev] of before) {
    if (prev) copy[id] = prev;
    else delete copy[id];
  }
  return copy;
};

/** "Monday, Dec 21" from an ISO date; "Today · Wednesday, Dec 16" when it's near. */
const dayHeader = (iso: string, today: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  const near = dayLabel(iso, today);
  return ["Today", "Tomorrow", "Yesterday"].includes(near) ? `${near} · ${date}` : date;
};

const scaled = (i: DeckIngredient, factor: number): DeckIngredient => {
  const { amount, rest } = splitAmount(scaleLine(joinAmount(i.amount, i.name), factor));
  return { amount: shortenAmount(amount), name: rest };
};

const effective = (m: DeckMeal, o: Override | undefined): DeckMeal => {
  if (!o || o.from !== m.status) return m;
  const s = o.swap;
  return {
    ...m,
    status: o.status,
    ...o.place,
    ...(s
      ? {
          title: s.title,
          macros: s.macros,
          minutes: s.minutes,
          imageUrl: s.imageUrl,
          swapPhotoUrl: s.imageUrl,
          leftoverOf: null,
          ingredients: s.ingredients ?? [],
          steps: s.steps ?? [],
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
  const [swapFor, setSwapFor] = useState<DeckMeal | null>(null);
  const [openId, setOpenId] = useState<number | null>(returningTo);
  const [cooked, setCooked] = useState<CookedMeal | null>(initialCooked ?? null);
  const [recipe, setRecipe] = useState<DeckMeal | null>(null);
  const [tab, setTab] = useState<WeekTab>("todo");
  const [swiped, setSwiped] = useState<{ id: number; side: SwipeSide } | null>(null);
  // Amounts being changed: shown at once, until the server's copy of them arrives.
  const [scaling, setScaling] = useState<{ recipeId: number; factor: number; from: DeckData } | null>(null);
  const [adding, setAdding] = useState(false);
  const seq = useRef(0);
  const refocus = useRef<number | null>(null);
  const raf = useRef(0);
  const reveal = useRef<number | null>(null);

  const today = useToday(data.today.date);

  const saved = useMemo(() => [...data.meals, ...(data.skipped ?? []), ...(data.made ?? [])], [data.meals, data.skipped, data.made]);
  const savedStatus = useMemo(() => new Map(saved.map((m) => [m.id, m.status])), [saved]);
  // A meal that has left the plan can come back later (Claude's alternates do), so what was done to it is forgotten.
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setOver((o) => Object.fromEntries(Object.entries(o).filter(([id]) => savedStatus.has(Number(id)))));
  }
  /** What's been changed on a card and hasn't reached the server's copy yet. */
  const live = (id: number): Override | undefined => (over[id] && over[id].from === savedStatus.get(id) ? over[id] : undefined);

  // Feedback r5: skipped meals stay with the week; an override can move a card between the lists at once.
  const meals = useMemo(
    () =>
      saved
        .filter((m) => !(over[m.id]?.gone && over[m.id].from === m.status))
        .map((m) => effective(m, over[m.id]))
        .map((m) => (scaling?.from === data && scaling.recipeId === m.recipeId ? { ...m, ingredients: m.ingredients.map((i) => scaled(i, scaling.factor)) } : m))
        .sort(byEatingOrder),
    [saved, over, scaling, data],
  );
  const queue = meals.filter((m) => m.status === "queued");
  // Skipped meals just swapped into another slot. Only cards still here count: once the page refreshes, a swapped
  // card has a new id and its old override says nothing.
  const reused = new Set(meals.map((m) => live(m.id)?.swap?.key));
  const past = meals.filter((m) => m.status === "done" || ((m.status === "skipped" || m.status === "swapped") && !reused.has(`week:${m.id}`))).reverse();
  const top = queue[0];

  // A swap that finishes saving while this sheet is open gives the card a new id, so find it by its place then.
  // Without that the sheet vanished and the pick was dropped.
  const swapping = swapFor && (queue.find((m) => m.id === swapFor.id) ?? queue.find((m) => m.date === swapFor.date && m.period === swapFor.period && m.position === swapFor.position) ?? null);

  // The toast clears itself.
  // Its clock starts once the sheets are out of the way, so it's seen for its full 8 s.
  const covered = cooked !== null || swapping !== null || recipe !== null;
  useEffect(() => {
    if (!toast || covered) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast, covered]);

  // Like Reminders: touching anywhere else puts a swiped card back.
  const swipedId = swiped?.id;
  useEffect(() => {
    if (swipedId === undefined) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(`[data-meal-card="${swipedId}"]`)) setSwiped(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [swipedId]);

  const notify = useCallback((text: string, undo?: Toast["undo"]) => {
    setToast({ id: ++seq.current, text, undo });
  }, []);

  /** Show the change now, save it behind, and offer Undo; if saving fails, put it back and say so. */
  const run = (wanted: [id: number, next: Change][], text: string, call: () => Promise<void>, reverse: () => Promise<void>) => {
    const changes = wanted.map(([id, next]): [number, Override] => [id, { ...next, from: savedStatus.get(id) }]);
    const before: Undo["before"] = changes.map(([id]) => [id, live(id)]);
    setSwiped(null);
    setOver((o) => ({ ...o, ...Object.fromEntries(changes) }));
    const saved = call().then(
      () => true,
      () => {
        // Unless something newer has happened to the same cards since.
        setOver((o) => (changes.every(([id, next]) => o[id] === next) ? revert(o, before) : o));
        notify("Couldn’t save that. The card is back.");
        return false;
      },
    );
    notify(text, { before, saved, call: reverse });
  };

  const undo = () => {
    const u = toast?.undo;
    if (!u) return;
    setToast(null);
    setCooked((c) => (u.before.some(([id]) => id === c?.mealId) ? null : c));
    setOver((o) => revert(o, u.before));
    // Nothing to reverse if it never saved (reversing a trade that didn't happen would make it happen).
    void u.saved.then((ok) => (ok ? u.call() : undefined)).catch(() => notify("Couldn’t undo that. Try again in a moment."));
  };

  /** Ellie, Dec 26: a recipe's amounts, halved, doubled or quadrupled from its card. */
  const scale = async (m: DeckMeal, factor: number) => {
    if (scaling || !actions.scale || !actions.unscale) return;
    const { unscale } = actions;
    setScaling({ recipeId: m.recipeId, factor, from: data });
    try {
      const before = await actions.scale(m.recipeId, factor);
      if (!before) throw new Error("That recipe is gone.");
      notify(`${scaleWord(factor)} the amounts`, { before: [], saved: Promise.resolve(true), call: () => unscale(m.recipeId, before) });
    } catch {
      notify("Couldn’t change the amounts. Try again.");
    } finally {
      setScaling(null);
    }
  };

  const placeOf = (m: DeckMeal): Place => ({ date: m.date, position: m.position });

  const swapWith = (meal: DeckMeal, o: SwapOption) => {
    const [kind, ref] = o.key.split(":");
    const other = kind === "trade" ? queue.find((m) => m.id === Number(ref)) : undefined;
    const trade = () => actions.swap(meal.id, o.key);
    if (other) {
      // Feedback r5: two meals still to come trade days. Trading again is the undo.
      run(
        [
          [meal.id, { ...live(meal.id), status: "queued", place: placeOf(other) }],
          [other.id, { ...live(other.id), status: "queued", place: placeOf(meal) }],
        ],
        `Swapped with ${dayLabel(other.date, today)}`,
        trade,
        trade,
      );
    } else {
      run([[meal.id, { ...live(meal.id), status: "queued", swap: o }]], `Swapped for ${o.title}`, () => actions.swap(meal.id, o.key), () => actions.undo(meal.id));
    }
  };

  // Back from cooking: the cooking screen's colour shrinks onto the card it came from.
  useLayoutEffect(() => shrinkToCard((id) => document.querySelector<HTMLElement>(`[data-meal-card="${id}"]`)), []);

  /** To the plan, with the meal that just came back open and on screen. */
  const showInPlan = (id: number) => {
    refocus.current = -1;
    setTab("todo");
    setOpenId(id);
    reveal.current = id;
  };
  // Once the plan is showing again, bring that meal to the middle. A meal made again arrives with the page's next data.
  useEffect(() => {
    if (reveal.current === null || tab !== "todo") return;
    const el = document.querySelector(`[data-meal-toggle="${reveal.current}"]`)?.closest("article");
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
    reveal.current = null;
  }, [tab, reduced, saved]);

  /** Feedback r8: a skipped or swapped-out meal goes back in the plan, today or on its own day. */
  const restore = (m: DeckMeal, date: string) => {
    const from = placeOf(m);
    const position = slotPosition(queue.filter((q) => q.date === date), m.period, m.position);
    run(
      [[m.id, { status: "queued", place: { date, position } }]],
      date === today ? "Moved to today" : `Back on ${weekday(date)}`,
      () => actions.restore(m.id, date),
      () => actions.putBack(m.id, from),
    );
    showInPlan(m.id);
  };

  /** Ellie, Dec 26: "you should be able to like remake them". Its id comes from the server, so the card shows once that's back. */
  const again = async (m: DeckMeal) => {
    const { again: add, unagain } = actions;
    if (adding || !add || !unagain) return;
    setAdding(true);
    try {
      const id = await add(m.id, today);
      notify("Added to today", { before: [], saved: Promise.resolve(true), call: () => unagain(id) });
      showInPlan(id);
    } catch {
      notify("Couldn’t add that. Try again.");
    } finally {
      setAdding(false);
    }
  };

  const standIn = (m: DeckMeal) => (m.status === "swapped" ? queue.find((q) => q.id === m.swappedTo) : undefined);

  /** A swapped-out meal takes its place back from the one that replaced it. */
  const unswap = (m: DeckMeal) => {
    const other = standIn(m);
    if (!other) return;
    // How the swap was made, to make it again: a copy of another meal, a Rotation recipe, or one of Claude's alternates.
    const copy = other.planKey.match(/~(rot|week)(\d+)$/);
    run(
      [
        [m.id, { status: "queued", place: placeOf(other) }],
        [other.id, { status: "swapped", gone: true }],
      ],
      "Swap undone",
      () => actions.undo(m.id),
      () => actions.swap(m.id, copy ? `${copy[1]}:${copy[2]}` : `alt:${other.id}`),
    );
    showInPlan(m.id);
  };

  /** Opening one card closes another: hold the tapped card still on screen while the other folds. */
  const toggle = (id: number, el: HTMLElement) => {
    setSwiped(null);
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
      rating: m.rating ?? null,
      note: m.note ?? null,
      inRotation: !!m.inRotation,
      photoUrl: null,
      imageUrl: m.imageUrl,
    });

  // Feedback r5: "swap for any lunch in this week's meal plan": every other one, then what the server offers.
  const swapMeal = swapping && {
    ...swapping,
    swapOptions: [
      ...queue
        // Any other day this week, gone by or not: a lunch she missed can still be had. Two on the same day would trade nothing.
        .filter((m) => m.period === swapping.period && m.date !== swapping.date)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((m): SwapOption => ({ key: `trade:${m.id}`, source: "week", title: m.title, macros: m.macros, minutes: m.minutes, imageUrl: m.swapPhotoUrl ?? m.imageUrl, when: dayLabel(m.date, today) })),
      ...swapping.swapOptions,
    ],
  };

  // The pick lands once the sheet has slid away, so it reads the card as it is then.
  const swapNow = useRef<DeckMeal | null>(null);
  useEffect(() => {
    swapNow.current = swapping;
  });

  // After Made it / Skip removes a card, focus would fall to <body>: send it to the toast's Undo, else the next card.
  useEffect(() => {
    if (refocus.current === null || cooked || swapping) return;
    const target =
      document.querySelector<HTMLElement>("[data-toast-undo]") ??
      document.querySelector<HTMLElement>(`[data-meal-toggle="${refocus.current}"]`);
    if (target) {
      target.focus({ preventScroll: true });
      refocus.current = null;
    }
  }, [cooked, swapping, toast, queue.length]);

  const sheets = (
    <>
      {cooked && <CookedSheet key={cooked.mealId} meal={cooked} actions={cookedActions} onClose={closeCooked} />}
      {recipe && <RecipeSheet key={recipe.id} recipe={{ id: recipe.recipeId, title: recipe.title, imageUrl: recipe.imageUrl }} photo={() => document.querySelector<HTMLElement>(`[data-row-photo="${recipe.id}"]`)} color={PERIOD_COLOR[recipe.period]} onClose={() => setRecipe(null)} />}
      <Toasts toast={covered ? null : toast} onUndo={undo} />
    </>
  );

  const skipped = past.filter((m) => m.status === "skipped").length;
  const anySkipped = past.some((m) => m.status !== "done");
  const choose = (t: WeekTab) => {
    setSwiped(null);
    reveal.current = null;
    setTab(t);
  };
  const list = (
    <History
      meals={past}
      earlier={data.earlier ?? []}
      today={today}
      busy={adding}
      canUndoSwap={(m) => !!standIn(m)}
      onOpen={setRecipe}
      onRate={openCooked}
      // One skipped this week moves; anything made, or from another week, stays in History and is copied.
      onAgain={(m) => (m.status !== "done" && savedStatus.has(m.id) ? restore(m, today) : void again(m))}
      onUndo={(m) => (m.status === "swapped" ? unswap(m) : restore(m, m.date))}
    />
  );

  // Empty
  if (!top && !swapMeal) {
    return (
      <div className="mx-auto max-w-md">
        {/* Feedback r1: tab and title renamed "Meal plan" -> "Plan"; the daily totals strip is gone (irrelevant without Health sync). */}
        <TopBar title="Plan" action="import" />
        <WeekTabs
          tab={tab}
          onTab={choose}
          skipped={skipped}
          plan={
            <div className="mt-6 flex flex-col items-center rounded-[28px] border border-black/[0.06] px-6 py-12 text-center shadow-[0_8px_32px_rgba(0,0,0,0.08)]">
              <h2 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-ink">All caught up</h2>
              <p className="mt-2 max-w-[19rem] text-[15px] leading-6 text-secondary">
                {anySkipped ? "Nothing left to cook but what you skipped." : "Every meal for this week is handled."}
              </p>
              {importHref && (
                <Link href={importHref} className="btn btn-primary mt-6">
                  Plan next week
                </Link>
              )}
            </div>
          }
        >
          {list}
        </WeekTabs>
        {sheets}
      </div>
    );
  }

  return (
    <div className="relative mx-auto max-w-md">
      <TopBar title="Plan" action="import" />

      <WeekTabs
        tab={tab}
        onTab={choose}
        skipped={skipped}
        plan={
          <div className="mt-6 flex flex-col gap-3">
            {queue.map((m, i) => (
              <Fragment key={m.id}>
                {(i === 0 || queue[i - 1].date !== m.date) && (
                  <h2 className={`${i === 0 ? "" : "mt-4 "}px-1 text-[13px] leading-5 font-medium text-secondary`}>
                    {dayHeader(m.date, today)}
                  </h2>
                )}
                <MealCard
                  meal={m}
                  open={openId === m.id}
                  reduced={reduced}
                  cookHref={cookHref(m.id)}
                  swiped={swiped?.id === m.id ? swiped.side : null}
                  onSwiped={(side) => setSwiped(side && { id: m.id, side })}
                  onToggle={(el) => toggle(m.id, el)}
                  onDone={() => {
                    refocus.current = queue[i + 1]?.id ?? queue[i - 1]?.id ?? -1;
                    run([[m.id, { ...live(m.id), status: "done" }]], `Marked ${PERIOD_LABEL[m.period].toLowerCase()} done`, () => actions.done(m.id), () => actions.undo(m.id));
                    openCooked(m);
                  }}
                  onSkip={() => {
                    refocus.current = queue[i + 1]?.id ?? queue[i - 1]?.id ?? -1;
                    run([[m.id, { ...live(m.id), status: "skipped" }]], `Skipped ${PERIOD_LABEL[m.period].toLowerCase()}`, () => actions.skip(m.id), () => actions.undo(m.id));
                  }}
                  onSwap={() => setSwapFor(m)}
                  // A card just swapped keeps the old recipe's id until the page refreshes, so it waits.
                  onScale={actions.scale && !live(m.id)?.swap ? (factor) => void scale(m, factor) : undefined}
                  scaling={scaling !== null}
                />
              </Fragment>
            ))}
          </div>
        }
      >
        {list}
      </WeekTabs>

      {swapMeal && (
        <SwapSheet
          meal={swapMeal}
          onClose={() => setSwapFor(null)}
          onPick={(o) => swapWith(swapNow.current ?? swapMeal, o)}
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
          className="wheel-fade pointer-events-auto flex max-w-full items-center gap-3 rounded-toast bg-ink py-1 pr-1 pl-5 text-white shadow-[0_8px_32px_rgba(0,0,0,0.16)]"
        >
          <span className="truncate text-[15px] leading-5">{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={onUndo}
              data-toast-undo
              className="h-11 shrink-0 rounded-btn px-4 text-[15px] font-medium text-white hover:bg-white/15 focus-visible:outline-white"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
