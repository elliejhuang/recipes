"use client";

/**
 * Voice mode: one flat, full-screen cook view on a single background. The
 * recipe name and the close button sit at the top; the middle swipes between
 * Talk, Ingredients and Steps (every step listed, the current one highlighted;
 * scroll or tap to move it on, and after the last step it starts again); the orb sits bottom right: one tap and it
 * keeps listening, taking a turn to speak, until it is tapped again.
 * Voice only: no keyboard. Groceries are voice-only here too.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { clsx } from "clsx";
import { buildIngredients, describeAmount, swapsOf } from "@/lib/cook/ingredients";
import type { CookActions, CookData } from "@/lib/cook/types";
import { applyEffect, restoreIngredients, interpret, isSettled, recentForClaude, UNKNOWN_REPLY, type CookCtx } from "@/lib/voice/cook-engine";
import { primeChime, ring } from "@/lib/voice/chime";
import { forgetCook, loadCook, saveCook } from "@/lib/voice/cook-memory";
import { isNativeApp, useVoice, type VoiceState } from "@/lib/voice/use-voice";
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
/** The least scrolling, in px, that moves the highlight on by one step. */
const STEP_SCROLL = 84;
/** Type sizes for the steps, [size, line height] in px: the largest that lets the whole recipe fit, else the first. */
const STEP_TYPE = [[24, 32], [22, 30], [20, 28]] as const;
/** Largest and smallest type for the ingredients, in px. A line too long for the smallest wraps instead of shrinking the rest. */
const ING_TYPE = { most: 26, least: 22 } as const;
const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function CookScreen({
  data,
  actions,
  preview = false,
  closeHref = "/",
}: {
  data: CookData;
  actions: CookActions;
  preview?: boolean;
  /** Where the close button goes. */
  closeHref?: string;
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
  const [announced, setAnnounced] = useState(0);
  const ingRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const madeBtn = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  /* Feedback r9: the steps stay put and scrolling moves the highlight. The box scrolls an empty track; the list is
     pinned over it and only shifts when it is taller than the screen, just enough to keep the current step in view.
     Scrolling by hand picks the step; a tap or a spoken "next" moves the track to match. */
  const stepsRef = useRef<HTMLDivElement>(null);
  /** Per step: where the track is scrolled to (`at`) and how far the list is shifted up (`shift`). */
  const stops = useRef<{ at: number; shift: number }[]>([]);
  /** True from a hand scroll until it settles, momentum included. A glide of ours never counts. */
  const handScroll = useRef(false);
  const lastScroll = useRef(0);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The step came from the scroll itself, so the list is already in the right place. */
  const fromScroll = useRef(false);
  useEffect(() => () => clearTimeout(settle.current), []);

  /* The ingredients are as large as they can be with each on one line. Only a list that then scrolls joins the tab order. */
  useLayoutEffect(() => {
    const el = ingRef.current;
    const list = el?.querySelector<HTMLElement>("ul");
    if (!el || !list) return;
    const fit = () => {
      const lines = [...list.querySelectorAll<HTMLElement>("[data-line]")];
      if (lines.length && list.clientWidth) {
        const fits = (line: HTMLElement) => line.offsetWidth <= list.clientWidth;
        // Set on the list, so wrapping rules must not go on the lines. With both, a line reports its full width.
        list.style.whiteSpace = "nowrap";
        list.style.overflowWrap = "normal";
        let size: number = ING_TYPE.least;
        list.style.fontSize = `${size}px`;
        const short = lines.filter(fits);
        for (size = ING_TYPE.most; size > ING_TYPE.least; size--) {
          list.style.fontSize = `${size}px`;
          if (short.every(fits)) break;
        }
        list.style.fontSize = `${size}px`;
        list.style.whiteSpace = "";
        list.style.overflowWrap = "";
      }
      setScrolls(el.scrollHeight > el.clientHeight + 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(list);
    return () => ro.disconnect();
  }, [ctx.ingredients]);

  /** Shifts the pinned list to suit how far the track is scrolled. */
  const placeSteps = () => {
    const box = stepsRef.current;
    const ol = box?.querySelector<HTMLElement>("ol");
    const all = stops.current;
    if (!box || !ol || !all.length) return;
    const y = box.scrollTop;
    const i = Math.max(0, all.findLastIndex((s) => s.at <= y));
    const [a, b] = [all[i], all[i + 1] ?? all[i]];
    const part = b.at > a.at ? Math.min(1, Math.max(0, (y - a.at) / (b.at - a.at))) : 0;
    ol.style.transform = `translate3d(0,${-(a.shift + (b.shift - a.shift) * part)}px,0)`;
  };

  /* Measure the steps: how far the list has to shift for each one, and how long the track is. */
  useLayoutEffect(() => {
    const box = stepsRef.current;
    const ol = box?.querySelector<HTMLElement>("ol");
    const pin = ol?.parentElement;
    const track = pin?.parentElement;
    if (!box || !ol || !pin || !track) return;
    const fit = () => {
      const view = box.clientHeight;
      if (!view) return;
      const type = ([size, line]: readonly [number, number]) => {
        ol.style.fontSize = `${size}px`;
        ol.style.lineHeight = `${line}px`;
        return ol.offsetHeight <= view;
      };
      if (!STEP_TYPE.some(type)) type(STEP_TYPE[0]);
      const most = Math.max(0, ol.offsetHeight - view);
      let at = 0;
      let before = 0;
      stops.current = [...ol.querySelectorAll<HTMLElement>("[data-step]")].map((li, i) => {
        // In the middle, or from its first line when it is taller than the screen.
        const shift = Math.min(most, Math.max(0, li.offsetTop - Math.max(12, (view - li.offsetHeight) / 2)));
        // The list never moves faster than the finger.
        if (i) at += Math.max(STEP_SCROLL, shift - before);
        before = shift;
        return { at, shift };
      });
      pin.style.height = `${view}px`;
      track.style.height = `${view + at}px`;
      if (!handScroll.current) box.scrollTo({ top: stops.current[ctxRef.current.step]?.at ?? 0, behavior: "instant" });
      placeSteps();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    ro.observe(ol);
    return () => ro.disconnect();
  }, [ctx.steps]);

  /* A tapped or spoken step moves the track to it. Only the steps box scrolls, never the pager. */
  useLayoutEffect(() => {
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    stepsRef.current?.scrollTo({
      top: stops.current[ctx.step]?.at ?? 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [ctx.step]);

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
          ingredients: c.ingredients.map((i) => {
            const swaps = swapsOf(i);
            return (swaps.length ? `${i.line} [saved swaps: ${swaps.join("; ")}]` : i.line).slice(0, 300);
          }),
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

  /* A question for Claude, asked while the phone was still waiting to be sure she had finished. */
  const early = useRef<{ text: string; stop: AbortController; answer: ReturnType<typeof askClaude> } | null>(null);
  useEffect(() => () => early.current?.stop.abort(), []);
  function askEarly(text: string) {
    if (early.current?.text === text || text.trim().split(/\s+/).length < 4) return;
    const base = { ...ctxRef.current, timerLeft: timerLeft() };
    const out = interpret(text, base);
    if (out.reply !== UNKNOWN_REPLY || out.effects.length) return;
    early.current?.stop.abort();
    const stop = new AbortController();
    early.current = { text, stop, answer: askClaude(text, base, stop.signal) };
  }
  /** The early answer if it was to exactly this question; otherwise a new one. */
  function askedClaude(text: string, c: CookCtx, stop: AbortSignal) {
    const e = early.current;
    early.current = null;
    if (e?.text !== text) {
      e?.stop.abort();
      return askClaude(text, c, stop);
    }
    stop.addEventListener("abort", () => e.stop.abort());
    return e.answer;
  }

  /** One heard sentence in, one spoken reply out. */
  async function handle(text: string, stop: AbortSignal): Promise<string | null> {
    const base = { ...ctxRef.current, timerLeft: timerLeft() };
    const out = interpret(text, base);
    if (out.ignore) return null;
    if (out.reply === UNKNOWN_REPLY && !out.effects.length) {
      // The rules had nothing; ask Claude. Taps made while it thinks stay put.
      const { reply, ok } = await askedClaude(text, base, stop);
      if (stop.aborted) return null;
      // "In grams" after this is about Claude's answer, not the ingredient asked for before it.
      commit({ ...ctxRef.current, timerLeft: null, lastReply: reply, focus: ok ? null : ctxRef.current.focus });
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

  const voice = useVoice((text, _source, stop) => handle(text, stop), {
    hints: ctx.ingredients.map((i) => i.name),
    settled: (text) => isSettled(text, ctxRef.current),
    onPause: askEarly,
  });
  useEffect(() => {
    voiceRef.current = voice;
  });

  /* The first question for Claude shouldn't also wait for the server to wake up. */
  const talking = voice.active;
  useEffect(() => {
    if (talking && isNativeApp()) fetch("/api/cook/ask").catch(() => {});
  }, [talking]);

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
  /* Feedback r9: on the phone a swipe could come to rest past the page, with the text against the screen's edge. Once
     the pager is still and no finger is on it, put it squarely on a page. */
  const touching = useRef(false);
  const squareTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(squareTimer.current), []);
  const squareUp = () => {
    clearTimeout(squareTimer.current);
    squareTimer.current = setTimeout(() => {
      const el = pagerRef.current;
      if (!el || !el.clientWidth || touching.current) return;
      const left = Math.round(el.scrollLeft / el.clientWidth) * el.clientWidth;
      if (Math.abs(el.scrollLeft - left) > 1) el.scrollTo({ left, behavior: "instant" });
    }, 160);
  };
  const pagerTouch = (e: React.TouchEvent) => {
    touching.current = e.touches.length > 0;
    if (!touching.current) squareUp();
  };
  const onPagerScroll = () => {
    squareUp();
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
    placeSteps();
    const box = stepsRef.current;
    if (!box || !handScroll.current) return;
    // Halfway to the next step's place, the highlight moves on to it.
    const all = stops.current;
    const at = Math.max(0, all.findLastIndex((s, i) => i === 0 || box.scrollTop >= (all[i - 1].at + s.at) / 2));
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
    const i = Math.min(Math.max(0, index), Math.max(0, ctx.steps.length - 1));
    commit({ ...ctxRef.current, step: i });
  };

  /* While it talks, a tap only hushes it; a mic that went quiet is reopened; otherwise the tap is on or off. */
  function tapOrb() {
    primeChime();
    if (voice.state === "speaking") voice.stopSpeaking();
    else if (voice.deaf) voice.restartListening();
    else if (voice.active) voice.pause();
    else voice.start();
  }

  const hint = !voice.canHear
    ? "Voice isn't available in this browser. Try Safari or Chrome."
    : voice.error
    ? voice.error
    : voice.state !== "idle"
      ? STATE_LABEL[voice.state]
      : voice.active
        ? `Try: ${sample}`
        : "Tap the orb to start";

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
                  className="h-11 rounded-btn px-3 text-[15px] leading-5 text-grape hover:bg-black/[0.05]"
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
                className="h-11 rounded-btn bg-lemon px-4 text-[15px] font-medium leading-5 tabular-nums"
              >
                {timerDone ? "Time's up" : fmtClock(left)}
              </button>
            </div>
          ) : null}
          <Link
            href={closeHref}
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
          onTouchStart={pagerTouch}
          onTouchEnd={pagerTouch}
          onTouchCancel={pagerTouch}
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
            <div role="region" aria-label="Ingredients" ref={ingRef} tabIndex={scrolls ? 0 : undefined} className={clsx("relative flex h-full flex-col overflow-x-hidden overflow-y-auto px-6 pb-6 pt-5", css.fade)}>
              {/* No label on screen (feedback r11); VoiceOver still gets a heading to jump to, as on Steps. */}
              <h2 className="sr-only">Ingredients</h2>
              {ctx.ingredients.length === 0 ? (
                <p className="m-auto text-[16px] leading-6 text-grape">Ingredients not listed</p>
              ) : (
                <ul role="list" className="my-auto text-balance text-center text-[22px] leading-[1.25] tracking-[-0.01em] [overflow-wrap:anywhere]">
                  {ctx.ingredients.map((ing) => {
                    const a = describeAmount(ing);
                    const was = describeAmount({ ...ing, line: ing.original.line, quantity: ing.original.quantity, unit: ing.original.unit });
                    const changed = ing.line !== ing.original.line || ing.quantity !== ing.original.quantity || ing.unit !== ing.original.unit;
                    return (
                      <li key={ing.id} className="py-1.5">
                        <span data-line key={a.primary + ing.name} className={clsx("inline-block", css.pop)}>
                          {a.primary !== "–" && <span className="font-medium tabular-nums">{a.primary} </span>}
                          <span>{ing.name}</span>
                        </span>
                        {(a.secondary || changed) && (
                          <span className="block text-[13px] leading-5 tracking-normal text-grape">
                            {[a.secondary, changed && `was ${was.primary}`].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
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
                  <div>
                    <div className="sticky top-0 overflow-clip">
                      <ol role="list" className="relative pb-3 pt-3 text-[24px] leading-8 will-change-transform">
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
                              "cursor-pointer rounded-2xl px-4 py-3 tracking-[-0.01em] transition-colors duration-200 [overflow-wrap:anywhere]",
                              i === ctx.step ? "bg-[#efebc0] text-ink" : "text-secondary",
                            )}
                          >
                            {text}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <p className="px-6 text-[16px] leading-6 text-grape">No steps listed</p>
            )}
          </div>
        </div>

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
                  className="h-11 rounded-btn px-4 text-[16px] leading-6 hover:bg-black/[0.05]"
                >
                  Not yet
                </button>
                <button
                  ref={madeBtn}
                  type="button"
                  disabled={finishing}
                  onClick={() => void doFinish()}
                  className="h-11 rounded-btn bg-grape px-4 text-[16px] font-medium leading-6 text-white"
                >
                  Made it
                </button>
              </span>
            </div>
          )}

          <div className="flex min-w-0 flex-1 flex-col items-start gap-1 pl-2">
            <div aria-live="polite" className="min-h-7 text-[15px] leading-5 text-grape">
              {voice.deaf && voice.state === "listening" ? <span className="block text-[20px] leading-7 font-semibold text-ink">Tap to talk</span> : !voice.unheard && (hint === STATE_LABEL[voice.state] ? <span className={clsx("block text-[20px] leading-7", voice.state === "listening" ? "font-semibold text-ink" : "font-medium")}>{hint}</span> : hint)}
              {voice.unheard && <span className="block text-[15px] leading-5 text-ink">No sound? Turn off Silent mode and check the volume.</span>}
              {voice.unheard && voice.unheardWhy && <span className="block">{voice.unheardWhy}</span>}
              {note && <span className="block">{note}</span>}
            </div>
            {(lastStep || ctx.steps.length === 0) && (
              <button
                type="button"
                disabled={finishing}
                onClick={() => void doFinish()}
                className="h-11 shrink-0 rounded-btn bg-grape px-5 text-[15px] font-medium leading-5 text-white"
              >
                Made it
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={!voice.canHear}
            aria-label={voice.active ? "Stop listening" : "Start listening"}
            className="flex size-[88px] shrink-0 touch-manipulation select-none items-center justify-center rounded-full disabled:opacity-40"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={voice.unlock}
            onClick={tapOrb}
          >
            <Orb state={voice.state} readLevel={voice.readLevel} size={72} />
          </button>
        </div>
      </div>
    </div>
  );
}
