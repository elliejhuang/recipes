"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";
import { macroRow, splitIngredient } from "./format";

// Feedback r1: one glide curve and length for every open/close, matching the swipe snap.
const GLIDE = "duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)]";
const PREVIEW_LINES = 3; // Feedback r1: a closed card shows this many ingredient lines, fading out.
const FADE = 40; // px of the fade at the bottom of the preview
// Feedback r1: swipe-left tiers, as a share of the card width (capped so they stay reachable on wide cards).
const swapAt = (w: number) => Math.min(w * 0.25, 88);
const skipAt = (w: number) => Math.min(w * 0.55, 230);

const DRAG_START = 10; // px of clear horizontal travel before a swipe is captured
const COMMIT_X = 96; // swipe right = Made it

type Props = {
  meal: DeckMeal;
  next: boolean;
  open: boolean;
  reduced: boolean;
  cookHref: string;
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
        !reduced && `transition-[grid-template-rows,visibility] ${GLIDE}`,
      )}
    >
      <div className="min-h-0 overflow-hidden" inert={!open}>
        {children}
      </div>
    </div>
  );
}

/**
 * Feedback r1: the ingredient list. Closed, it is clipped to the first few lines and fades out (a hint that a tap opens it);
 * open, it grows to its full height. The height is measured and animated, so the card glides instead of popping.
 */
