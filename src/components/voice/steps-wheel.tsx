"use client";

/**
 * The cooking steps as a wheel, like the iPhone's alarm picker (feedback r12): the list scrolls natively and settles
 * with one step in the middle, and the others turn away above and below as if on a drum. The yellow band stays in the
 * middle, growing and shrinking to suit the step in it.
 *
 * Scrolling by hand picks the step; a tap or a spoken "next" turns the wheel to match. The list items are the snap
 * targets and never move themselves: only what is inside them is turned, or the browser would keep snapping again.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { clsx } from "clsx";
import css from "./cook.module.css";

/** [size, line height] in px: the largest at which the tallest step leaves room to see its neighbours. */
const TYPE = [[24, 32], [22, 30], [20, 28]] as const;
/** The most of the screen's height one step should take, before the type gets smaller. */
const TALLEST = 0.55;
/** The drum's radius, as a share of the screen's height. */
const RADIUS = 0.46;
/** Steps turned further than this, in radians, are out of sight. */
const EDGE = 1.4;

type Stop = {
  /** Where the box is scrolled to when this step is in the middle. */
  at: number;
  height: number;
  face: HTMLElement;
};

export function StepsWheel({
  steps,
  step,
  announced,
  onStep,
}: {
  steps: string[];
  step: number;
  /** The step read out to screen readers. */
  announced: number;
  onStep(index: number, byScroll: boolean): void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const stops = useRef<Stop[]>([]);
  const stepRef = useRef(step);
  /** True from a hand scroll until it settles, momentum included. A glide of ours never counts. */
  const byHand = useRef(false);
  /** While the wheel turns to a tapped or spoken step: the step it is leaving, still under the finger. */
  const leaving = useRef<number | null>(null);
  const lastScroll = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The step came from the scroll itself, so the wheel is already turning to it. */
  const fromScroll = useRef(false);
  useEffect(() => () => clearTimeout(settle.current), []);

  /** Turns each step to suit how far the box is scrolled. */
  const turn = () => {
    const box = boxRef.current;
    const band = bandRef.current;
    const all = stops.current;
    if (!box || !band || !all.length) return;
    const view = box.clientHeight;
    const y = box.scrollTop;
    const radius = view * RADIUS;
    const flat = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const { at, height, face } of all) {
      const away = at - y;
      // A step taller than the screen stays flat while it is being read.
      const past = Math.sign(away) * Math.max(0, Math.abs(away) - Math.max(0, height - view) / 2);
      const angle = past / radius;
      const out = Math.abs(angle) > EDGE;
      face.style.visibility = !flat && out ? "hidden" : "";
      if (flat || out) {
        face.style.transform = "";
        face.style.opacity = flat && past ? "0.6" : "";
        continue;
      }
      const up = radius * Math.sin(angle) - past;
      const back = radius * (Math.cos(angle) - 1);
      face.style.transform = `perspective(900px) translate3d(0,${up}px,${back}px) rotateX(${-angle}rad)`;
      face.style.opacity = String(Math.max(0.12, Math.cos(angle)));
    }
    const i = Math.max(0, all.findLastIndex((s) => s.at <= y));
    const [a, b] = [all[i], all[i + 1] ?? all[i]];
    const part = b.at > a.at ? Math.min(1, Math.max(0, (y - a.at) / (b.at - a.at))) : 0;
    band.style.height = `${Math.min(view, a.height + (b.height - a.height) * part)}px`;
  };

  /* Measure: the type size, the room above the first step and below the last, and where each step sits. */
  useLayoutEffect(() => {
    const box = boxRef.current;
    const list = listRef.current;
    if (!box || !list) return;
    const fit = () => {
      const view = box.clientHeight;
      if (!view) return;
      const items = [...list.querySelectorAll<HTMLElement>("[data-step]")];
      for (const [size, line] of TYPE) {
        list.style.fontSize = `${size}px`;
        list.style.lineHeight = `${line}px`;
        if (items.every((li) => li.offsetHeight <= view * TALLEST)) break;
      }
      list.style.paddingTop = `${Math.max(0, (view - items[0].offsetHeight) / 2)}px`;
      list.style.paddingBottom = `${Math.max(0, (view - items[items.length - 1].offsetHeight) / 2)}px`;
      stops.current = items.map((li) => ({
        at: li.offsetTop + (li.offsetHeight - view) / 2,
        height: li.offsetHeight,
        face: li.firstElementChild as HTMLElement,
      }));
      if (!byHand.current) box.scrollTo({ top: stops.current[stepRef.current]?.at ?? 0, behavior: "instant" });
      turn();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [steps]);

  /* A tapped or spoken step turns the wheel to it. Only this box scrolls, never the pager. */
  useLayoutEffect(() => {
    const before = stepRef.current;
    stepRef.current = step;
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    // What's left of a hand scroll mustn't pick another step on the way.
    byHand.current = false;
    const box = boxRef.current;
    const top = stops.current[step]?.at ?? 0;
    if (!box) return;
    leaving.current = Math.abs(box.scrollTop - top) > 8 ? before : null;
    box.scrollTo({
      top,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [step]);

  const hand = () => {
    byHand.current = true;
    leaving.current = null;
  };
  const go = (index: number) => {
    byHand.current = false;
    onStep(Math.min(Math.max(0, index), Math.max(0, steps.length - 1)), false);
  };
  const onScroll = () => {
    lastScroll.current = performance.now();
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      byHand.current = false;
      leaving.current = null;
    }, 150);
    turn();
    const box = boxRef.current;
    if (!box || !byHand.current) return;
    // Halfway to the next step, it becomes the current one.
    const all = stops.current;
    const at = Math.max(0, all.findLastIndex((s, i) => i === 0 || box.scrollTop >= (all[i - 1].at + s.at) / 2));
    if (at === stepRef.current) return;
    stepRef.current = at;
    fromScroll.current = true;
    onStep(at, true);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (by) {
      e.preventDefault();
      go(step + by);
    } else if ([" ", "PageDown", "PageUp", "Home", "End"].includes(e.key)) hand();
  };

  /* A tap on the page (under 10px and 300ms): on another step, that step; on the current one or empty space, the next,
     and after the last the first again. A tap that only stops a turning wheel does nothing else. */
  const tap = useRef<{ x: number; y: number; t: number; step: number | null } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("[data-step]");
    const stopping = byHand.current && e.timeStamp - lastScroll.current < 120;
    const on = li ? Number(li.dataset.step) : null;
    // A quick second tap, before the wheel has turned, means "next" and not "back to the one still there".
    tap.current = stopping ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp, step: on === leaving.current ? null : on };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = tap.current;
    tap.current = null;
    if (!s || !steps.length || e.timeStamp - s.t >= 300 || Math.hypot(e.clientX - s.x, e.clientY - s.y) >= 10) return;
    go(s.step !== null && s.step !== step ? s.step : (step + 1) % steps.length);
  };

  return (
    <div
      role="group"
      aria-label="Steps"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        tap.current = null;
      }}
      className="relative flex h-full w-full shrink-0 snap-start snap-always select-none flex-col overflow-hidden pt-5"
    >
      {steps.length > 0 ? (
        <>
          <h2 className="px-6 text-[15px] font-medium leading-5 tabular-nums">
            Step {step + 1} <span className="font-normal text-grape">of {steps.length}</span>
          </h2>
          <p aria-live="polite" aria-atomic="true" className="sr-only">
            Step {announced + 1}: {steps[announced]}
          </p>
          <div className="relative mt-2 min-h-0 flex-1">
            <div ref={bandRef} data-band aria-hidden className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded-2xl bg-[#efebc0]" />
            <div
              ref={boxRef}
              role="region"
              aria-label="All steps"
              tabIndex={0}
              onScroll={onScroll}
              onTouchMove={hand}
              onWheel={hand}
              onKeyDown={onKey}
              className={clsx("relative h-full snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 [overflow-anchor:none]", css.wheel)}
            >
              <ol ref={listRef} role="list" className="relative text-[24px] leading-8">
                {steps.map((text, i) => (
                  <li
                    key={i}
                    data-step={i}
                    // For screen readers, which activate without a pointer. Not a button (Ellie asked for none here): touch goes
                    // through the tap above, arrow keys through the list.
                    onClick={(e) => e.detail === 0 && go(i)}
                    aria-current={i === step ? "step" : undefined}
                    // The item's own box isn't where its step is drawn, so only the drawn step takes a tap.
                    // One size for every step: only colour marks the current one, so nothing reflows while scrolling.
                    className={clsx("pointer-events-none snap-center transition-colors duration-200", i === step ? "text-ink" : "text-secondary")}
                  >
                    <div className="pointer-events-auto cursor-pointer px-4 py-3 tracking-[-0.01em] will-change-transform [overflow-wrap:anywhere]">
                      {text}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </>
      ) : (
        <p className="px-6 text-[16px] leading-6 text-grape">No steps listed</p>
      )}
    </div>
  );
}
