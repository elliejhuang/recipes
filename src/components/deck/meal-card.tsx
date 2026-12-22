"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal, type DayProgress } from "@/lib/plan/types";
import { macroRow, splitIngredient } from "./format";
import { MacroRing } from "./macro-ring";

const RING_KEYS = ["calories", "proteinG", "fatG", "fiberG"] as const;

const DRAG_START = 10; // px of clear horizontal travel before a swipe is captured
const COMMIT_X = 96;
const COMMIT_SPEED = 0.55; // px/ms

type Props = {
  meal: DeckMeal;
  next: boolean;
  open: boolean;
  reduced: boolean;
  cookHref: string;
  targets: DayProgress["targets"];
  onToggle(trigger: HTMLElement): void;
  onDone(): void;
  onSkip(): void;
  onSwap(): void;
};

const act = "h-11 rounded-full text-[15px] leading-5 font-medium focus-visible:outline-ink";

/** Height animates 0 → auto via grid rows. Closed content is inert (out of tab order and the a11y tree) and invisible once the fold ends. */
function Collapse({ open, reduced, children }: { open: boolean; reduced: boolean; children: React.ReactNode }) {
  return (
    <div
      className={clsx(
        "grid",
        open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
        !reduced && "transition-[grid-template-rows,visibility] duration-[220ms] ease-out",
      )}
    >
      <div className="min-h-0 overflow-hidden" inert={!open}>
        {children}
      </div>
    </div>
  );
}

