"use client";

import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Plus } from "lucide-react";
import { clsx } from "clsx";
import { logCook, undoLastCook } from "@/lib/actions";
import {
  MEAL_PERIODS,
  periodNow,
  sinceLabel,
  type MealPeriod,
} from "@/lib/meal-periods";
import type { RecipeWithCover } from "@/lib/queries";
import { AddRecipeButton } from "./add-recipe-button";

type Props = {
  recipes: RecipeWithCover[];
  ingredientNames: Record<number, string[]>;
};

/* The clock, as an external store: re-read every minute so the heading flips
   from Breakfast to Lunch without a reload, and absent on the server so the
   first paint never disagrees with the viewer's own time zone. */
function subscribeMinute(callback: () => void) {
  const id = setInterval(callback, 60_000);
  return () => clearInterval(id);
}
const clockSnapshot = () => {
  const { period, heading } = periodNow();
  return `${period}|${heading}`;
};
const serverClock = () => null;

export function TodayView({ recipes, ingredientNames }: Props) {
  const clock = useSyncExternalStore(subscribeMinute, clockSnapshot, serverClock);
  const [period, heading] = (clock?.split("|") ?? [null, null]) as [
    MealPeriod | null,
    string | null,
  ];

  return (
    <div className="mx-auto max-w-md">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-[34px] leading-10 font-bold tracking-[-0.03em]">
          {heading ?? " "}
        </h1>
        <AddRecipeButton />
      </header>

      {period && (
        <>
          <Deck
            key={period}
            recipes={recipes.filter((r) => r.mealPeriod === period)}
            ingredientNames={ingredientNames}
            heading={heading ?? ""}
          />
          <Rotation recipes={recipes} current={period} />
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ deck --- */

/**
 * Every card for this meal, stacked. Swipe the top one sideways (or flick it)
 * and it goes to the back; tap it to open the recipe. Most-made first, so the
 * deck opens on what you actually eat.
 *
 * Motion, in order of what your finger feels:
 * - the top card follows the drag and tilts from below, like a card held at
 *   the bottom edge (capped at ±8°);
 * - the cards behind ease forward in step with the drag, so the next one is
 *   already arriving before you let go;
 * - a flick counts as much as a long drag (velocity, not just distance), and
 *   the card leaves at the speed it was thrown;
 * - the next card rises out of its peek position, never from off-screen;
 * - with one card there's nowhere to go, so the drag meets rising resistance.
 */
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const PEEK_X = 10; // px each card behind sits to the right
const PEEK_SCALE_Y = 0.0715; // how much shorter each card behind is (311, 287 of ~335)
const PEEK_OPACITY = [1, 0.55, 0.3, 0];
const DISTANCE_TO_COMMIT = 90; // px
const FLICK_VELOCITY = 0.11; // px/ms
const MAX_TILT = 8; // deg

/** Where a card sits at a (fractional) depth in the stack. */
function depthStyle(depth: number) {
  const d = Math.max(0, depth);
  const lo = Math.min(Math.floor(d), 3);
  const hi = Math.min(lo + 1, 3);
  const opacity = PEEK_OPACITY[lo] + (PEEK_OPACITY[hi] - PEEK_OPACITY[lo]) * (d - lo);
  return {
    transform: `translateX(${PEEK_X * d}px) scaleY(${1 - PEEK_SCALE_Y * d})`,
    opacity,
  };
}

function subscribeReducedMotion(callback: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
const reducedMotionSnapshot = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Deck({
  recipes,
  ingredientNames,
  heading,
}: {
  recipes: RecipeWithCover[];
  ingredientNames: Record<number, string[]>;
  heading: string;
}) {
  const router = useRouter();
  const reduceMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);

  // Swiped order, kept as ids. A recipe added since (or one dropped) is
  // reconciled on read rather than resetting where you were in the deck.
  const [order, setOrder] = useState<number[]>([]);
  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const cards = useMemo(() => {
    const known = order.filter((id) => byId.has(id));
    const fresh = [...recipes]
      .filter((r) => !known.includes(r.id))
      .sort((a, b) => b.cookCount - a.cookCount)
      .map((r) => r.id);
    return [...known, ...fresh].map((id) => byId.get(id)!);
  }, [order, recipes, byId]);

  const [swipes, setSwipes] = useState(0);
  const [dx, setDx] = useState(0);
  const [phase, setPhase] = useState<"rest" | "drag" | "settle" | "exit">("rest");
  const [exit, setExit] = useState({ ms: 240, fade: false });
  // The card that just moved up, under reduced motion, so it can fade up
  // rather than appear.
  const [promotedId, setPromotedId] = useState<number | null>(null);
  const drag = useRef<{
    startX: number;
    moved: boolean;
    samples: { x: number; t: number }[];
  } | null>(null);

  if (!cards.length) {
    return (
      <div className="flex h-[300px] flex-col items-center justify-center gap-3 rounded-[26px] border-[1.5px] border-dashed border-rule bg-card px-8 text-center">
        <p className="text-lg font-bold">Nothing for {heading.toLowerCase()} yet</p>
        <p className="text-sm text-muted">
          Open a recipe in your library and tag it for this meal.
        </p>
        <Link href="/library" className="btn mt-1">
          Go to library
        </Link>
      </div>
    );
  }

  const canAdvance = cards.length > 1;

  const commit = (direction: 1 | -1, velocity: number) => {
    let ms = 0;
    if (reduceMotion) {
      // No fly-out: the card fades where it is and the next one fades up.
      ms = 150;
      setExit({ ms, fade: true });
      setDx(0);
    } else {
      const target = direction * 480;
      const remaining = Math.abs(target - dx);
      ms =
        Math.abs(velocity) > FLICK_VELOCITY
          ? Math.min(280, Math.max(140, remaining / Math.abs(velocity)))
          : 240;
      setExit({ ms, fade: true });
      setDx(target);
    }
    setPhase("exit");
    setTimeout(() => {
      setOrder(() => {
        const ids = cards.map((c) => c.id);
        return [...ids.slice(1), ids[0]];
      });
      // With motion, the next card has already slid all the way forward during
      // the exit (the stack follows `dx`), so it simply stays put. Only the
      // reduced-motion path, which never moves the stack, needs a fade-up.
      if (reduceMotion) setPromotedId(cards[1].id);
      setSwipes((n) => n + 1);
      setDx(0);
      setPhase("rest");
    }, ms);
  };

  const release = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      setPhase("rest");
      setDx(0);
      router.push(`/recipes/${cards[0].id}`);
      return;
    }
    // Velocity over the last ~80ms of the drag, so a flick at the end counts.
    const now = performance.now();
    const recent = d.samples.filter((p) => now - p.t < 80);
    const first = recent[0] ?? d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const velocity = first && last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;

    if (
      canAdvance &&
      (Math.abs(dx) > DISTANCE_TO_COMMIT || Math.abs(velocity) > FLICK_VELOCITY)
    ) {
      commit((Math.sign(velocity) || Math.sign(dx) || 1) as 1 | -1, velocity);
    } else {
      setPhase("settle");
      setDx(0);
    }
  };

  // How far the drag has pulled the stack forward, 0 → 1.
  const progress = canAdvance && !reduceMotion ? Math.min(Math.abs(dx) / 120, 1) : 0;
  const top = cards[0];
  const position = swipes % cards.length;
  const tilt = reduceMotion ? 0 : Math.max(-MAX_TILT, Math.min(MAX_TILT, dx / 28));
  const following = phase === "drag";

  const topTransition = following
    ? "none"
    : phase === "exit"
      ? `transform ${exit.ms}ms ${EASE_OUT}, opacity ${exit.ms * 0.6}ms linear ${exit.ms * 0.4}ms`
      : `transform ${canAdvance ? 300 : 400}ms ${EASE_OUT}`;

  return (
    <section aria-label={`${heading} ideas`}>
      <div className="relative pr-4">
        {/* The next two cards, peeking out to the right, real cards so the
            one that comes forward is already itself. Furthest first. */}
        {cards
          .slice(1, 3)
          .map((card, i) => ({ card, depth: i + 1 }))
          .reverse()
          .map(({ card, depth }) => {
            // At rest a card behind is just its photo, edge to edge, as in the
            // design. It becomes the real card as it comes forward, so the one
            // that arrives is already itself.
            const behind = Math.min(1, Math.max(0, depth - progress));
            const transition = following
              ? "none"
              : `transform 260ms ${EASE_OUT}, opacity 260ms ${EASE_OUT}, border-color 260ms ${EASE_OUT}`;
            const image = card.coverPhotoUrl ?? card.imageUrl;
            return (
              <div
                key={card.id}
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-4 left-0 overflow-hidden rounded-[26px] border-[1.5px] bg-white"
                style={{
                  ...depthStyle(depth - progress),
                  borderColor: `rgba(233, 228, 218, ${1 - behind})`,
                  transition,
                }}
              >
                <CardFace recipe={card} pills={ingredientNames[card.id] ?? []} />
                <div
                  className="absolute inset-0 bg-placeholder bg-cover bg-center"
                  style={{
                    backgroundImage: image ? `url(${JSON.stringify(image)})` : undefined,
                    opacity: behind,
                    transition: following ? "none" : `opacity 260ms ${EASE_OUT}`,
                  }}
                />
              </div>
            );
          })}

        <div
          key={top.id}
          role="link"
          tabIndex={0}
          aria-label={`${top.title}. Swipe for another.`}
          onAnimationEnd={() => setPromotedId(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") router.push(`/recipes/${top.id}`);
            if (canAdvance && e.key === "ArrowRight") commit(1, 0);
            if (canAdvance && e.key === "ArrowLeft") commit(-1, 0);
          }}
          onPointerDown={(e) => {
            // One finger drives it; a second touch mid-drag is ignored.
            if (drag.current || phase === "exit") return;
            drag.current = {
              startX: e.clientX,
              moved: false,
              samples: [{ x: e.clientX, t: performance.now() }],
            };
            setPromotedId(null);
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const raw = e.clientX - d.startX;
            if (!d.moved && Math.abs(raw) > 6) {
              d.moved = true;
              setPhase("drag");
            }
            if (!d.moved) return;
            d.samples.push({ x: e.clientX, t: performance.now() });
            if (d.samples.length > 8) d.samples.shift();
            // Nowhere to go with one card: give a little, then resist.
            setDx(
              canAdvance ? raw : Math.sign(raw) * 40 * (1 - Math.exp(-Math.abs(raw) / 120)),
            );
          }}
          onPointerUp={release}
          onPointerCancel={() => {
            drag.current = null;
            setPhase("settle");
            setDx(0);
          }}
          className={clsx(
            "relative z-10 cursor-pointer touch-pan-y overflow-hidden rounded-[26px] border-[1.5px] border-rule bg-white shadow-[0_10px_28px_rgba(28,27,25,0.08)] select-none",
            promotedId === top.id && "deck-fade-in",
          )}
          style={{
            transform: `translateX(${dx}px) rotate(${tilt}deg)`,
            transformOrigin: "50% 110%",
            opacity: phase === "exit" && exit.fade ? 0 : 1,
            transition: topTransition,
          }}
        >
          <CardFace recipe={top} pills={ingredientNames[top.id] ?? []} />
        </div>
      </div>

      {cards.length > 1 && (
        <div className="mt-2.5 flex justify-center gap-1.5" aria-hidden>
          {cards.length <= 8 ? (
            cards.map((card, i) => (
              <span
                key={card.id}
                className={clsx(
                  "h-2 rounded-full transition-[width,background-color] duration-200",
                  i === position ? "w-[22px] bg-ink" : "w-2 bg-[#e2ddd3]",
                )}
              />
            ))
          ) : (
            <span className="text-xs font-semibold text-muted tabular-nums">
              {position + 1} / {cards.length}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function CardFace({ recipe, pills }: { recipe: RecipeWithCover; pills: string[] }) {
  const image = recipe.coverPhotoUrl ?? recipe.imageUrl;
  const since = sinceLabel(recipe.lastCookedAt);
  const meta = [
    recipe.calories != null ? `${Math.round(recipe.calories)} kcal` : null,
    since ? `last time: ${since}` : null,
  ].filter(Boolean);

  return (
    <>
      <div className="relative h-[200px] bg-placeholder">
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" draggable={false} className="h-full w-full object-cover" />
        )}
        {recipe.cookCount > 0 && (
          <span className="absolute top-3.5 left-3.5 rounded-full bg-ink/82 px-[11px] py-1.5 text-[13px] leading-4 font-bold text-white">
            {recipe.cookCount}× made
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-[18px]">
        <h2 className="text-2xl leading-7 font-bold tracking-[-0.02em]">{recipe.title}</h2>
        {pills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {pills.map((pill, i) => (
              <span key={i} className="contents">
                {i > 0 && <span className="text-[15px] font-semibold text-[#a8a39a]">+</span>}
                <span className="max-w-[9rem] truncate rounded-full bg-pill px-3 py-[7px] text-sm leading-4 font-semibold text-[#3a3732]">
                  {pill}
                </span>
              </span>
            ))}
          </div>
        )}
        {meta.length > 0 && (
          <p className="text-sm leading-[18px] font-medium text-[#555]">{meta.join(" · ")}</p>
        )}
      </div>
    </>
  );
}

/* -------------------------------------------------------------- rotation --- */

/** The other meals' formulas, a tab away — snacks always among them. */
function Rotation({ recipes, current }: { recipes: RecipeWithCover[]; current: MealPeriod }) {
  const first: MealPeriod = current === "breakfast" ? "main" : "snack";
  const [tab, setTab] = useState<MealPeriod>(first);
  // The tab that opens selected comes first, then the rest in their usual order.
  const tabs = [
    ...MEAL_PERIODS.filter((p) => p.key === first),
    ...MEAL_PERIODS.filter((p) => p.key !== first),
  ];
  const rows = recipes
    .filter((r) => r.mealPeriod === tab)
    .sort((a, b) => b.cookCount - a.cookCount);

  return (
    <section aria-label="Your rotation" className="mt-[30px]">
      <div role="tablist" className="-mx-5 mb-3 flex gap-2 overflow-x-auto px-5">
        {tabs.map(({ key, label }) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={clsx("chip", tab === key && "chip-on")}
          >
            {label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-[18px] bg-card px-4 py-6 text-center text-sm text-muted">
          Nothing tagged {MEAL_PERIODS.find((p) => p.key === tab)?.label.toLowerCase()} yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((recipe) => (
            <RotationRow key={recipe.id} recipe={recipe} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RotationRow({ recipe }: { recipe: RecipeWithCover }) {
  const image = recipe.coverPhotoUrl ?? recipe.imageUrl;
  const madeToday = sinceLabel(recipe.lastCookedAt) === "today";
  const [pending, startTransition] = useTransition();
  const meta = [
    recipe.calories != null ? `${Math.round(recipe.calories)} kcal` : null,
    recipe.cookCount > 0 ? `${recipe.cookCount}×` : null,
  ].filter(Boolean);

  return (
    <li className="flex items-center gap-3 rounded-[18px] bg-card p-2.5">
      <Link href={`/recipes/${recipe.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-placeholder">
          {image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-base leading-5 font-bold">{recipe.title}</p>
          {meta.length > 0 && (
            <p className="text-[13px] leading-4 font-medium text-[#555]">{meta.join(" · ")}</p>
          )}
        </div>
      </Link>
      <button
        onClick={() =>
          startTransition(() => (madeToday ? undoLastCook(recipe.id) : logCook(recipe.id)))
        }
        disabled={pending}
        aria-label={madeToday ? `Undo made ${recipe.title} today` : `Made ${recipe.title} today`}
        className={clsx(
          "flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors",
          madeToday ? "bg-ink text-white" : "border-[1.5px] border-[#ddd8ce] bg-white text-[#555]",
          pending && "opacity-50",
        )}
      >
        {madeToday ? <Check size={16} strokeWidth={3} /> : <Plus size={16} strokeWidth={2.4} />}
      </button>
    </li>
  );
}
