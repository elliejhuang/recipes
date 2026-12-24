"use client";

/**
 * Voice mode: one flat, full-screen cook view on a single background. The
 * recipe name and the close button sit at the top; the middle swipes between
 * Talk, Ingredients and Steps (every step listed, the current one highlighted;
 * scroll or tap to move on, and after the last step it starts again); the orb (tap to start or stop, hold to
 * talk) sits bottom right.
 * Voice only: no keyboard. Groceries are voice-only here too.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { buildIngredients, describeAmount } from "@/lib/cook/ingredients";
import type { CookActions, CookData } from "@/lib/cook/types";
import { applyEffect, restoreIngredients, interpret, recentForClaude, UNKNOWN_REPLY, type CookCtx } from "@/lib/voice/cook-engine";
import { primeChime, ring } from "@/lib/voice/chime";
import { forgetCook, loadCook, saveCook } from "@/lib/voice/cook-memory";
import { useVoice, type VoiceState } from "@/lib/voice/use-voice";
import css from "./cook.module.css";
import { Offline } from "@/components/offline";
import { Orb } from "./orb";

type Line = { id: number; heard: string; reply: string; ok: boolean };

const STATE_LABEL: Record<VoiceState, string> = {
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

const ICON = { size: 20, strokeWidth: 1.75 } as const;
const HOLD_MS = 350;
/** Where the current step rests, and how far down the list a step counts as "being read", in px. */
const STEP_TOP = 12;
const READ_LINE = 60;
const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function CookScreen({
  data,
  actions,
  preview = false,
}: {
  data: CookData;
  actions: CookActions;
  preview?: boolean;
}) {
  const router = useRouter();
  const [ctx, setCtx] = useState<CookCtx>(() => ({
    title: data.title,
    recipeServings: data.recipeServings,
    steps: data.steps,
    step: 0,
    ingredients: buildIngredients(data.slots),
    baseMacros: data.macros,
    groceries: data.groceries,
    today: data.today,
    pendingSwap: null,
    pendingFinish: false,
    focus: null,
    timerLeft: null,
    lastReply: null,
  }));
  const ctxRef = useRef(ctx);
  const [log, setLog] = useState<Line[]>([]);
  const logId = useRef(0);
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  const timerEndRef = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [timerDone, setTimerDone] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const voiceRef = useRef<ReturnType<typeof useVoice> | null>(null);
  /** The reply last put away by moving on to another step. */
  const [putAway, setPutAway] = useState(0);
  const [announced, setAnnounced] = useState(0);
  const ingRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const madeBtn = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  /* Feedback r6: the steps list drives the highlight. A hand scroll (finger, wheel, page keys) picks the step at the
     reading line near the top; a tap or a spoken "next" glides that step up to the line instead. */
  const stepsRef = useRef<HTMLDivElement>(null);
  /** True from a hand scroll until it settles, momentum included. A glide of ours never counts. */
  const handScroll = useRef(false);
  const lastScroll = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The step came from the scroll itself, so the list is already in the right place. */
  const fromScroll = useRef(false);
  useEffect(() => () => clearTimeout(settle.current), []);

  /* Only a region that actually scrolls joins the tab order. */
  useEffect(() => {
    const el = ingRef.current;
    if (!el) return;
    const check = () => setScrolls(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [ctx.ingredients]);

  /* The highlighted step glides to the top of the list. Only the list scrolls, never the pager. */
  useLayoutEffect(() => {
    const box = stepsRef.current;
    const li = box?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!box || !li) return;
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    box.scrollTo({
      top: box.scrollTop + li.getBoundingClientRect().top - box.getBoundingClientRect().top - STEP_TOP,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [ctx.step]);

  /* Room under the last step, so it can reach the reading line too. */
  useLayoutEffect(() => {
    const box = stepsRef.current;
    const ol = box?.querySelector<HTMLElement>("ol");
    const lastLi = ol?.lastElementChild as HTMLElement | null | undefined;
    if (!box || !ol || !lastLi) return;
    const fit = () => {
      ol.style.paddingBottom = `${Math.max(24, box.clientHeight - lastLi.offsetHeight - STEP_TOP)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    ro.observe(lastLi);
    return () => ro.disconnect();
  }, [ctx.steps]);

  /* "Mark as made?" takes focus when it appears and hands it back when it goes. */
  const asking = ctx.pendingFinish;
  useEffect(() => {
    if (asking) {
      returnTo.current = document.activeElement as HTMLElement | null;
      madeBtn.current?.focus();
    } else if (returnTo.current) {
      const t = returnTo.current;
      returnTo.current = null;
      if (t.isConnected) t.focus();
    }
  }, [asking]);

  const commit = (next: CookCtx, byScroll = false) => {
    if (next.step !== ctxRef.current.step) {
      fromScroll.current = byScroll;
      // Scrolling past steps isn't read out one by one; a tap or a spoken "next" is.
      if (!byScroll) setAnnounced(next.step);
      // A spoken or tapped step glides into place; what's left of a hand scroll mustn't pick another.
      if (!byScroll) handScroll.current = false;
    }
    ctxRef.current = next;
    setCtx(next);
  };

  const timerLeft = () =>
    timerEndRef.current === null ? null : Math.max(0, Math.ceil((timerEndRef.current - Date.now()) / 1000));

  async function doFinish() {
    if (preview) {
      setNote("Preview only. Nothing was saved.");
      commit({ ...ctxRef.current, pendingFinish: false });
      return;
    }
    setFinishing(true);
    try {
      await actions.finish(data.mealId);
      forgetCook(data.mealId);
      router.push(`/?cooked=${data.mealId}`);
    } catch {
      setFinishing(false);
      setNote("Couldn't save that. Try again.");
      commit({ ...ctxRef.current, pendingFinish: false });
    }
  }

  /** Asks Claude (Haiku) about the recipe; null if it's not set up, slow or fails. */
  async function askClaude(question: string, c: CookCtx, stop: AbortSignal): Promise<{ reply: string; ok: boolean }> {
    const no = (reply: string) => ({ reply, ok: false });
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10_000);
    stop.addEventListener("abort", () => ctrl.abort());
    try {
      const res = await fetch("/api/cook/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          question,
          title: c.title,
          servings: c.recipeServings,
          steps: c.steps,
          step: c.step,
          ingredients: c.ingredients.map((i) => i.line),
          recent: recentForClaude(log),
        }),
      });
      if (res.status === 503) return no("Claude isn't set up yet. I can still help with steps, amounts and timers.");
      if (!res.ok) return no("Something went wrong with that one. Try again.");
      const body = (await res.json()) as { reply?: unknown };
      return typeof body.reply === "string" && body.reply ? { reply: body.reply, ok: true } : no("I didn't get an answer. Try again.");
    } catch {
      return no(ctrl.signal.aborted ? "That took too long. Ask me again." : "I can't get online right now. Check your connection.");
    } finally {
      clearTimeout(t);
    }
  }

  /** One heard sentence in, one spoken reply out. */
  async function handle(text: string, stop: AbortSignal): Promise<string | null> {
    const base = { ...ctxRef.current, timerLeft: timerLeft() };
    const out = interpret(text, base);
    if (out.ignore) return null;
    if (out.reply === UNKNOWN_REPLY && !out.effects.length) {
      // The rules had nothing; ask Claude. Taps made while it thinks stay put.
      const { reply, ok } = await askClaude(text, base, stop);
      if (stop.aborted) return null;
      commit({ ...ctxRef.current, timerLeft: null, lastReply: reply });
      setLog((l) => [...l.slice(-5), { id: ++logId.current, heard: text, reply, ok }]);
      return reply;
    }
    let next = base;
    for (const e of out.effects) {
      next = applyEffect(next, e);
      if (e.type === "timer") {
        timerEndRef.current = Date.now() + e.seconds * 1000;
        setTimerEnd(timerEndRef.current);
        setNow(Date.now());
        setTimerDone(false);
      } else if (e.type === "cancel-timer") {
        timerEndRef.current = null;
        setTimerEnd(null);
        setTimerDone(false);
      } else if (e.type === "check") {
        actions.checkGroceries(e.ids, e.checked).catch(() => setNote("Couldn't update the grocery list."));
      } else if (e.type === "finish") {
        void doFinish();
      } else if (e.type === "pause-listening") {
        voiceRef.current?.pause();
      } else if (e.type === "stop-speaking") {
        voiceRef.current?.stopSpeaking();
      }
    }
    commit({ ...next, timerLeft: null, lastReply: out.reply || base.lastReply });
    if (out.reply) setLog((l) => [...l.slice(-5), { id: ++logId.current, heard: text, reply: out.reply, ok: out.ok }]);
    return out.reply || null;
  }

  const voice = useVoice((text, _source, stop) => handle(text, stop), ctx.ingredients.map((i) => i.name));
  useEffect(() => {
    voiceRef.current = voice;
  });

  /* ?listen=1 (the mic button on the deck): try to start listening on load.
     iOS wants a tap first; if it says no, the orb just waits to be tapped. */
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || !voice.canHear) return;
    if (new URLSearchParams(window.location.search).get("listen") !== "1") return;
    autoStarted.current = true;
    try {
      voice.start(true);
    } catch {
      /* Needs a tap. */
    }
  }, [voice]);

  /* The running timer ticks on screen and speaks when it's done. */
  useEffect(() => {
    if (timerEnd === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= timerEnd) {
        clearInterval(id);
        timerEndRef.current = null;
        setTimerEnd(null);
        setTimerDone(true);
        navigator.vibrate?.([200, 100, 200]);
        ring();
        // Said after the ring, not over it.
        setTimeout(() => {
          const v = voiceRef.current;
          if (v?.active) v.speak("Timer's done.");
        }, 1200);
      }
    }, 250);
    return () => clearInterval(id);
  }, [timerEnd]);

  /* A ring is easy to miss with the tap running: again at 12 and 24 seconds, until she dismisses it. */
  useEffect(() => {
    if (!timerDone) return;
    const again = [setTimeout(ring, 12_000), setTimeout(ring, 24_000)];
    return () => again.forEach(clearTimeout);
  }, [timerDone]);

  /* Her place, changed amounts and the timer survive leaving voice mode. Read after the first paint, since the server
     can't know them; nothing is written until that has happened. */
  const remembered = useRef(false);
  useEffect(() => {
    const m = loadCook(data.mealId);
    if (m) {
      const start = ctxRef.current;
      // A recipe she had scaled comes back the same size.
      const c = m.scale && m.scale !== 1 ? applyEffect(start, { type: "scale", factor: m.scale }) : start;
      commit({
        ...c,
        step: Math.min(Math.max(0, m.step), Math.max(0, c.steps.length - 1)),
        ingredients: restoreIngredients(c.ingredients, m.ingredients),
      });
      if (m.timerEnd !== null) {
        if (m.timerEnd > Date.now()) {
          timerEndRef.current = m.timerEnd;
          setTimerEnd(m.timerEnd);
          setNow(Date.now());
        } else {
          setTimerDone(true);
          ring();
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!remembered.current) {
      remembered.current = true;
      return;
    }
    if (!finishing) saveCook(data.mealId, { step: ctx.step, ingredients: ctx.ingredients, timerEnd, title: data.title, scale: ctx.recipeServings / data.recipeServings });
  }, [ctx.step, ctx.ingredients, ctx.recipeServings, timerEnd, finishing, data.mealId, data.title, data.recipeServings]);

  /* Keep the screen on while cooking. */
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    let gone = false;
    const request = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
        const got = (await nav.wakeLock?.request("screen")) ?? null;
        // Unmounted while the request was pending: nothing will release it later.
        if (gone) void got?.release();
        else lock = got;
      } catch {
        /* Not allowed, or not supported: the screen may dim, nothing breaks. */
      }
    };
    void request();
    const again = () => document.visibilityState === "visible" && void request();
    document.addEventListener("visibilitychange", again);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", again);
      void lock?.release();
    };
  }, []);

  /* Pager: Talk, Ingredients, Steps. Native scroll-snap; the dots follow the scroll. */
  const pagerRef = useRef<HTMLDivElement>(null);
  const [pageIx, setPageIx] = useState(0);
  const raf = useRef(0);
  const onPagerScroll = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = pagerRef.current;
      if (el && el.clientWidth) setPageIx(Math.min(2, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
    });
  };
  const showPage = (i: number) => {
    const el = pagerRef.current;
    if (el) el.scrollTo({ left: i * el.clientWidth });
  };
  const byHand = () => {
    handScroll.current = true;
  };
  const onStepsScroll = () => {
    lastScroll.current = performance.now();
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      handScroll.current = false;
    }, 150);
    const box = stepsRef.current;
    if (!box || !handScroll.current) return;
    const top = box.getBoundingClientRect().top;
    let at = 0;
    box.querySelectorAll("[data-step]").forEach((li, i) => {
      if (li.getBoundingClientRect().top - top <= READ_LINE) at = i;
    });
    if (at === ctxRef.current.step) return;
    commit({ ...ctxRef.current, step: at }, true);
  };
  const onStepsKey = (e: React.KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (by) {
      e.preventDefault();
      goStep(ctxRef.current.step + by);
    } else if ([" ", "PageDown", "PageUp", "Home", "End"].includes(e.key)) byHand();
  };
  /* A tap on the Steps page (under 10px and 300ms): on another step, that step;
     on the current one or empty space, the next, and after the last the first
     again. A tap that only stops a moving scroll does nothing else. */
  const tap = useRef<{ x: number; y: number; t: number; step: number | null } | null>(null);
  const stepTap = {
    onPointerDown: (e: React.PointerEvent) => {
      const target = e.target as HTMLElement;
      const li = target.closest<HTMLElement>("[data-step]");
      const stopping = handScroll.current && e.timeStamp - lastScroll.current < 120;
      tap.current = target.closest("button") || stopping ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp, step: li ? Number(li.dataset.step) : null };
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = tap.current;
      tap.current = null;
      if (!s || e.timeStamp - s.t >= 300 || Math.hypot(e.clientX - s.x, e.clientY - s.y) >= 10) return;
      const current = ctxRef.current.step;
      const count = ctxRef.current.steps.length;
      if (count) goStep(s.step !== null && s.step !== current ? s.step : (current + 1) % count);
    },
    onPointerCancel: () => {
      tap.current = null;
    },
  };
  const PAGES = ["Talk", "Ingredients", "Steps"] as const;

  const left = timerEnd === null ? 0 : Math.max(0, Math.ceil((timerEnd - now) / 1000));
  const last = log.at(-1);
  const heard = voice.interim || last?.heard || "";
  const lastStep = ctx.steps.length > 0 && ctx.step >= ctx.steps.length - 1;
  const byLength = [...ctx.ingredients].sort((a, b) => a.name.length - b.name.length);
  const countable = byLength.find((i) => !i.unit && i.quantity !== null);
  const sample = countable ? `how many ${countable.name.toLowerCase()}?` : `how much ${(byLength[0]?.name ?? "feta").toLowerCase()}?`;

  const goStep = (index: number) => {
    handScroll.current = false;
    setPutAway(logId.current);
    const i = Math.min(Math.max(0, index), Math.max(0, ctx.steps.length - 1));
    commit({ ...ctxRef.current, step: i });
  };

  /* One button, two gestures: a tap starts or stops hands-free, a press-and-hold is hold-to-talk. */
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; held: boolean }>({ timer: null, held: false });
  const orbProps = {
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      voice.unlock();
      press.current.held = false;
      press.current.timer = setTimeout(() => {
        press.current.held = true;
        voice.hold.down();
      }, HOLD_MS);
    },
    onPointerUp: () => {
      if (press.current.timer) clearTimeout(press.current.timer);
      if (press.current.held) voice.hold.up();
      else tapOrb();
    },
    onPointerCancel: () => {
      if (press.current.timer) clearTimeout(press.current.timer);
      if (press.current.held) voice.hold.up();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) {
        e.preventDefault();
        tapOrb();
      }
    },
  };

  /* While it talks, a tap only hushes it; a mic that went quiet is reopened; otherwise the tap is on or off. */
  function tapOrb() {
    primeChime();
    if (voice.state === "speaking") voice.stopSpeaking();
    else if (voice.deaf) voice.restartListening();
    else if (voice.active) voice.pause();
    else voice.start();
  }

  /* The reply, on the pages that don't already show it. A step read aloud is already highlighted on Steps. */
  const reading = last !== undefined && ctx.steps.length > 0 && last.reply === `Step ${ctx.step + 1} of ${ctx.steps.length}. ${ctx.steps[ctx.step]}`;
  const caption =
    pageIx === 0 ? null : voice.interim ? null : voice.state === "thinking" ? "One sec…" : last && last.id > putAway && !(reading && pageIx === 2) ? last.reply : null;

  const hint = !voice.canHear
    ? "Voice isn't available in this browser. Try Safari or Chrome."
    : voice.error
    ? voice.error
    : voice.holding
      ? "Release to send"
      : voice.state !== "idle"
        ? STATE_LABEL[voice.state]
        : voice.active
          ? `Try: ${sample}`
          : "Tap the orb to start, or hold to talk";

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-paper text-ink">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-md flex-col">
        {/* Top: the recipe on the left, the timer and the way out on the right. */}
        <div className="shrink-0 pt-[calc(12px+env(safe-area-inset-top))]">
          <Offline cooking />
        </div>
        <header className="flex items-start gap-2 px-6">
          <h1 className="line-clamp-2 min-w-0 flex-1 pt-2 text-[20px] font-semibold leading-7 tracking-[-0.01em] [overflow-wrap:anywhere]">
            {data.title}
          </h1>
          {timerEnd !== null || timerDone ? (
            <div className={clsx("flex shrink-0 items-center", css.fresh)}>
              {timerOpen && !timerDone && (
                <button
                  type="button"
                  onClick={() => {
                    timerEndRef.current = null;
                    setTimerEnd(null);
                    setTimerOpen(false);
                  }}
                  className="h-11 rounded-full px-3 text-[15px] leading-5 text-grape hover:bg-black/[0.05]"
                >
                  Stop
                </button>
              )}
              <button
                type="button"
                aria-label={timerDone ? "Dismiss timer" : "Timer, tap for options"}
                onClick={() => {
                  if (timerDone) setTimerDone(false);
                  else setTimerOpen((o) => !o);
                }}
                className="h-11 rounded-full bg-lemon px-4 text-[15px] font-medium leading-5 tabular-nums"
              >
                {timerDone ? "Time's up" : fmtClock(left)}
              </button>
            </div>
          ) : null}
          <Link
            href="/"
            aria-label="Close voice mode"
            className="-mr-3 flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-black/[0.05]"
          >
            <X {...ICON} />
          </Link>
        </header>

        {/* Only the middle swipes: Talk, Ingredients, Steps. */}
        <div
          ref={pagerRef}
          role="region"
          aria-roledescription="carousel"
          aria-label="Voice pages"
          onScroll={onPagerScroll}
          className="flex min-h-[160px] flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden"
        >
          <div role="group" aria-label="Talk" className="h-full w-full shrink-0 snap-start snap-always overflow-y-auto px-6 pb-4 pt-5">
            {heard ? (
              <>
                <p className="text-[13px] font-medium leading-5 text-secondary">You said</p>
                <p className="mb-5 text-[17px] leading-6 text-grape [overflow-wrap:anywhere]">{heard}</p>
                {!voice.interim && last && (
                  <p key={last.id} className={clsx("text-[28px] font-medium leading-[1.25] tracking-[-0.015em] [overflow-wrap:anywhere]", last.ok ? "text-ink" : "text-grape", css.fresh)}>
                    {last.reply}
                  </p>
                )}
              </>
            ) : (
              <p className="pt-4 text-[28px] leading-[1.3] text-grape">Ask anything. Try “what’s next?” or “{sample}”</p>
            )}
          </div>

          <div role="group" aria-label="Ingredients" className="h-full w-full shrink-0 snap-start snap-always">
            <div role="region" aria-label="Ingredients" ref={ingRef} tabIndex={scrolls ? 0 : undefined} className={clsx("h-full overflow-y-auto px-6 pb-4 pt-5", css.fade)}>
              <h2 className="mb-1 text-[13px] font-medium leading-5 text-grape">Ingredients</h2>
              {ctx.ingredients.length === 0 && <p className="py-2.5 text-[16px] leading-6 text-grape">Ingredients not listed</p>}
              <ul>
                {ctx.ingredients.map((ing) => {
                  const a = describeAmount(ing);
                  const was = describeAmount({ ...ing, line: ing.original.line, quantity: ing.original.quantity, unit: ing.original.unit });
                  const changed = ing.line !== ing.original.line || ing.quantity !== ing.original.quantity || ing.unit !== ing.original.unit;
                  return (
                    <li key={ing.id} className="flex items-baseline gap-4 py-2">
                      <span key={a.primary + ing.name} className={clsx("min-w-[104px] shrink-0 whitespace-nowrap text-[17px] font-medium leading-6 tabular-nums", css.pop)}>
                        {a.primary}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[17px] leading-6 [overflow-wrap:anywhere]">{ing.name}</span>
                        {(a.secondary || changed) && (
                          <span className="block text-[13px] leading-5 text-grape">
                            {[a.secondary, changed && `was ${was.primary}`].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <div role="group" aria-label="Steps" {...stepTap} className="relative flex h-full w-full shrink-0 snap-start snap-always select-none flex-col overflow-hidden pt-5">
            {ctx.steps.length > 0 ? (
              <>
                <h2 className="px-6 text-[15px] font-medium leading-5 tabular-nums">
                  Step {ctx.step + 1} <span className="font-normal text-grape">of {ctx.steps.length}</span>
                </h2>
                <p aria-live="polite" aria-atomic="true" className="sr-only">
                  Step {announced + 1}: {ctx.steps[announced]}
                </p>
                <div
                  ref={stepsRef}
                  role="region"
                  aria-label="All steps"
                  tabIndex={0}
                  onScroll={onStepsScroll}
                  onTouchMove={byHand}
                  onWheel={byHand}
                  onKeyDown={onStepsKey}
                  className={clsx("mt-2 min-h-0 flex-1 overflow-y-auto px-2 [overflow-anchor:none]", css.edges)}
                >
                  <ol role="list" className="pb-6 pt-3">
                    {ctx.steps.map((text, i) => (
                      <li
                        key={i}
                        data-step={i}
                        // For screen readers, which activate without a pointer. Not a button (she asked for none here): touch goes
                        // through stepTap, arrow keys through the list.
                        onClick={(e) => e.detail === 0 && goStep(i)}
                        aria-current={i === ctx.step ? "step" : undefined}
                        className={clsx(
                          // One size for every step: only colour marks the current one, so nothing shifts while scrolling.
                          "cursor-pointer rounded-2xl px-4 py-3.5 text-[24px] leading-8 tracking-[-0.01em] transition-colors duration-200 [overflow-wrap:anywhere]",
                          i === ctx.step ? "bg-[#efebc0] text-ink" : "text-secondary",
                        )}
                      >
                        {text}
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            ) : (
              <p className="px-6 text-[16px] leading-6 text-grape">No steps listed</p>
            )}
          </div>
        </div>

        {caption && (
          <div data-voice-caption className={clsx("mx-4 mt-2 max-h-[30dvh] shrink-0 overflow-y-auto rounded-[20px] bg-card px-4 py-3", css.fresh)}>
            <p className="text-[18px] leading-6 font-medium [overflow-wrap:anywhere]">{caption}</p>
          </div>
        )}

        {/* Page dots. */}
        <div role="group" aria-label="Pages" className="flex justify-center">
          {PAGES.map((n, i) => (
            <button key={n} type="button" aria-label={`Show ${n} page`} aria-current={pageIx === i ? "true" : undefined} onClick={() => showPage(i)} className="flex h-11 w-6 items-center justify-center">
              <span className={clsx("block size-2 rounded-full", pageIx === i ? "bg-grape" : "bg-grape/25")} />
            </button>
          ))}
        </div>

        {/* Bottom row: status on the left, the orb on the right. */}
        <div className="relative flex items-center justify-between gap-3 pb-[calc(12px+env(safe-area-inset-bottom))] pl-4 pr-3 pt-1">
          {ctx.pendingFinish && (
            <div
              role="alertdialog"
              aria-label="Mark as made?"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  commit({ ...ctxRef.current, pendingFinish: false });
                }
              }}
              className={clsx(
                "absolute inset-x-4 bottom-full z-10 mb-2 flex items-center justify-between rounded-[20px] border border-black/10 bg-paper p-3 pl-5 shadow-[0_8px_32px_rgba(0,0,0,0.08)]",
                css.sheet,
              )}
            >
              <span className="text-[16px] leading-6">Mark as made?</span>
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => commit({ ...ctxRef.current, pendingFinish: false })}
                  className="h-11 rounded-full px-4 text-[16px] leading-6 hover:bg-black/[0.05]"
                >
                  Not yet
                </button>
                <button
                  ref={madeBtn}
                  type="button"
                  disabled={finishing}
                  onClick={() => void doFinish()}
                  className="h-11 rounded-full bg-grape px-4 text-[16px] font-medium leading-6 text-white"
                >
                  Made it
                </button>
              </span>
            </div>
          )}

          <div className="flex min-w-0 flex-1 flex-col items-start gap-1 pl-2">
            <div aria-live="polite" className="min-h-5 text-[13px] leading-5 text-grape">
              {voice.deaf && voice.state === "listening" ? <span className="block text-[20px] leading-7 font-semibold text-ink">Tap to talk</span> : !voice.unheard && hint}
              {voice.unheard && <span className="block text-[15px] leading-5 text-ink">No sound? Turn off Silent mode and check the volume.</span>}
              {note && <span className="block">{note}</span>}
            </div>
            {(lastStep || ctx.steps.length === 0) && (
              <button
                type="button"
                disabled={finishing}
                onClick={() => void doFinish()}
                className="h-11 shrink-0 rounded-full bg-grape px-5 text-[15px] font-medium leading-5 text-white"
              >
                Made it
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!voice.canHear}
            aria-label={voice.active ? "Stop listening (hold to talk)" : "Start listening (hold to talk)"}
            className="flex size-[88px] shrink-0 touch-none select-none items-center justify-center rounded-full disabled:opacity-40"
            onContextMenu={(e) => e.preventDefault()}
            {...orbProps}
          >
            <Orb state={voice.state} readLevel={voice.readLevel} size={72} />
          </button>
        </div>
      </div>
    </div>
  );
}
