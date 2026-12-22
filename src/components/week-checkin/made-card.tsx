"use client";

import { useRef, useState } from "react";
import { PERIOD_COLOR, PERIOD_LABEL } from "@/lib/plan/types";
import type { MadeMeal } from "@/lib/plan/checkin";

const REVEAL = 88; // px of the Remove action revealed at the trailing edge
const START = 10; // px of clear sideways travel before a swipe takes over

function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="flex shrink-0 gap-1 text-ink">
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} viewBox="0 0 24 24" aria-hidden className={i <= rating ? "size-3.5" : "size-3.5 opacity-25"} fill="currentColor">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" />
        </svg>
      ))}
    </span>
  );
}

/**
 * One made meal as a compact card in the front page's colours. Swipe it left like an iOS list row:
 * the card slides and a red Remove sits at the trailing edge. Delete or the left arrow opens it from the keyboard.
 */
export function MadeCard({ meal, onRemove }: { meal: MadeMeal; onRemove(): void }) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const g = useRef<{ id: number; sx: number; sy: number; base: number; on: boolean } | null>(null);
  const color = PERIOD_COLOR[meal.period];
  const meta = [PERIOD_LABEL[meal.period], meal.minutes ? `${meal.minutes} min` : null].filter(Boolean).join(" · ");
  const open = x <= -REVEAL;
  const clamp = (v: number) => Math.max(-REVEAL * 1.25, Math.min(0, v));

  return (
    <article
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace" || e.key === "ArrowLeft") {
          e.preventDefault();
          setX(-REVEAL);
        }
        if (e.key === "Escape" || e.key === "ArrowRight") setX(0);
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, base: x, on: false };
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.sx;
        const dy = e.clientY - s.sy;
        if (!s.on) {
          if (Math.abs(dy) > START && Math.abs(dy) > Math.abs(dx)) return void (g.current = null); // a scroll: leave it
          if (Math.abs(dx) < START || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          s.on = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }
        setX(clamp(s.base + dx));
      }}
      onPointerUp={(e) => {
        const s = g.current;
        g.current = null;
        if (!s?.on) return;
        setDragging(false);
        setX(clamp(s.base + e.clientX - s.sx) <= -REVEAL / 2 ? -REVEAL : 0);
      }}
      onPointerCancel={() => {
        g.current = null;
        setDragging(false);
        setX(open ? -REVEAL : 0);
      }}
      className="relative overflow-hidden rounded-[24px] text-ink select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      style={{ backgroundColor: color, touchAction: "pan-y" }}
    >
      <button
        type="button"
        onClick={onRemove}
        tabIndex={x < 0 ? 0 : -1}
        className="absolute inset-y-0 right-0 bg-[#c9302c] text-[15px] font-medium text-white hover:bg-[#b52a26]"
        style={{ width: REVEAL, visibility: x < 0 ? "visible" : "hidden", transition: dragging ? "none" : "visibility 0s linear 260ms" }}
      >
        Remove
      </button>
      <div
        onClick={() => open && setX(0)}
        className="relative flex items-center justify-between gap-3 px-5 py-4"
        style={{ backgroundColor: color, transform: `translate3d(${x}px,0,0)`, transition: dragging ? "none" : "transform 260ms cubic-bezier(0.23,1,0.32,1)" }}
      >
        <span className="min-w-0">
          <span className="block text-[13px] leading-5 text-grape">{meta}</span>
          <span className="line-clamp-2 block text-[17px] leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{meal.title}</span>
        </span>
        {meal.rating ? <Stars rating={meal.rating} /> : null}
      </div>
    </article>
  );
}