/** One meal as a solid coloured card. Tap to open ingredients; swipe right = Made it, left = Skip. */
export function MealCard({ meal, next, open, reduced, cookHref, targets, onToggle, onDone, onSkip, onSwap }: Props) {
  const [x, setX] = useState(0);
  const [mode, setMode] = useState<"idle" | "drag" | "snap">("idle");
  const [exiting, setExiting] = useState(false);
  const g = useRef<{ id: number; sx: number; sy: number; on: boolean; t0: number; x0: number } | null>(null);
  const moved = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const fling = (kind: "done" | "skip") => {
    if (exiting) return;
    setExiting(true);
    setMode("snap");
    setX(reduced ? 0 : (kind === "done" ? 1 : -1) * window.innerWidth);
    timer.current = setTimeout(kind === "done" ? onDone : onSkip, reduced ? 150 : 220);
  };

  const down = (e: React.PointerEvent) => {
    if (exiting || (e.pointerType === "mouse" && e.button !== 0)) return;
    moved.current = false;
    g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, on: false, t0: e.timeStamp, x0: e.clientX };
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.sx;
    const dy = e.clientY - s.sy;
    if (!s.on) {
      if (Math.abs(dy) > DRAG_START && Math.abs(dy) > Math.abs(dx)) {
        g.current = null; // a vertical scroll: leave it alone
        return;
      }
      if (Math.abs(dx) < DRAG_START || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      s.on = true;
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setMode("drag");
    }
    const now = e.timeStamp;
    if (now - s.t0 > 90) {
      s.t0 = now;
      s.x0 = e.clientX;
    }
    setX(dx);
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId || !s.on) return;
    const dx = e.clientX - s.sx;
    const v = (e.clientX - s.x0) / Math.max(1, e.timeStamp - s.t0);
    if (Math.abs(dx) > COMMIT_X || (Math.abs(v) > COMMIT_SPEED && Math.abs(dx) > 30)) fling(dx > 0 ? "done" : "skip");
    else back();
  };
  const back = () => {
    setMode("snap");
    setX(0);
  };

  const cue = Math.min(1, Math.abs(x) / COMMIT_X);
  const macros = macroRow(meal.macros);
  const meta = [PERIOD_LABEL[meal.period], meal.minutes ? `${meal.minutes} min` : null].filter(Boolean).join(" · ");
  const showActions = next || open;

  return (
    <article
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={back}
      className="relative overflow-hidden rounded-[24px] text-ink select-none"
      style={{
        backgroundColor: PERIOD_COLOR[meal.period],
        touchAction: "pan-y",
        transform: `translate3d(${x}px,0,0)`,
        opacity: exiting ? 0 : 1,
        transition:
          mode === "drag" ? "none" : "transform 260ms cubic-bezier(0.23,1,0.32,1), opacity 220ms ease-out",
      }}
    >
      {x !== 0 && (
        <span
          aria-hidden
          className={clsx(
            "pointer-events-none absolute top-4 rounded-full bg-black/10 text-ink px-3 py-1 text-[13px] font-medium",
            x > 0 ? "left-4" : "right-4",
          )}
          style={{ opacity: cue }}
        >
          {x > 0 ? "Made it" : "Skip"}
        </span>
      )}

      <button
        type="button"
        aria-expanded={open}
        data-meal-toggle={meal.id}
        onClick={(e) => {
          if (moved.current) moved.current = false;
          else onToggle(e.currentTarget);
        }}
        className="block w-full cursor-pointer rounded-none p-5 pb-4 text-left hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
      >
        <span className="flex items-center justify-between text-[13px] leading-5 text-grape">
          <span>{meta}</span>
          <ChevronDown
            size={18}
            strokeWidth={1.75}
            aria-hidden
            className={clsx("transition-transform duration-200", open && "rotate-180")}
          />
        </span>
        <span className="mt-2 line-clamp-4 text-[24px] leading-8 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">
          {meal.title}
        </span>
        {meal.leftoverOf && (
          <span className="mt-1 block text-[13px] leading-5 text-grape">Leftover of {meal.leftoverOf}</span>
        )}
        <span className="mt-4 grid grid-cols-4 gap-1">
          {macros.map((m, k) => {
            const key = RING_KEYS[k];
            const t = targets[key];
            return (
              <MacroRing
                key={m.label}
                label={m.label}
                value={m.value.replace(/ g$/, "")}
                fraction={t ? meal.macros[key] / t : null}
                size={52}
                stroke={5}
                aria={`${m.label} ${m.value}${t ? ` of ${Math.round(t).toLocaleString("en-US")}` : ""}`}
              />
            );
          })}
        </span>
      </button>

      <Collapse open={open} reduced={reduced}>
        <div className="px-5 pb-2">
          {meal.ingredients.length ? (
            <ul className="border-t border-black/10 py-2">
              {meal.ingredients.map((i, n) => {
                const row = splitIngredient(i.amount, i.name);
                return (
                  <li key={n} className="flex gap-3 py-1 text-[15px] leading-5">
                    <span className="w-16 shrink-0 text-grape tabular-nums">{row.amount}</span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {row.name}
                      {row.note && <span className="ml-1.5 text-[13px] text-grape">{row.note}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="border-t border-black/10 py-3 text-[13px] leading-5 text-grape">
              Ingredients appear in voice mode.
            </p>
          )}
        </div>
      </Collapse>

      <Collapse open={showActions} reduced={reduced}>
        <div className="px-5 pb-5">
          <div className="flex gap-2">
            <button type="button" disabled={exiting} onClick={() => fling("done")} className={clsx(act, "flex-[1.4] bg-grape text-white hover:bg-grape/90")}>
              Made it
            </button>
            <button type="button" disabled={exiting} onClick={onSwap} className={clsx(act, "flex-1 bg-black/[0.06] text-ink hover:bg-black/[0.1]")}>
              Swap
            </button>
            <button type="button" disabled={exiting} onClick={() => fling("skip")} className={clsx(act, "flex-1 bg-black/[0.06] text-ink hover:bg-black/[0.1]")}>
              Skip
            </button>
          </div>
          <Collapse open={open} reduced={reduced}>
            <Link href={cookHref} className="mt-1 flex min-h-11 items-center justify-center text-center text-[13px] leading-5 text-grape underline-offset-4 hover:underline focus-visible:outline-ink">
              Cook with voice
            </Link>
          </Collapse>
        </div>
      </Collapse>
    </article>
  );
}
