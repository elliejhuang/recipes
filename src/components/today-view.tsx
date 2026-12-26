"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import { Check, ChevronDown, Plus } from "lucide-react";
import { periodNow, type MealPeriod } from "@/lib/meal-periods";
import { primeWheelSound, wheelClick } from "@/lib/wheel-sound";
import type { RecipeWithCover } from "@/lib/queries";
import { PERIOD_COLOR } from "@/lib/plan/types";
import { FigPhoto, FigSlice } from "./fig";
import { plateFor } from "@/lib/plates";
import { Plate } from "./plate";
import { RecipeImage } from "./recipe-image";
import { RecipeSheet } from "./recipe-sheet";
import { FoodIcon } from "./food-icons";

/* The clock, as an external store: re-read every minute so Today flips from
   breakfast to lunch without a reload, and absent on the server so the first
   paint never disagrees with the viewer's own time zone. */
function subscribeMinute(callback: () => void) {
  const id = setInterval(callback, 60_000);
  return () => clearInterval(id);
}
const clockSnapshot = () => periodNow().heading.toLowerCase() as MealWord;
const serverClock = () => null;

function subscribeReducedMotion(callback: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
const reducedMotionSnapshot = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What the heading can say. Lunch and dinner share one pool of recipes. */
// Feedback r5: the menu words are lowercase in the text itself, like the word in the heading.
type MealWord = "breakfast" | "lunch" | "dinner" | "snack";
const MEAL_WORDS: { key: MealWord; period: MealPeriod; menu: string; inline: string; wheel: string }[] = [
  { key: "breakfast", period: "breakfast", menu: "breakfast", inline: "breakfast", wheel: "Breakfast" },
  { key: "lunch", period: "main", menu: "lunch", inline: "lunch", wheel: "Lunch" },
  { key: "dinner", period: "main", menu: "dinner", inline: "dinner", wheel: "Dinner" },
  { key: "snack", period: "snack", menu: "snacks", inline: "a snack", wheel: "Snacks" },
];

/**
 * Recipes: "What's for dinner?" with the meal as the control, and one dial of
 * dishes beneath it. It opens on whatever the clock says is next.
 */
export function TodayView({ recipes }: { recipes: RecipeWithCover[] }) {
  const clockWord = useSyncExternalStore(subscribeMinute, clockSnapshot, serverClock);
  const [chosen, setChosen] = useState<MealWord | null>(null);
  const word = chosen ?? clockWord;
  const meal = MEAL_WORDS.find((m) => m.key === word);
  const [openId, setOpenId] = useState<number | null>(null);
  const openRecipe = recipes.find((r) => r.id === openId);

  return (
    <div data-fits className="mx-auto flex min-h-[calc(100dvh-env(safe-area-inset-top)-1.25rem-var(--page-bottom))] max-w-md flex-col items-center sm:min-h-[calc(100dvh-2rem-var(--page-bottom))]">
      {/* Feedback r1: one h1, "Recipes for [dinner]": no question mark, and no separate "Recipes" title in the corner. */}
      <h1 className="flex min-h-9 flex-wrap items-center justify-center gap-x-[0.3em] text-center text-[28px] leading-9 font-medium tracking-[-0.02em]">
        <span>Recipes for</span>
        {meal && <MealPicker value={meal.key} onChange={setChosen} />}
      </h1>

      {meal && (
        <MealWheel
          key={meal.period}
          recipes={recipes.filter((r) => r.mealPeriods.includes(meal.period))}
          label={meal.wheel}
          onOpen={(id) => setOpenId(id)}
        />
      )}

      {/* Feedback r1: a recipe opens as a tall sheet over this view, tinted like the meal cards. */}
      {/* Feedback r5: the sheet gets what the wheel already knows, so it slides up with photo, name and tags in place. */}
      {openRecipe && meal && (
        <RecipeSheet key={openRecipe.id} recipe={openRecipe} photo={() => document.getElementById(`wheel-${openRecipe.id}`)} color={PERIOD_COLOR[meal.key]} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}

/** The meal word, as a button that opens a small menu of the four meals. */
function MealPicker({ value, onChange }: { value: MealWord; onChange: (w: MealWord) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = MEAL_WORDS.find((m) => m.key === value)!;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !trigger.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <span className="relative inline-block">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        // Feedback r1: a flat pale pill, no border, outline or shadow.
        className="inline-flex items-center gap-1 rounded-xl border-0 bg-blush py-0.5 pr-2 pl-2.5 text-ink shadow-none outline-none hover:bg-blush-deep focus-visible:ring-2 focus-visible:ring-ink"
      >
        {current.inline}
        <ChevronDown aria-hidden className={clsx("size-5 text-fig transition-transform duration-150", open && "rotate-180")} strokeWidth={2.25} />
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label="Meal"
          onKeyDown={(e) => {
            const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
            const at = items.indexOf(document.activeElement as HTMLElement);
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              items[(at + 1) % items.length]?.focus();
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              items[(at - 1 + items.length) % items.length]?.focus();
            } else if (e.key === "Tab") {
              setOpen(false);
            }
          }}
          className="absolute top-full left-1/2 z-20 mt-2 w-44 -translate-x-1/2 rounded-2xl border-0 bg-blush p-1.5 text-left text-[16px] leading-6 font-medium tracking-normal shadow-none" /* Feedback r1: lemon menu, no border */
        >
          {MEAL_WORDS.map((m) => (
            <button
              key={m.key}
              type="button"
              role="menuitemradio"
              aria-checked={m.key === value}
              onClick={() => {
                onChange(m.key);
                close();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-ink hover:bg-black/[0.06] focus-visible:bg-black/[0.06] focus-visible:outline-none"
            >
              <FoodIcon name={m.key} size={24} className="shrink-0" />
              {m.menu}
              {m.key === value && <Check aria-hidden className="ml-auto size-4 text-fig" strokeWidth={2.5} />}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/* ---------------------------------------------------------------- haptic --- */

/**
 * One light tick, like the detents on the iPhone's alarm picker.
 *
 * Android's browsers have the Vibration API. iPhone Safari doesn't, but since
 * iOS 18 flipping a native switch control plays the system's selection tick,
 * so a hidden switch is flipped instead. Neither does anything on a computer.
 */
let hapticSwitch: HTMLLabelElement | null = null;
function tick() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    navigator.vibrate(8);
    return;
  }
  if (!hapticSwitch) {
    hapticSwitch = document.createElement("label");
    hapticSwitch.ariaHidden = "true";
    hapticSwitch.style.cssText = "position:fixed;opacity:0;pointer-events:none;left:-99px;";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    hapticSwitch.append(input);
    document.body.append(hapticSwitch);
  }
  hapticSwitch.click();
}

/* ----------------------------------------------------------------- wheel --- */

/**
 * Feedback r1b: the "Orbit". Recipe photos ride a huge circle whose centre is below the screen, so the
 * top of the arc sweeps across the middle of the viewport. The pick sits centred and largest;
 * neighbours are smaller, lower and fainter along the arc, the outer ones peeking off the edges.
 * The first stop is a "+" tile that adds a recipe.
 *
 * Motion (Apple fluid-interface rules, as the old dial): a finger drags 1:1; on release the
 * flick's speed projects where it would coast and the nearest item is the target; a spring
 * (carrying the finger's speed) settles there; it can be caught mid-glide. Driven per frame
 * so the click sounds keep coming. Spin glides to a random recipe. Reduced motion jumps.
 */
const STAGE_H = 300; // px, height of the orbit area
const PICK = 212; // px, the selected plate: the photo on it is three quarters of that
const RADIUS = 520; // px, the big circle
const STEP_ANGLE = 0.26; // rad between neighbours
const PX_PER_ITEM = 150; // px of drag per item
const TOP = 114; // px from the stage top to the pick's centre
const DRAG_THRESHOLD = 6;
const DECELERATION = 0.995;
const FLICK_SPRING = { damping: 0.8, response: 0.4 };
const TAP_SPRING = { damping: 1, response: 0.35 };

/** Where a flick at `velocity` (items/s) would coast to (Apple's scroll projection). */
function project(velocity: number) {
  return ((velocity / 1000) * DECELERATION) / (1 - DECELERATION);
}

/** The time, for gestures and glides: only ever read in handlers, never in render. */
const now = () => performance.now();
const randomInt = (max: number) => Math.floor(Math.random() * max);

function MealWheel({ recipes, label, onOpen }: { recipes: RecipeWithCover[]; label: string; onOpen: (id: number) => void }) {
  const reduceMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);
  const n = recipes.length;
  const last = n; // item 0 is the "+" tile; items 1..n are recipes

  const [pos, setPos] = useState(1);
  const live = useRef({ pos: 1, velocity: 0, index: 1 });
  const caught = useRef(false);
  const slice = useRef<HTMLSpanElement>(null);
  const frame = useRef<number | null>(null);
  const drag = useRef<{ startX: number; startY: number; lastX: number; moved: boolean; samples: { p: number; t: number }[] } | null>(null);

  useEffect(() => () => void (frame.current && cancelAnimationFrame(frame.current)), []);

  if (!n) {
    return (
      <div className="my-auto flex h-[300px] flex-col items-center justify-center gap-3 rounded-[26px] border-[1.5px] border-dashed border-rule bg-card px-8 text-center">
        <p className="text-[17px] leading-6 font-medium">Nothing for {label.toLowerCase()} yet</p>
        <p className="text-sm text-muted">Tag a recipe for this meal.</p>
        <Link href="/recipes/new" className="btn mt-1">
          New recipe
        </Link>
      </div>
    );
  }

  const clampPos = (p: number) => Math.max(0, Math.min(last, p));

  const turnTo = (p: number) => {
    p = clampPos(p);
    live.current.pos = p;
    const i = Math.round(p);
    if (i !== live.current.index) {
      live.current.index = i;
      tick();
      wheelClick(live.current.velocity);
    }
    setPos(p);
  };

  const stopGlide = () => {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = null;
    live.current.velocity = 0;
  };

  /** Spring to the item nearest `target`, from where it is and how fast it's moving (items/s). */
  const settleTo = (target: number, { velocity = live.current.velocity, spring = TAP_SPRING } = {}) => {
    if (frame.current) cancelAnimationFrame(frame.current);
    const to = clampPos(Math.round(target));
    if (reduceMotion) {
      live.current.velocity = 0;
      return turnTo(to);
    }
    const stiffness = ((2 * Math.PI) / spring.response) ** 2;
    const friction = (4 * Math.PI * spring.damping) / spring.response;
    let x = live.current.pos;
    let v = velocity;
    let prev = now();
    const run = (time: number) => {
      let dt = Math.min(0.064, (time - prev) / 1000);
      prev = time;
      while (dt > 0) {
        const h = Math.min(dt, 1 / 240);
        v += (-stiffness * (x - to) - friction * v) * h;
        x += v * h;
        dt -= h;
      }
      const done = Math.abs(x - to) < 0.002 && Math.abs(v) < 0.02;
      live.current.velocity = done ? 0 : v;
      turnTo(done ? to : x);
      frame.current = done ? null : requestAnimationFrame(run);
    };
    frame.current = requestAnimationFrame(run);
  };

  /** Spin: an ease-out glide to a random recipe (never the + tile, never the current pick). */
  const spin = () => {
    primeWheelSound();
    const choices = Array.from({ length: n }, (_, k) => k + 1).filter((k) => k !== live.current.index);
    const to = choices.length ? choices[randomInt(choices.length)] : live.current.index;
    if (frame.current) cancelAnimationFrame(frame.current);
    if (reduceMotion) {
      return turnTo(to);
    }
    const from = live.current.pos;
    const t0 = now();
    const dur = 1100;
    slice.current?.animate({ transform: ["none", `rotate(${to > from ? -720 : 720}deg)`] }, { duration: dur, easing: "cubic-bezier(0.22, 0.61, 0.36, 1)" });
    const run = (time: number) => {
      const k = Math.min(1, (time - t0) / dur);
      live.current.velocity = (3 * (1 - k) ** 2 * (to - from) * 1000) / dur;
      turnTo(from + (to - from) * (1 - (1 - k) ** 3));
      frame.current = k < 1 ? requestAnimationFrame(run) : null;
    };
    frame.current = requestAnimationFrame(run);
  };

  const release = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      if (caught.current) settleTo(live.current.pos);
      return;
    }
    const at = now();
    const recent = d.samples.filter((s) => at - s.t < 100);
    // Held still before letting go: nothing recent, so no throw.
    const [first, end] = [recent[0], recent[recent.length - 1]];
    const velocity = first && end.t > first.t ? ((end.p - first.p) / (end.t - first.t)) * 1000 : 0; // items/s
    const throwBy = Math.max(-6, Math.min(6, project(velocity)));
    settleTo(live.current.pos + throwBy, { velocity, spring: FLICK_SPRING });
  };

  const index = Math.round(pos);
  const current = index >= 1 ? recipes[index - 1] : null;

  const slot = (i: number) => {
    const d = i - pos;
    const a = d * STEP_ANGLE;
    const size = PICK * Math.max(0.34, 1 - 0.425 * Math.abs(d));
    return {
      size,
      x: RADIUS * Math.sin(a),
      y: TOP + RADIUS * (1 - Math.cos(a)),
      opacity: Math.max(0.35, 1 - 0.22 * Math.abs(d)),
    };
  };

  const tile = (i: number, content: React.ReactNode, props: { id: string; title: string }) => {
    const { size, x, y, opacity } = slot(i);
    const atTop = i === index;
    return (
      <div
        key={props.id}
        id={props.id}
        role="option"
        aria-selected={atTop}
        aria-label={props.title}
        tabIndex={-1}
        onClick={() => !atTop && settleTo(i)}
        className="absolute top-0 left-1/2 cursor-pointer overflow-hidden rounded-full bg-placeholder shadow-[0_0_0_3px_white,0_8px_24px_rgba(34,34,34,0.12)]"
        style={{ width: size, height: size, opacity, zIndex: 100 - Math.round(Math.abs(i - pos) * 10), transform: `translate(calc(-50% + ${x}px), ${y - size / 2}px)` }}
      >
        {content}
      </div>
    );
  };

  return (
    <section aria-label={`${label} wheel`} className="my-auto flex flex-col items-center">
      <div
        role="listbox"
        tabIndex={0}
        aria-label={`${label}. Use the arrow keys to turn the orbit.`}
        aria-activedescendant={current ? `wheel-${current.id}` : "wheel-add"}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            settleTo(live.current.pos + 1);
          }
          if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            settleTo(live.current.pos - 1);
          }
          if (e.key === "Enter" && current) onOpen(current.id);
        }}
        onPointerDown={(e) => {
          primeWheelSound();
          if (drag.current || e.button !== 0) return;
          // A finger on a moving wheel stops it. That touch is a catch, not a tap on whatever is under it.
          caught.current = Math.abs(live.current.velocity) > 0.5;
          if (caught.current) stopGlide();
          drag.current = { startX: e.clientX, startY: e.clientY, lastX: e.clientX, moved: false, samples: [{ p: live.current.pos, t: now() }] };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved) {
            if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
            d.moved = true;
            stopGlide();
            // Only now take the pointer, so a plain tap still lands on what was under it.
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          const next = clampPos(live.current.pos - (e.clientX - d.lastX) / PX_PER_ITEM);
          d.lastX = e.clientX;
          d.samples.push({ p: next, t: now() });
          if (d.samples.length > 10) d.samples.shift();
          turnTo(next);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onClickCapture={(e) => {
          if (!caught.current || e.detail === 0) return;
          caught.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        onDragStart={(e) => e.preventDefault()}
        className="relative isolate w-screen max-w-md cursor-grab touch-pan-y overflow-hidden select-none active:cursor-grabbing"
        style={{ height: STAGE_H }}
      >
        {tile(
          0,
          <Link
            href="/recipes/new"
            aria-label="Add recipe"
            onClick={(e) => {
              if (index !== 0) {
                e.preventDefault();
                settleTo(0);
              }
            }}
            className="relative flex h-full w-full items-center justify-center text-white"
          >
            <FigSlice className="absolute inset-0 size-full" />
            <Plus aria-hidden strokeWidth={2.6} className="relative" style={{ width: "30%", height: "30%" }} />
          </Link>,
          { id: "wheel-add", title: "Add recipe" },
        )}

        {recipes.map((recipe, k) => {
          const i = k + 1;
          const { size } = slot(i);
          const image = recipe.coverPhotoUrl ?? recipe.imageUrl;
          const atTop = i === index;
          return tile(
            i,
            <>
              <Plate name={plateFor(recipe)}>
                {image ? (
                  <RecipeImage
                    src={image}
                    sizes={`${Math.round(size * 0.9)}px`}
                    draggable={false}
                    crop={{ x: recipe.photoFocusX, y: recipe.photoFocusY, zoom: recipe.photoZoom }}
                  />
                ) : (
                  <FigPhoto />
                )}
              </Plate>
              {atTop && (
                <Link
                  href={`/recipes/${recipe.id}`}
                  // Feedback r1: opens the sheet; the href still works for a new tab or a cold load.
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    onOpen(recipe.id);
                  }}
                  aria-label={`Open ${recipe.title}`}
                  draggable={false}
                  className="absolute inset-0 rounded-full"
                />
              )}
            </>,
            { id: `wheel-${recipe.id}`, title: recipe.title },
          );
        })}
      </div>

      {/* Under the pick: its name and calories, and Spin. */}
      <div className="flex min-h-[110px] w-full max-w-md flex-col items-center gap-1 px-6 text-center">
        <span key={current?.id ?? "add"} className="wheel-fade flex max-w-full flex-col items-center gap-1">
          <span className="line-clamp-2 max-w-full text-[24px] leading-7 font-medium tracking-[-0.01em] text-balance [overflow-wrap:anywhere]">{current ? current.title : "Add a recipe"}</span>
          <span className="min-h-4 text-[13px] leading-4 font-medium text-secondary tabular-nums">
            {current?.calories != null ? `${Math.round(current.calories)} kcal` : ""}
          </span>
        </span>
        <button
          type="button"
          onClick={spin}
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-2xl bg-fig pr-5 pl-4 text-[16px] font-medium text-white hover:opacity-90 focus-visible:outline-ink"
        >
          {/* A slice of fig that goes round with the wheel. */}
          <span ref={slice} className="size-6">
            <FigSlice className="size-full" />
          </span>
          Spin
        </button>
      </div>
    </section>
  );
}
