"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import { VoiceLink } from "../voice/voice-link";
import { DetailTabs, type DetailTab } from "../detail-tabs";
import { PERIOD_COLOR, PERIOD_LABEL, type DeckMeal } from "@/lib/plan/types";
import { macroRow, splitIngredient } from "./format";

// Feedback r1: one glide curve and length for every open/close, matching the swipe snap.
const GLIDE = "duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)]";
const PREVIEW_LINES = 3; // Feedback r1: a closed card shows this many ingredient lines, fading out.
const FADE = 40; // px of the fade at the bottom of the preview

/*
 * Feedback r5: the swipe copies Apple's Reminders (reference she approved): the actions grow in beside the card, the
 * outer one first, and stay after you let go until one is tapped; a full swipe does the outer one. Her change: they
 * are as tall as the card, with the card's own corners, instead of small pills.
 */
const TILE = 88; // px, one action at rest
const GAP = 8; // px between the card and the actions
const REST = { left: 2 * (TILE + GAP), right: TILE + GAP };
const fullLeft = (w: number) => w * 0.68; // past here a release skips
const fullRight = (w: number) => w * 0.6; // past here a release is Made it
const DRAG_START = 10; // px of clear horizontal travel before a swipe is captured
const SNAP = "260ms cubic-bezier(0.23,1,0.32,1)";
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type SwipeSide = "left" | "right";

