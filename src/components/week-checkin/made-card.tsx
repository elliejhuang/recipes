"use client";

import { useRef, useState } from "react";
import { clsx } from "clsx";
import { FoodIcon } from "../food-icons";
import { PERIOD_COLOR, PERIOD_LABEL } from "@/lib/plan/types";
import type { MadeMeal } from "@/lib/plan/checkin";

const TILE = 88; // px: the Remove tile that waits at the trailing edge
const REVEAL = TILE + 8; // px the card slides: the tile and an 8px gap
const START = 10; // px of clear sideways travel before a swipe takes over

export function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="flex shrink-0 gap-0.5 text-ink">
      {[1, 2, 3, 4, 5].map((i) => (
        /* A 2px stroke with round joins softens the points; the wider viewBox keeps the drawn size. */
        <svg key={i} viewBox="-1 -1 26 26" aria-hidden className={i <= rating ? "size-3.5" : "size-3.5 opacity-25"} fill="currentColor" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" />
        </svg>
      ))}
    </span>
  );
}

/**
 * One made meal as a compact card in the front page's colours. Tap it to change its rating, note or photo. Swipe it left like an iOS list row:
 * the card slides and a red Remove tile stays put at the trailing edge. Delete or the left arrow opens it from the keyboard.
 */
export function MadeCard({ meal, onOpen, onRemove }: { meal: MadeMeal; onOpen(): void; onRemove(): void }) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const g = useRef<{ id: number; sx: number; sy: number; base: number; on: boolean } | null>(null);
  const swiped = useRef(false); // the click that ends a swipe is not a tap
  const color = PERIOD_COLOR[meal.period];
  const meta = [PERIOD_LABEL[meal.period], meal.minutes ? `${meal.minutes} min` : null].filter(Boolean).join(" · ");
  const open = x <= -REVEAL;
  const clamp = (v: number) => Math.max(-REVEAL * 1.25, Math.min(0, v));

  return (
    <article
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace" || e.key === "ArrowLeft") {
          e.preventDefault();
          setX(-REVEAL);
        }
        if (e.key === "Escape" || e.key === "ArrowRight") setX(0);
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        swiped.current = false;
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
          swiped.current = true;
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
      className="relative rounded-[24px] text-ink select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      // At rest the whole card is its colour; slid, the ground is clear so the gap beside Remove shows the page (it returns once the glide home ends).
      style={{ touchAction: "pan-y", backgroundColor: x < 0 ? "transparent" : color, transition: x < 0 ? "none" : "background-color 0s linear 260ms" }}
    >
      <button
        type="button"
        onClick={onRemove}
        tabIndex={x < 0 ? 0 : -1}
        className="absolute inset-y-0 right-0 rounded-[24px] bg-[#c9302c] text-[15px] font-medium text-white hover:bg-[#b52a26] motion-reduce:!transition-none"
        // Hidden only once the card has slid back over it, so it never peeks round the corners at rest.
        style={{ width: TILE, visibility: x < 0 ? "visible" : "hidden", transition: dragging || x < 0 ? "none" : "visibility 0s linear 260ms" }}
      >
        Remove
      </button>
      <div
        className={clsx(
          "relative flex min-h-[76px] items-center gap-3 rounded-[24px] py-4 pr-5 motion-reduce:!transition-none",
          meal.photoUrl ? "pl-4" : "pl-5",
        )}
        style={{ backgroundColor: color, transform: `translate3d(${x}px,0,0)`, transition: dragging ? "none" : "transform 260ms cubic-bezier(0.23,1,0.32,1)" }}
      >
        {meal.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- her own upload, shown at thumbnail size
          <img src={meal.photoUrl} alt="" draggable={false} className="pointer-events-none size-11 shrink-0 rounded-full object-cover" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[13px] leading-5 text-fig">
            <FoodIcon name={meal.period} size={20} className="-ml-0.5 shrink-0" />
            {meta}
          </span>
          <span className="line-clamp-2 text-[17px] leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{meal.title}</span>
          {/* Her own note, since it goes to Claude with the rating. */}
          {meal.note && <span className="line-clamp-2 text-[13px] leading-5 text-fig">“{meal.note}”</span>}
        </span>
        {meal.rating ? <Stars rating={meal.rating} /> : <span className="shrink-0 text-[13px] leading-5 font-medium text-fig">Rate</span>}
        <button
          type="button"
          aria-label={`Edit ${meal.title}`}
          onClick={() => {
            if (swiped.current) return;
            if (open) setX(0);
            else onOpen();
          }}
          className="absolute inset-0 rounded-[24px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        />
      </div>
    </article>
  );
}
