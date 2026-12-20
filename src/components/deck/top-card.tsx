"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import { PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";
import { Check, Swap } from "./icons";
import { PeriodIcon } from "./icons";
import { dayLabel, grams, macroRow, num, tintBackground } from "./format";

const DRAG_START = 6; // px before a press counts as a drag
const COMMIT_X = 96; // px of horizontal travel that commits Done / Skip
const COMMIT_Y = 84; // px upward that opens Swap
const COMMIT_SPEED = 0.55; // px/ms: a quick flick commits even if short

type Exit = { kind: "done" | "skip"; x: number };

type Props = {
  meal: DeckMeal;
  upcoming: DeckMeal[];
  todayDate: string;
  reduced: boolean;
  onDone(): void;
  onSkip(): void;
  onSwap(): void;
  onOpen(): void;
  onProgress(p: number): void;
};

/**
 * The card on top of the stack. Drag right = Done, left = Skip, up = Swap;
 * the three buttons do the same for one-handed use and reduced motion.
 *
 * Direct manipulation per Apple's fluid-interface rules: the card tracks the
 * finger 1:1 (with a little tilt), a quick flick commits like a long drag,
 * and a drag that doesn't commit springs back. Pointer events only.
 */
export function TopCard({ meal, upcoming, todayDate, reduced, onDone, onSkip, onSwap, onOpen, onProgress }: Props) {
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [mode, setMode] = useState<"idle" | "drag" | "snap">("idle");
  const [exit, setExit] = useState<Exit | null>(null);
  const g = useRef<{
    id: number;
    sx: number;
    sy: number;
    axis: "x" | "y" | null;
    samples: { t: number; x: number; y: number }[];
  } | null>(null);
  const moved = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const fling = (kind: "done" | "skip") => {
    if (exit) return;
    const x = (kind === "done" ? 1 : -1) * (typeof window === "undefined" ? 500 : window.innerWidth * 1.1);
    setMode("snap");
    setExit({ kind, x });
    onProgress(1);
    timer.current = setTimeout(kind === "done" ? onDone : onSkip, reduced ? 170 : 250);
  };

  const snapBack = () => {
    setMode("snap");
    setDrag({ x: 0, y: 0 });
    onProgress(0);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (exit || (e.pointerType === "mouse" && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest("button")) return;
    moved.current = false;
    g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, axis: null, samples: [] };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.sx;
    const dy = e.clientY - s.sy;
    if (!s.axis) {
      if (Math.hypot(dx, dy) < DRAG_START) return;
      if (Math.abs(dy) > Math.abs(dx) && dy > 0) {
        g.current = null; // pulling down does nothing
        return;
      }
      s.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setMode("drag");
    }
    const t = performance.now();
    s.samples.push({ t, x: e.clientX, y: e.clientY });
    while (s.samples.length > 2 && t - s.samples[0].t > 90) s.samples.shift();
    const next = s.axis === "x" ? { x: dx, y: dy * 0.12 } : { x: dx * 0.15, y: Math.min(0, dy) };
    setDrag(next);
    onProgress(Math.min(1, s.axis === "x" ? Math.abs(dx) / 160 : 0));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId || !s.axis) return;
    const first = s.samples[0];
    const last = s.samples[s.samples.length - 1];
    const dt = Math.max(1, last.t - first.t);
    const vx = (last.x - first.x) / dt;
    const vy = (last.y - first.y) / dt;
    const dx = e.clientX - s.sx;
    const dy = e.clientY - s.sy;
    if (s.axis === "x" && (Math.abs(dx) > COMMIT_X || (Math.abs(vx) > COMMIT_SPEED && Math.abs(dx) > 30))) {
      fling(dx > 0 ? "done" : "skip");
    } else if (s.axis === "y" && (dy < -COMMIT_Y || (vy < -COMMIT_SPEED && dy < -30))) {
      snapBack();
      onSwap();
    } else {
      snapBack();
    }
  };

  const onClick = (e: React.MouseEvent) => {
    if (moved.current) {
      moved.current = false;
      return;
    }
    if ((e.target as HTMLElement).closest("a,button")) return;
    onOpen();
  };

  // Visual state
  const cueX = Math.min(1, Math.abs(drag.x) / COMMIT_X);
  const cueY = Math.min(1, -drag.y / COMMIT_Y);
  const x = exit ? (reduced ? 0 : exit.x) : drag.x;
  const y = exit ? 0 : drag.y;
  const rot = reduced ? 0 : x * 0.045;
  const transition =
    mode === "drag"
      ? "none"
      : exit
        ? reduced
          ? "opacity 160ms ease"
          : "transform 260ms cubic-bezier(0.32,0.72,0,1), opacity 260ms ease"
        : reduced
          ? "transform 150ms ease"
          : "transform 460ms cubic-bezier(0.34,1.45,0.64,1)";

  const macros = macroRow(meal.macros);
  const meta = [meal.leftoverOf ? `Leftover of ${meal.leftoverOf}` : null, meal.minutes ? `${meal.minutes} min` : null].filter(
    Boolean,
  );

  return (
    <article
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={snapBack}
      onClick={onClick}
      className="material relative z-10 cursor-pointer touch-none overflow-hidden rounded-[32px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.07),0_18px_44px_rgba(40,30,80,0.13)] backdrop-blur-xl backdrop-saturate-150 select-none"
      style={{
        background: tintBackground(meal.period),
        transform: `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`,
        opacity: exit ? 0 : 1,
        transition,
        willChange: "transform",
      }}
    >
      {/* Direction cues, fading in as the card is pulled */}
      <Cue label="Made it" side="left" amount={drag.x > 0 ? cueX : exit?.kind === "done" ? 1 : 0} tone="done" />
      <Cue label="Skip" side="right" amount={drag.x < 0 ? cueX : exit?.kind === "skip" ? 1 : 0} tone="skip" />
      <Cue label="Swap" side="center" amount={cueY} tone="swap" />

      <div className="p-5 pb-4">
        <p className="flex items-center gap-1.5 text-[15px] leading-5 text-secondary">
          <span className="font-semibold text-ink/80">{PERIOD_LABEL[meal.period]}</span>
          <span aria-hidden>·</span>
          <span>{dayLabel(meal.date, todayDate)}</span>
        </p>

        {meal.imageUrl && (
          <div className="relative mt-3 aspect-[2/1] overflow-hidden rounded-[22px] bg-placeholder">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={meal.imageUrl} alt="" draggable={false} className="size-full object-cover" />
          </div>
        )}

        <h2 className="mt-3 line-clamp-4 text-[32px] leading-[1.08] font-light tracking-[-0.025em] text-ink [overflow-wrap:anywhere]">
          <Link href={`/recipes/${meal.recipeId}`} draggable={false} className="rounded-md">
            {meal.title}
          </Link>
        </h2>

        {meta.length > 0 && (
          <p className="mt-2 text-[14px] leading-5 text-secondary">{meta.join(" · ")}</p>
        )}

        <dl className="mt-4 grid grid-cols-4 gap-2">
          {macros.map((m) => (
            <div key={m.label} className="min-w-0">
              <dd className="truncate text-[19px] leading-6 font-medium tracking-[-0.015em] text-ink tabular-nums">
                {m.value}
              </dd>
              <dt className="truncate text-[13px] leading-4 text-secondary">{m.label}</dt>
            </div>
          ))}
        </dl>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => fling("done")}
            disabled={!!exit}
            className="flex h-11 flex-[1.25] items-center justify-center gap-1.5 rounded-full bg-ink text-[15px] font-semibold text-white"
          >
            <Check />
            Made it
          </button>
          <button
            type="button"
            onClick={onSwap}
            disabled={!!exit}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-white/70 text-[15px] font-semibold text-ink shadow-[0_0_0_0.5px_rgba(0,0,0,0.06)]"
          >
            <Swap />
            Swap
          </button>
          <button
            type="button"
            onClick={() => fling("skip")}
            disabled={!!exit}
            className="flex h-11 flex-[0.8] items-center justify-center rounded-full bg-white/70 text-[15px] font-semibold text-secondary shadow-[0_0_0_0.5px_rgba(0,0,0,0.06)]"
          >
            Skip
          </button>
        </div>
      </div>

      {upcoming.length > 0 && (
        <ul
          aria-label="Coming up"
          className="mx-3 mb-3 overflow-hidden rounded-[22px] bg-white/45 shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.8),0_0_0_0.5px_rgba(0,0,0,0.04)] backdrop-blur-md"
        >
          {upcoming.map((n, i) => (
            <li
              key={n.id}
              className={clsx("flex items-center gap-3 px-4 py-3", i > 0 && "border-t border-black/[0.06]")}
            >
              <span className="flex size-7 shrink-0 items-center justify-center text-secondary">
                <PeriodIcon period={n.period} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] leading-5 font-medium text-ink">{n.title}</span>
                <span className="block truncate text-[13px] leading-[18px] text-secondary">
                  {PERIOD_LABEL[n.period]} · {num(n.macros.calories)} cal
                </span>
              </span>
              <span className="shrink-0 text-[15px] font-medium text-ink tabular-nums">
                {grams(n.macros.proteinG).replace(/g$/, " g")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function Cue({
  label,
  side,
  amount,
  tone,
}: {
  label: string;
  side: "left" | "right" | "center";
  amount: number;
  tone: "done" | "skip" | "swap";
}) {
  return (
    <span
      aria-hidden
      className={clsx(
        "pointer-events-none absolute top-4 z-10 rounded-full px-3 py-1 text-[13px] font-semibold",
        side === "left" && "left-4",
        side === "right" && "right-4",
        side === "center" && "left-1/2 -translate-x-1/2",
        tone === "done" && "bg-leaf text-white",
        tone === "skip" && "bg-ink text-white",
        tone === "swap" && "bg-white text-ink shadow-sm",
      )}
      style={{ opacity: amount, transform: side === "center" ? `translateX(-50%) scale(${0.9 + amount * 0.1})` : `scale(${0.9 + amount * 0.1})` }}
    >
      {label}
    </span>
  );
}