type Props = {
  meal: DeckMeal;
  next: boolean;
  open: boolean;
  reduced: boolean;
  cookHref: string;
  /** Which way this card is resting open, if it is. The deck owns it so only one card is open at a time. */
  swiped: SwipeSide | null;
  onSwiped(side: SwipeSide | null): void;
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

type Row = { amount: string; name: string; note: string | null };

/**
 * Feedback r1: closed, the ingredient list is clipped to its first few lines and fades out (a hint that a tap opens it);
 * open, it grows to its full height. The height is measured and animated, so the card glides instead of popping.
 * Feedback r5: open, it shows either tab, and glides between their heights too.
 */
function Details({ items, steps, tab, open, reduced, panelId, tabId }: { items: Row[]; steps: string[]; tab: DetailTab; open: boolean; reduced: boolean; panelId: string; tabId: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<{ preview: number; full: number } | null>(null);

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => {
      const lis = el.querySelectorAll("ul > li");
      const last = lis[Math.min(PREVIEW_LINES, lis.length) - 1];
      const full = el.offsetHeight;
      setH((c) => {
        // The preview is always ingredients; keep its height while Steps is showing.
        const preview = last ? last.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 4 : (c?.preview ?? 0);
        return c && c.preview === preview && c.full === full ? c : { preview, full };
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [items, tab]);

  const fade = items.length > PREVIEW_LINES && !!h;
  const px = h ? (open ? h.full : h.preview) : undefined;
  const glide = "320ms cubic-bezier(0.23,1,0.32,1)";
  const t = reduced ? "none" : `height ${glide}, mask-position ${glide}, -webkit-mask-position ${glide}`;
  // The mask is a tall image whose last FADE px go from opaque to clear. Closed, it sits so that fade is at the bottom edge; opening slides the fade out of view.
  const image = `linear-gradient(to bottom, #000 calc(100% - ${FADE}px), transparent)`;
  const size = `100% calc(100% + ${FADE}px)`;
  const at = `0 ${open ? 0 : -FADE}px`;
  const mask = fade
    ? { maskImage: image, WebkitMaskImage: image, maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat", maskSize: size, WebkitMaskSize: size, maskPosition: at, WebkitMaskPosition: at }
    : {};
  return (
    <div
      {...(open ? { role: "tabpanel", id: panelId, "aria-labelledby": tabId } : {})}
      className="overflow-hidden px-5"
      style={{ height: px, maxHeight: h ? undefined : PREVIEW_LINES * 28, transition: t, ...mask }}
    >
      {/* Feedback r1b: no hairline above the ingredients; a 12px gap keeps them a separate block. */}
      <div ref={inner} className="pt-3 pb-2">
        {tab === "ingredients" ? (
          items.length ? (
            <ul>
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
          ) : (
            open && <p className="py-1 text-[15px] leading-5 text-grape">No ingredients listed</p>
          )
        ) : steps.length ? (
          <ol>
            {steps.map((step, n) => (
              <li key={n} className="flex gap-3 py-1.5 text-[15px] leading-[22px]">
                <span aria-hidden className="w-4 shrink-0 text-grape tabular-nums">{n + 1}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-1 text-[15px] leading-5 text-grape">No steps listed</p>
        )}
      </div>
    </div>
  );
}

const ACTIONS = {
  done: { label: "Made it", cls: "bg-grape text-white" },
  swap: { label: "Swap", cls: "bg-sky-soft text-ink" },
  skip: { label: "Skip", cls: "bg-[#d1d1d6] text-ink" },
} as const;
type ActionKey = keyof typeof ACTIONS;

/** Where each action sits when the card is `x` px off its place (`w` wide). `armed`: a release would do the outer one. */
function tiles(x: number, w: number, armed: boolean): { key: ActionKey; size: number; offset: number; opacity: number }[] {
  const d = Math.abs(x);
  const room = Math.max(0, d - GAP);
  if (x > 0) return [{ key: "done", size: Math.min(room, w), offset: 0, opacity: clamp(room / TILE, 0, 1) }];
  if (armed) return [{ key: "skip", size: Math.min(room, w), offset: 0, opacity: 1 }, { key: "swap", size: 0, offset: Math.min(room, w), opacity: 0 }];
  // The outer one grows first, then the inner one between it and the card; further out, the outer stretches and the inner fades.
  const over = Math.max(0, d - REST.left);
  const skip = Math.min(room, TILE) + over;
  const swap = clamp(room - skip - GAP, 0, TILE);
  return [
    { key: "skip", size: skip, offset: 0, opacity: clamp(skip / TILE, 0, 1) },
    { key: "swap", size: swap, offset: skip + GAP, opacity: clamp(swap / TILE, 0, 1) * (1 - clamp(over / (fullLeft(w) - REST.left), 0, 1)) },
  ];
}

/** One meal as a solid coloured card. Tap to open it; swipe left for Swap and Skip, right for Made it. */
export function MealCard({ meal, next, open, reduced, cookHref, swiped, onSwiped, onToggle, onDone, onSkip, onSwap }: Props) {
  const [drag, setDrag] = useState<number | null>(null); // the card's offset while a finger is on it
  const [exit, setExit] = useState<"done" | "skip" | null>(null);
  const [folding, setFolding] = useState<number | null>(null); // the height it folds from once it has left
  const [live, setLive] = useState(false); // the actions are on screen (kept while the card glides back)
  const [w, setW] = useState(358);
  const [tabWanted, setTab] = useState<DetailTab>("ingredients");
  const g = useRef<{ id: number; sx: number; sy: number; base: number; on: boolean; last: { x: number; t: number }; v: number } | null>(null);
  const moved = useRef(false);
  const box = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const uid = useId();
  useEffect(() => () => clearTimeout(timer.current), []);

  const rest = swiped === "left" ? -REST.left : swiped === "right" ? REST.right : 0;
  const x = exit ? (reduced ? 0 : (exit === "done" ? 1 : -1) * (w + GAP * 2)) : (drag ?? rest);
  const armed = exit !== null || (drag !== null && (drag <= -fullLeft(w) || drag >= fullRight(w)));

  // Once the card is home again the actions leave the page.
  useEffect(() => {
    if (!live || x !== 0) return;
    const t = setTimeout(() => setLive(false), 280);
    return () => clearTimeout(t);
  }, [live, x]);

  const fling = (kind: "done" | "skip") => {
    if (exit) return;
    const el = box.current;
    if (el) setW(el.offsetWidth);
    setLive(true);
    setDrag(null);
    setExit(kind);
    timer.current = setTimeout(() => {
      if (kind === "done" || reduced || !el) return kind === "done" ? onDone() : onSkip();
      // Skip: the gap it leaves folds shut, instead of the list jumping up.
      setFolding(el.offsetHeight);
      requestAnimationFrame(() => requestAnimationFrame(() => setFolding(0)));
      timer.current = setTimeout(onSkip, 240);
    }, reduced ? 150 : 220);
  };

  const down = (e: React.PointerEvent) => {
    // An open card has its own buttons, and full-height actions beside it would be huge: no swipe there.
    moved.current = false;
    if (exit || open || (e.pointerType === "mouse" && e.button !== 0)) return;
    g.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, base: rest, on: false, last: { x: e.clientX, t: e.timeStamp }, v: 0 };
  };
  const at = (s: { sx: number; base: number }, clientX: number) => {
    const to = s.base + clientX - s.sx;
    // From a side that is already open, a swipe back stops at home rather than opening the other side.
    return s.base < 0 ? Math.min(0, to) : s.base > 0 ? Math.max(0, to) : to;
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
      setW(box.current?.offsetWidth ?? w);
      setLive(true);
    }
    const dt = e.timeStamp - s.last.t;
    if (dt > 0) s.v = (e.clientX - s.last.x) / dt;
    s.last = { x: e.clientX, t: e.timeStamp };
    setDrag(at(s, e.clientX));
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId || !s.on) return;
    const to = at(s, e.clientX);
    if (to <= -fullLeft(w)) return fling("skip");
    if (to >= fullRight(w)) return fling("done");
    // Half an action out, or a flick that way, opens it; a flick back closes it.
    const flick = Math.abs(s.v) > 0.4 && e.timeStamp - s.last.t < 60 ? Math.sign(s.v) : 0;
    const side: SwipeSide | null =
      to < 0 && flick <= 0 && (flick < 0 || to < -(s.base < 0 ? REST.left / 2 : TILE / 2)) ? "left"
      : to > 0 && flick >= 0 && (flick > 0 || to > TILE / 2) ? "right"
      : null;
    setDrag(null);
    onSwiped(side);
  };
  const cancel = () => {
    g.current = null;
    setDrag(null);
  };

  const macros = macroRow(meal.macros);
  // Feedback r1: macros are plain numbers on one line, no rings.
  const macroLine = [`${macros[0].value} kcal`, `${macros[1].value} protein`, `${macros[2].value} fat`, `${macros[3].value} fiber`].join(" · ");
  const meta = [PERIOD_LABEL[meal.period], meal.minutes ? `${meal.minutes} min` : null].filter(Boolean).join(" · ");
  const showActions = next || open;
  const rows = useMemo(() => meal.ingredients.map((i) => splitIngredient(i.amount, i.name)), [meal.ingredients]);
  const tab = open ? tabWanted : "ingredients";
  const tap = () => {
    if (moved.current) moved.current = false;
    else if (swiped) onSwiped(null);
    else onToggle(box.current?.querySelector<HTMLElement>("[data-meal-toggle]") ?? box.current!);
  };
  const run: Record<ActionKey, () => void> = {
    done: () => fling("done"),
    skip: () => fling("skip"),
    swap: () => {
      onSwiped(null);
      onSwap();
    },
  };
  const dragging = drag !== null;

  return (
    // Feedback r1: the <article> stays a direct child of the list (it holds the revealed actions); an inner layer slides.
    <article
      ref={box}
      data-meal-card={meal.id}
      aria-label={`${PERIOD_LABEL[meal.period]}: ${meal.title}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      className="relative rounded-[24px] text-ink select-none"
      style={{
        touchAction: "pan-y",
        ...(folding !== null ? { height: folding, marginBottom: folding ? 0 : -12, overflow: "hidden", transition: "height 220ms cubic-bezier(0.23,1,0.32,1), margin-bottom 220ms cubic-bezier(0.23,1,0.32,1)" } : null),
      }}
    >
      {live && folding === null &&
        tiles(x, w, armed).map((t) => (
          <button
            key={t.key}
            type="button"
            data-swipe-action={t.key}
            tabIndex={swiped ? 0 : -1}
            onClick={() => {
              if (moved.current) moved.current = false;
              else run[t.key]();
            }}
            className={clsx(
              "absolute inset-y-0 overflow-hidden rounded-[24px] text-[15px] font-medium whitespace-nowrap focus-visible:outline-ink",
              ACTIONS[t.key].cls,
            )}
            style={{
              width: t.size,
              [t.key === "done" ? "left" : "right"]: t.offset,
              opacity: t.opacity,
              pointerEvents: t.opacity < 0.5 ? "none" : undefined,
              transition: reduced ? "none" : dragging ? (Math.abs(x) > REST.left ? "width 120ms ease-out, opacity 120ms ease-out" : "none") : `width ${SNAP}, opacity ${SNAP}, right ${SNAP}, left ${SNAP}`,
            }}
          >
            {ACTIONS[t.key].label}
          </button>
        ))}
      <div
        className="relative overflow-hidden rounded-[24px]"
        style={{
          backgroundColor: PERIOD_COLOR[meal.period],
          transform: `translate3d(${x}px,0,0)`,
          opacity: exit ? 0 : 1,
          transition: dragging || reduced ? "none" : `transform ${SNAP}, opacity 220ms ease-out`,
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

        {/* The open card's voice button: in the corner beside the meal label, clear of the title, so nothing moves when it
            appears. Only the open card has one, since every orb on the page keeps animating. */}
        {open && (
          <VoiceLink href={`${cookHref}?listen=1`} label="Cook with voice" size={36} className="wheel-fade absolute top-2 right-2 size-11 focus-visible:outline-ink" />
        )}

        <Collapse open={open} reduced={reduced}>
          <DetailTabs label="Meal details" className="mx-5" tab={tab} onTab={setTab} panelId={`${uid}-panel`} idFor={(t) => `${uid}-${t}`} />
        </Collapse>

        {/* Feedback r1: tapping the preview opens it too (the button above is the keyboard path). Open, it's for reading: a tap there does nothing. */}
        <div onClick={open ? undefined : tap} className={open ? undefined : "cursor-pointer"}>
          <Details items={rows} steps={meal.steps} tab={tab} open={open} reduced={reduced} panelId={`${uid}-panel`} tabId={`${uid}-${tab}`} />
        </div>

        <Collapse open={showActions} reduced={reduced}>
          <div className="px-5 pt-2 pb-5">
            <div className="flex gap-2">
              {/* Feedback r1b: Made it is a pale pill. Feedback r6: Swap and Skip get a soft fill, so they read as buttons. */}
              <button type="button" disabled={exit !== null} onClick={run.done} className={clsx(act, "flex-[1.4] bg-white/80 text-ink hover:bg-white")}>
                Made it
              </button>
              <button type="button" disabled={exit !== null} onClick={run.swap} className={clsx(act, "flex-1 bg-grape/24 text-ink hover:bg-grape/30")}>
                Swap
              </button>
              <button type="button" disabled={exit !== null} onClick={run.skip} className={clsx(act, "flex-1 bg-grape/24 text-ink hover:bg-grape/30")}>
                Skip
              </button>
            </div>
          </div>
        </Collapse>
      </div>
    </article>
  );
}