function Ingredients({
  items,
  open,
  reduced,
}: {
  items: { amount: string; name: string; note: string | null }[];
  open: boolean;
  reduced: boolean;
}) {
  const ul = useRef<HTMLUListElement>(null);
  const [h, setH] = useState<{ preview: number; full: number } | null>(null);
  const long = items.length > PREVIEW_LINES;

  useLayoutEffect(() => {
    const el = ul.current;
    if (!el) return;
    const measure = () => {
      const lis = el.querySelectorAll("li");
      const last = lis[Math.min(PREVIEW_LINES, lis.length) - 1];
      const preview = last ? last.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 4 : el.offsetHeight;
      const full = el.offsetHeight;
      setH((c) => (c && c.preview === preview && c.full === full ? c : { preview, full }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items]);

  const fade = long && !!h;
  const px = h ? (open ? h.full : h.preview) : undefined;
  const t = reduced ? "none" : "height 320ms cubic-bezier(0.23,1,0.32,1), mask-position 320ms cubic-bezier(0.23,1,0.32,1), -webkit-mask-position 320ms cubic-bezier(0.23,1,0.32,1)";
  // The mask is a tall image whose last FADE px go from opaque to clear. Closed, it sits so that fade is at the bottom edge; opening slides the fade out of view.
  const mask = fade
    ? {
        maskImage: `linear-gradient(to bottom, #000 calc(100% - ${FADE}px), transparent)`,
        WebkitMaskImage: `linear-gradient(to bottom, #000 calc(100% - ${FADE}px), transparent)`,
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskSize: `100% calc(100% + ${FADE}px)`,
        WebkitMaskSize: `100% calc(100% + ${FADE}px)`,
        maskPosition: `0 ${open ? 0 : -FADE}px`,
        WebkitMaskPosition: `0 ${open ? 0 : -FADE}px`,
      }
    : {};
  return (
    <div
      className="overflow-hidden px-5"
      style={{ height: px, maxHeight: h ? undefined : PREVIEW_LINES * 28, transition: t, ...mask }}
    >
      {/* Feedback r1b: no hairline above the ingredients; a 12px gap keeps them a separate block. */}
      <ul ref={ul} className="pt-3 pb-2">
        {items.map((row, n) => (
          <li key={n} className="flex gap-3 py-1 text-[15px] leading-5">
            <span className="w-16 shrink-0 text-grape tabular-nums">{row.amount}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {row.name}
              {row.note && <span className="ml-1.5 text-[13px] text-grape">{row.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Feedback r1: the action revealed behind the card while it slides (only the one that would fire on release). */
const REVEAL = {
  done: { label: "Made it", cls: "bg-grape text-white justify-start" },
  swap: { label: "Swap", cls: "bg-sky text-ink justify-end" },
  skip: { label: "Skip", cls: "bg-ink text-white justify-end" },
} as const;

/** One meal as a solid coloured card. Tap to open ingredients; swipe right = Made it, left a little = Swap, left far = Skip (each revealed behind the card). */
export function MealCard({ meal, next, open, reduced, cookHref, onToggle, onDone, onSkip, onSwap }: Props) {
  const [x, setX] = useState(0);
  const [mode, setMode] = useState<"idle" | "drag" | "snap">("idle");
  const [exiting, setExiting] = useState(false);
  const [revealed, setRevealed] = useState<keyof typeof REVEAL>("done"); // keeps the label while the card flings away
  const [reveal, setReveal] = useState<keyof typeof REVEAL | null>(null); // what a release right now would do (only that one is shown)
  const g = useRef<{ id: number; sx: number; sy: number; on: boolean } | null>(null);
  const moved = useRef(false);
  const box = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const width = () => box.current?.offsetWidth ?? 358;
  /** Feedback r1: which action a release at this offset would fire. */
  const tier = (dx: number): keyof typeof REVEAL | null => {
    if (dx >= COMMIT_X) return "done";
    if (dx <= -skipAt(width())) return "skip";
    if (dx <= -swapAt(width())) return "swap";
    return null;
  };
  const showing = exiting ? revealed : reveal;

  const fling = (kind: "done" | "skip") => {
    if (exiting) return;
    setExiting(true);
    setRevealed(kind);
    setMode("snap");
    setX(reduced ? 0 : (kind === "done" ? 1 : -1) * window.innerWidth);
    timer.current = setTimeout(kind === "done" ? onDone : onSkip, reduced ? 150 : 220);
  };

  const down = (e: React.PointerEvent) => {
    if (exiting || (e.pointerType === "mouse" && e.button !== 0)) return;
    moved.current = false;
    g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, on: false };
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
    setX(dx);
    setReveal(dx > 0 ? "done" : (tier(dx) as "swap" | "skip" | null));
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId || !s.on) return;
    const a = tier(e.clientX - s.sx);
    if (a === "done" || a === "skip") fling(a);
    else if (a === "swap") {
      back();
      onSwap();
    } else back();
  };
  const back = () => {
    setMode("snap");
    setX(0);
    setReveal(null);
  };

  const macros = macroRow(meal.macros);
  // Feedback r1: macros are plain numbers on one line, no rings.
  const macroLine = [`${macros[0].value} kcal`, `${macros[1].value} protein`, `${macros[2].value} fat`, `${macros[3].value} fiber`].join(" · ");
  const meta = [PERIOD_LABEL[meal.period], meal.minutes ? `${meal.minutes} min` : null].filter(Boolean).join(" · ");
  const showActions = next || open;
  const rows = meal.ingredients.map((i) => splitIngredient(i.amount, i.name));
  const tap = () => {
    if (moved.current) moved.current = false;
    else onToggle(box.current?.querySelector<HTMLElement>("[data-meal-toggle]") ?? box.current!);
  };

  return (
    // Feedback r1: the <article> stays a direct child of the list (it holds the revealed action); an inner layer slides.
    <article
      ref={box}
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={back}
      className="relative rounded-[24px] text-ink select-none"
      style={{ touchAction: "pan-y" }}
    >
      {showing && (
        <div
          aria-hidden
          data-swipe-action={showing}
          key={showing}
          className={clsx("fade-in pointer-events-none absolute inset-0 flex items-center rounded-[24px] px-6 text-[17px] font-medium", REVEAL[showing].cls)}
        >
          {REVEAL[showing].label}
        </div>
      )}
      <div
        className="relative overflow-hidden rounded-[24px]"
        style={{
          backgroundColor: PERIOD_COLOR[meal.period],
          transform: `translate3d(${x}px,0,0)`,
          opacity: exiting ? 0 : 1,
          transition: mode === "drag" ? "none" : "transform 260ms cubic-bezier(0.23,1,0.32,1), opacity 220ms ease-out",
        }}
      >
        <button
          type="button"
          aria-expanded={open}
          data-meal-toggle={meal.id}
          onClick={tap}
          className="block w-full cursor-pointer rounded-none p-5 pb-3 text-left hover:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
        >
          <span className="block text-[13px] leading-5 text-grape">{meta}</span>
          <span data-meal-title className="mt-2 line-clamp-4 block text-[24px] leading-8 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">
            {meal.title}
          </span>
          {meal.leftoverOf && <span className="mt-1 block text-[13px] leading-5 text-grape">Leftover of {meal.leftoverOf}</span>}
          <span className="mt-2 block text-[13px] leading-5 text-grape tabular-nums">{macroLine}</span>
        </button>

        {/* Feedback r1: tapping the preview opens it too (the button above is the keyboard path). */}
        <div onClick={tap} className="cursor-pointer">
          {rows.length ? (
            <Ingredients items={rows} open={open} reduced={reduced} />
          ) : (
            <Collapse open={open} reduced={reduced}>
              <p className="mx-5 pt-3 pb-3 text-[13px] leading-5 text-grape">Ingredients appear in voice mode.</p>
            </Collapse>
          )}
        </div>

        <Collapse open={showActions} reduced={reduced}>
          <div className="px-5 pt-2 pb-5">
            <div className="flex gap-2">
              {/* Feedback r1b: less dusty grape on the cards: Made it is a pale pill, Swap and Skip are text-only. */}
              <button type="button" disabled={exiting} onClick={() => fling("done")} className={clsx(act, "flex-[1.4] bg-white/80 text-ink hover:bg-white")}>
                Made it
              </button>
              <button type="button" disabled={exiting} onClick={onSwap} className={clsx(act, "flex-1 bg-transparent text-grape hover:bg-black/[0.05]")}>
                Swap
              </button>
              <button type="button" disabled={exiting} onClick={() => fling("skip")} className={clsx(act, "flex-1 bg-transparent text-grape hover:bg-black/[0.05]")}>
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
      </div>
    </article>
  );
}
