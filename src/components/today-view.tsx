"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { periodNow, type MealPeriod } from "@/lib/meal-periods";
import { primeWheelSound, wheelClick, wheelLand } from "@/lib/wheel-sound";
import type { RecipeWithCover } from "@/lib/queries";
import { RecipeImage } from "./recipe-image";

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
type MealWord = "breakfast" | "lunch" | "dinner" | "snack";
const MEAL_WORDS: { key: MealWord; period: MealPeriod; menu: string; inline: string; wheel: string }[] = [
  { key: "breakfast", period: "breakfast", menu: "Breakfast", inline: "breakfast", wheel: "Breakfast" },
  { key: "lunch", period: "main", menu: "Lunch", inline: "lunch", wheel: "Lunch" },
  { key: "dinner", period: "main", menu: "Dinner", inline: "dinner", wheel: "Dinner" },
  { key: "snack", period: "snack", menu: "Snacks", inline: "a snack", wheel: "Snacks" },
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

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-env(safe-area-inset-top)-1.25rem-8rem)] max-w-md flex-col items-center sm:min-h-[calc(100dvh-2rem-8rem)]">
      <h2 className="flex min-h-9 flex-wrap items-center justify-center gap-x-[0.3em] text-center text-[28px] leading-9 font-medium tracking-[-0.02em]">
        <span>What&apos;s for</span>
        {meal && <MealPicker value={meal.key} onChange={setChosen} />}
      </h2>

      {meal && (
        <MealWheel
          key={meal.period}
          recipes={recipes.filter((r) => r.mealPeriods.includes(meal.period))}
          label={meal.wheel}
        />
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
        className="inline-flex items-center gap-1 rounded-xl bg-lemon py-0.5 pr-2 pl-2.5 text-ink hover:bg-[#e6e1a8]"
      >
        {current.inline}?
        <ChevronDown aria-hidden className={clsx("size-5 text-grape transition-transform duration-150", open && "rotate-180")} strokeWidth={2.25} />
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
          className="absolute top-full left-1/2 z-20 mt-2 w-44 -translate-x-1/2 rounded-2xl border border-rule bg-white p-1.5 text-left text-[16px] leading-6 font-medium tracking-normal shadow-[0_8px_28px_rgba(34,34,34,0.12)]"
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
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-ink hover:bg-lemon focus-visible:bg-lemon focus-visible:outline-none"
            >
              {m.menu}
              {m.key === value && <Check aria-hidden className="size-4 text-grape" strokeWidth={2.5} />}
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
 * The dishes for this part of the day, set around a dial. Spin it — drag
 * around the ring, or flick it — and whichever dish comes to rest under the
 * marker at the top is the one named in the middle. Each dish that passes the
 * marker ticks, on a phone, like a detent. Tap the middle to open it; tap any
 * photo on the ring to turn it to the top.
 *
 * The dial is flat and stays upright: photos travel the circle but never
 * tilt, so every face stays readable mid-spin.
 *
 * The motion follows Apple's fluid-interface rules:
 * - while a finger is down the dial tracks it 1:1, from wherever it was grabbed;
 * - on release, the flick's speed projects where the dial *would* coast to
 *   (Apple's scroll-deceleration formula), and the dish nearest that point is
 *   the target — so a hard flick travels further, like throwing it;
 * - a spring carries the finger's exact speed into the glide, so there's no
 *   seam between dragging and coasting, and settles with a touch of overshoot
 *   (Apple's rotation spring: damping 0.8, response 0.4s). A tap or arrow key
 *   carried no momentum, so its spring is critically damped — no bounce;
 * - it can be caught mid-glide, and a new target picks up from the current
 *   speed rather than stopping dead.
 * Driven frame by frame, not by a CSS transition, so the ticks keep coming
 * as it glides.
 */
const SIZE = 330; // px, the whole dial
const RING = 112; // px from the centre to each photo's centre
const TRACK_PAD = 12; // px of table around the photos
const CENTRE_GAP = 16; // px between the photos and the middle
const DRAG_THRESHOLD = 6; // px before a press counts as a spin
// How quickly a flick coasts to a stop: Apple uses 0.998 for scrolling; a
// dial wants to come to rest sooner.
const DECELERATION = 0.995;
const FLICK_SPRING = { damping: 0.8, response: 0.4 };
const TAP_SPRING = { damping: 1, response: 0.35 };

/** Where a flick at `velocity` (deg/s) would coast to, from Apple's sample code. */
function project(velocity: number) {
  return ((velocity / 1000) * DECELERATION) / (1 - DECELERATION);
}

/** The pointer's angle around the centre: 0 at the top, clockwise, in degrees. */
function angleAt(el: HTMLElement, x: number, y: number) {
  const box = el.getBoundingClientRect();
  return (Math.atan2(x - (box.left + box.width / 2), -(y - (box.top + box.height / 2))) * 180) / Math.PI;
}

/** The same angle, brought into (-180, 180]. */
function wrap(deg: number) {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/** The time, for gestures and glides — only ever read in handlers, never in render. */
const now = () => performance.now();

function MealWheel({ recipes, label }: { recipes: RecipeWithCover[]; label: string }) {
  const router = useRouter();
  const reduceMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);
  const n = recipes.length;
  const step = 360 / Math.max(n, 1);
  const indexAt = (r: number) => (((Math.round(-r / step) % n) + n) % n);

  // How far the dial has turned, in degrees. Dish i sits at i·step + rotation,
  // so the one at the top is the one whose angle is nearest zero.
  const [rotation, setRotation] = useState(0);
  // The dial as it is on screen this frame — every new motion starts here.
  const live = useRef({ rotation: 0, velocity: 0, index: 0 });
  const frame = useRef<number | null>(null);
  // The dish the dial last came to rest on, so only a move to a new one chimes.
  const landed = useRef(0);
  const drag = useRef<{
    startX: number;
    startY: number;
    lastAngle: number;
    moved: boolean;
    samples: { r: number; t: number }[];
  } | null>(null);

  useEffect(() => () => void (frame.current && cancelAnimationFrame(frame.current)), []);

  if (!n) {
    return (
      <div className="my-auto flex h-[300px] flex-col items-center justify-center gap-3 rounded-[26px] border-[1.5px] border-dashed border-rule bg-card px-8 text-center">
        <p className="text-[17px] leading-6 font-medium">Nothing for {label.toLowerCase()} yet</p>
        <p className="text-sm text-muted">Tag a recipe for this meal and it&apos;ll show up here.</p>
        <Link href="/recipes/new" className="btn mt-1">
          New recipe
        </Link>
      </div>
    );
  }

  /** Move the dial, ticking whenever a different dish reaches the marker. */
  const turnTo = (r: number) => {
    live.current.rotation = r;
    const i = indexAt(r);
    if (i !== live.current.index) {
      live.current.index = i;
      tick();
      wheelClick(live.current.velocity);
    }
    setRotation(r);
  };

  const land = () => {
    if (live.current.index === landed.current) return;
    landed.current = live.current.index;
    wheelLand();
  };

  const stopGlide = () => {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = null;
    live.current.velocity = 0;
  };

  /**
   * Spring to the dish nearest `target`, starting from where the dial is and
   * how fast it's already turning (deg/s).
   */
  const settleTo = (
    target: number,
    { velocity = live.current.velocity, spring = TAP_SPRING } = {},
  ) => {
    if (frame.current) cancelAnimationFrame(frame.current);
    const to = Math.round(target / step) * step;
    if (reduceMotion) {
      live.current.velocity = 0;
      turnTo(to);
      return land();
    }
    // Apple's two designer-facing numbers, turned back into physics.
    const stiffness = (2 * Math.PI / spring.response) ** 2;
    const friction = (4 * Math.PI * spring.damping) / spring.response;
    let x = live.current.rotation;
    let v = velocity;
    let last = now();
    const run = (time: number) => {
      // Small fixed steps keep the spring stable whatever the frame rate.
      let dt = Math.min(0.064, (time - last) / 1000);
      last = time;
      while (dt > 0) {
        const h = Math.min(dt, 1 / 240);
        v += (-stiffness * (x - to) - friction * v) * h;
        x += v * h;
        dt -= h;
      }
      const done = Math.abs(x - to) < 0.05 && Math.abs(v) < 2;
      live.current.velocity = done ? 0 : v;
      turnTo(done ? to : x);
      frame.current = done ? null : requestAnimationFrame(run);
      if (done) land();
    };
    frame.current = requestAnimationFrame(run);
  };

  /** Turn the short way round until dish `i` is at the top. */
  const bringToTop = (i: number) =>
    settleTo(live.current.rotation + wrap(-i * step - live.current.rotation));

  const release = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    // Speed over the last ~100ms, so a flick at the end of a slow drag counts.
    const at = now();
    const recent = d.samples.filter((s) => at - s.t < 100);
    const first = recent[0] ?? d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const velocity = last.t > first.t ? ((last.r - first.r) / (last.t - first.t)) * 1000 : 0; // deg/s
    const throwBy = Math.max(-720, Math.min(720, project(velocity)));
    settleTo(live.current.rotation + throwBy, { velocity, spring: FLICK_SPRING });
  };

  const index = indexAt(rotation);
  const current = recipes[index];
  const photo = Math.min(58, Math.max(30, ((2 * Math.PI * RING) / n) * 0.74));
  const trackInset = SIZE / 2 - RING - photo / 2 - TRACK_PAD;
  const centre = 2 * (RING - photo / 2 - CENTRE_GAP);
  const place = (angle: number) =>
    `translate(-50%, -50%) rotate(${angle}deg) translateY(${-RING}px) rotate(${-angle}deg)`;

  return (
    <section aria-label={`${label} wheel`} className="my-auto flex justify-center py-12">
      <div
        role="listbox"
        tabIndex={0}
        aria-label={`${label}. Use the arrow keys to turn the dial.`}
        aria-activedescendant={`wheel-${current.id}`}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            settleTo(live.current.rotation - step);
          }
          if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            settleTo(live.current.rotation + step);
          }
          if (e.key === "Enter") router.push(`/recipes/${current.id}`);
        }}
        onPointerDown={(e) => {
          primeWheelSound();
          if (drag.current || e.button !== 0) return;
          drag.current = {
            startX: e.clientX,
            startY: e.clientY,
            lastAngle: angleAt(e.currentTarget, e.clientX, e.clientY),
            moved: false,
            samples: [{ r: live.current.rotation, t: now() }],
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved) {
            if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
            d.moved = true;
            // Catch a gliding dial where it is.
            stopGlide();
            // Only now take the pointer, so a plain tap still lands on
            // whatever was under it — a photo or the middle.
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          const angle = angleAt(e.currentTarget, e.clientX, e.clientY);
          const next = live.current.rotation + wrap(angle - d.lastAngle);
          d.lastAngle = angle;
          d.samples.push({ r: next, t: now() });
          if (d.samples.length > 10) d.samples.shift();
          turnTo(next);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        // A press that starts on a photo or the link in the middle would
        // otherwise start the browser's own image/link drag.
        onDragStart={(e) => e.preventDefault()}
        className="relative cursor-grab touch-none select-none active:cursor-grabbing"
        style={{ width: SIZE, height: SIZE }}
      >
        {/* The table the photos sit on — just the shape, no outline. */}
        <div aria-hidden className="absolute rounded-full bg-card" style={{ inset: trackInset }} />

        {recipes.map((recipe, i) => {
          const angle = i * step + rotation;
          const away = Math.abs(wrap(angle)) / 180; // 0 at the top, 1 at the bottom
          const atTop = i === index;
          const image = recipe.coverPhotoUrl ?? recipe.imageUrl;
          return (
            <div
              key={recipe.id}
              id={`wheel-${recipe.id}`}
              role="option"
              aria-selected={atTop}
              tabIndex={-1}
              onClick={() => (atTop ? router.push(`/recipes/${recipe.id}`) : bringToTop(i))}
              aria-label={recipe.title}
              className={clsx(
                "absolute top-1/2 left-1/2 cursor-pointer overflow-hidden rounded-full bg-placeholder transition-shadow duration-150 ease-out",
                atTop ? "shadow-[0_0_0_2px_white,0_0_0_4px_var(--color-grape)]" : "shadow-[0_0_0_2px_white]",
              )}
              style={{
                width: photo,
                height: photo,
                transform: `${place(angle)} scale(${atTop ? 1.12 : 1})`,
                opacity: 1 - away * 0.45,
              }}
            >
              {image ? (
                <RecipeImage
                  src={image}
                  sizes={`${Math.round(photo * 1.2)}px`}
                  draggable={false}
                  crop={{ x: recipe.photoFocusX, y: recipe.photoFocusY, zoom: recipe.photoZoom }}
                />
              ) : (
                <span aria-hidden className="flex h-full items-center justify-center text-[20px] font-semibold text-secondary">
                  {recipe.title.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
          );
        })}

        {/* The middle: the dish at the top, by name, and its calories. */}
        <Link
          href={`/recipes/${current.id}`}
          className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full bg-white px-4 text-center"
          style={{ width: centre, height: centre }}
        >
          <span key={current.id} className="wheel-fade flex flex-col items-center gap-1">
            <span
              className={clsx(
                "font-medium tracking-[-0.01em] text-balance",
                // Long names step down a size rather than lose their ending.
                current.title.length > 18
                  ? "line-clamp-4 text-[14px] leading-[18px]"
                  : "line-clamp-3 text-[17px] leading-[21px]",
              )}
            >
              {current.title}
            </span>
            {current.calories != null && (
              <span className="text-[13px] leading-4 font-medium text-secondary tabular-nums">
                {Math.round(current.calories)} kcal
              </span>
            )}
          </span>
        </Link>
      </div>
    </section>
  );
}
