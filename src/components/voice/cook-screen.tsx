"use client";

/**
 * Voice mode: a light, full-screen cook view. The ingredients are the hero, in
 * big type, with the current step right under them. A compact dock holds the
 * orb (tap to start or stop, hold to talk), the last thing said, and a
 * keyboard for when talking isn't an option. Groceries are voice-only here.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Keyboard, Send, X } from "lucide-react";
import { clsx } from "clsx";
import { buildIngredients, describeAmount } from "@/lib/cook/ingredients";
import type { CookActions, CookData } from "@/lib/cook/types";
import { applyEffect, interpret, type CookCtx } from "@/lib/voice/cook-engine";
import { useVoice, type VoiceState } from "@/lib/voice/use-voice";
import css from "./cook.module.css";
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
  const [typing, setTyping] = useState(false);
  const typeBtn = useRef<HTMLButtonElement>(null);
  const closeTyping = () => {
    setTyping(false);
    setTimeout(() => typeBtn.current?.focus(), 0);
  };
  const [typed, setTyped] = useState("");
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  const timerEndRef = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [timerDone, setTimerDone] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const voiceRef = useRef<ReturnType<typeof useVoice> | null>(null);
  const ingRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const madeBtn = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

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

  const commit = (next: CookCtx) => {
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
      router.push(`/?cooked=${data.mealId}`);
    } catch {
      setFinishing(false);
      setNote("Couldn't save that. Try again.");
      commit({ ...ctxRef.current, pendingFinish: false });
    }
  }

  /** One heard (or typed) sentence in, one spoken reply out. */
  function handle(text: string): string | null {
    const base = { ...ctxRef.current, timerLeft: timerLeft() };
    const out = interpret(text, base);
    if (out.ignore) return null;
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
      } else if (e.type === "stop-speaking") {
        voiceRef.current?.stopSpeaking();
      }
    }
    commit({ ...next, timerLeft: null, lastReply: out.reply || base.lastReply });
    if (out.reply) setLog((l) => [...l.slice(-5), { id: ++logId.current, heard: text, reply: out.reply, ok: out.ok }]);
    return out.reply || null;
  }

  const voice = useVoice((text) => handle(text));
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
        const v = voiceRef.current;
        if (v?.active) v.speak("Timer's done.");
      }
    }, 250);
    return () => clearInterval(id);
  }, [timerEnd]);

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

  /* The last reply fades a few seconds after it has been spoken. */
  const [fadedId, setFadedId] = useState(0);
  const [stepOpen, setStepOpen] = useState(false);
  useEffect(() => {
    const id = log.at(-1)?.id;
    if (!id || voice.state === "speaking" || voice.state === "thinking" || voice.interim) return;
    const t = setTimeout(() => setFadedId(id), 5000);
    return () => clearTimeout(t);
  }, [log, voice.state, voice.interim]);
  const left = timerEnd === null ? 0 : Math.max(0, Math.ceil((timerEnd - now) / 1000));
  const last = log.at(-1);
  const lastStep = ctx.steps.length > 0 && ctx.step >= ctx.steps.length - 1;
  const byLength = [...ctx.ingredients].sort((a, b) => a.name.length - b.name.length);
  const countable = byLength.find((i) => !i.unit && i.quantity !== null);
  const sample = countable ? `how many ${countable.name.toLowerCase()}?` : `how much ${(byLength[0]?.name ?? "feta").toLowerCase()}?`;

  const goStep = (index: number) => {
    const i = Math.min(Math.max(0, index), Math.max(0, ctx.steps.length - 1));
    commit({ ...ctxRef.current, step: i });
  };

  const submitTyped = (e: React.FormEvent) => {
    e.preventDefault();
    const t = typed.trim();
    if (!t) return;
    setTyped("");
    voice.submit(t);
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
      else if (voice.active) voice.pause();
      else voice.start();
    },
    onPointerCancel: () => {
      if (press.current.timer) clearTimeout(press.current.timer);
      if (press.current.held) voice.hold.up();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) {
        e.preventDefault();
        if (voice.active) voice.pause();
        else voice.start();
      }
    },
  };

  const hint = voice.error
    ? voice.error
    : voice.holding
      ? "Release to send"
      : voice.state !== "idle"
        ? STATE_LABEL[voice.state]
        : voice.active
          ? `Try: ${sample}`
          : last
            ? "Tap to start, or hold to talk"
            : `Tap to start, or hold to talk`;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-paper text-ink">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-md flex-col">
        {/* Header: the one way out, a quiet label, the timer. */}
        <header className="flex items-center gap-3 px-6 pt-[calc(8px+env(safe-area-inset-top))]">
          <Link
            href="/"
            aria-label="Close voice mode"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-stone text-ink hover:bg-pill"
          >
            <X {...ICON} />
          </Link>
          <span className="flex flex-1 items-center gap-2 text-[13px] leading-5 text-secondary">
            <span aria-hidden="true" className={clsx("size-2 rounded-full bg-[#7b7dff]", voice.active ? css.live : "opacity-40")} />
            Voice mode
          </span>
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
                  className="h-11 rounded-full px-4 text-[16px] leading-6 text-secondary hover:bg-stone"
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
                className="h-11 rounded-full bg-stone px-4 text-[16px] font-medium leading-6 tabular-nums hover:bg-pill"
              >
                {timerDone ? "Time's up" : fmtClock(left)}
                {!timerDone && <span className="ml-2 text-[13px] font-normal text-secondary">Stop</span>}
              </button>
            </div>
          ) : null}
        </header>

        {/* The recipe being made. */}
        <section className="px-6 pt-3">
          <h1 className="line-clamp-2 [overflow-wrap:anywhere] text-[15px] font-medium leading-6 text-secondary">{data.title}</h1>
        </section>

        {/* Ingredients, big: the one scroll. */}
        <div role="region" aria-label="Ingredients" ref={ingRef} tabIndex={scrolls ? 0 : undefined} className={clsx("min-h-[180px] flex-1 overflow-y-auto px-6 pb-4 pt-4", css.fade)}>
          <h2 className="mb-1 text-[13px] leading-5 text-secondary">Ingredients</h2>
          {ctx.ingredients.length === 0 && <p className="py-2.5 text-[16px] leading-6 text-secondary">Ingredients not listed</p>}
          <ul>
            {ctx.ingredients.map((ing) => {
              const a = describeAmount(ing);
              const was = describeAmount({ ...ing, line: ing.original.line, quantity: ing.original.quantity, unit: ing.original.unit });
              const changed = ing.line !== ing.original.line || ing.quantity !== ing.original.quantity || ing.unit !== ing.original.unit;
              return (
                <li key={ing.id} className="flex items-baseline gap-4 py-2.5">
                  <span
                    key={a.primary + ing.name}
                    className={clsx("min-w-[116px] shrink-0 whitespace-nowrap text-[21px] font-medium leading-7 tracking-tight text-ink tabular-nums", css.pop)}
                  >
                    {a.primary}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] leading-6 [overflow-wrap:anywhere]">{ing.name}</span>
                    {(a.secondary || changed) && (
                      <span className="block text-[13px] leading-5 text-secondary">
                        {[a.secondary, changed && `was ${was.primary}`].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* The current step: pinned above the dock, always whole. */}
        {(
          <section className="bg-stone/40 px-6 pb-3">
            <div className="flex h-11 items-center justify-between">
              <h2 className="text-[13px] leading-5 text-secondary">
                {ctx.steps.length > 0 ? `Step ${ctx.step + 1} of ${ctx.steps.length}` : "Recipe"}
              </h2>
              <div className="flex items-center">
                {ctx.steps.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous step"
                      disabled={ctx.step === 0}
                      onClick={() => goStep(ctx.step - 1)}
                      className="flex size-11 items-center justify-center rounded-full text-secondary hover:bg-stone disabled:opacity-30"
                    >
                      <ChevronLeft {...ICON} />
                    </button>
                    {!lastStep && (
                      <button
                        type="button"
                        aria-label="Next step"
                        onClick={() => goStep(ctx.step + 1)}
                        className="flex size-11 items-center justify-center rounded-full text-secondary hover:bg-stone"
                      >
                        <ChevronRight {...ICON} />
                      </button>
                    )}
                  </>
                )}
                {(lastStep || ctx.steps.length === 0) && (
                  <button
                    type="button"
                    disabled={finishing}
                    onClick={() => void doFinish()}
                    className="ml-1 h-11 rounded-full bg-ink px-5 text-[16px] font-medium leading-6 text-white"
                  >
                    Made it
                  </button>
                )}
              </div>
            </div>
            {ctx.steps.length > 0 && (
              <p
                key={ctx.step}
                onClick={() => setStepOpen((o) => !o)}
                className={clsx("text-center text-[20px] leading-7", !stepOpen && "[@media(max-height:700px)]:line-clamp-3", css.fresh)}
              >
                {ctx.steps[ctx.step]}
              </p>
            )}
          </section>
        )}

        {/* Dock: what it heard and said, the orb, the keyboard. */}
        <div className="relative px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2">
          <div
            aria-hidden="true"
            className={clsx(
              "pointer-events-none absolute inset-0 transition-opacity duration-300 ease-out",
              voice.state === "idle" && !voice.active ? "opacity-30" : "opacity-100",
            )}
            style={{ background: "radial-gradient(ellipse 70% 90% at 50% 75%, rgba(123,125,255,0.14), rgba(123,125,255,0) 70%)" }}
          />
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
                "absolute inset-x-4 bottom-full z-10 mb-2 flex items-center justify-between rounded-[20px] border border-rule bg-paper p-3 pl-5 shadow-[0_8px_32px_rgba(0,0,0,0.08)]",
                css.sheet,
              )}
            >
              <span className="text-[16px] leading-6">Mark as made?</span>
              <span className="flex gap-2">
                <button
                  type="button"
                  onClick={() => commit({ ...ctxRef.current, pendingFinish: false })}
                  className="h-11 rounded-full px-4 text-[16px] leading-6 hover:bg-stone"
                >
                  Not yet
                </button>
                <button
                  ref={madeBtn}
                  type="button"
                  disabled={finishing}
                  onClick={() => void doFinish()}
                  className="h-11 rounded-full bg-ink px-4 text-[16px] font-medium leading-6 text-white"
                >
                  Made it
                </button>
              </span>
            </div>
          )}

          <div aria-live="polite" className={clsx("relative px-2 text-center", (voice.interim || (last && last.id !== fadedId) || note) && "mb-1")}>
              {voice.interim ? (
                <p className="text-[16px] leading-6 text-secondary">{voice.interim}</p>
              ) : last && last.id !== fadedId ? (
                <div key={last.id} className={css.fresh}>
                  <p className="truncate text-[13px] leading-5 text-secondary">You: {last.heard}</p>
                  <p className={clsx("line-clamp-2 text-[16px] leading-6", !last.ok && "text-secondary")}>{last.reply}</p>
                </div>
              ) : null}
              {note && <p className="text-[13px] leading-5 text-secondary">{note}</p>}
          </div>

          <div className="relative flex flex-col items-center">
            <button
              type="button"
              aria-label={voice.active ? "Stop listening (hold to talk)" : "Start listening (hold to talk)"}
              className="flex size-[96px] touch-none select-none items-center justify-center rounded-full text-[32px] [@media(max-height:700px)]:h-[80px]"
              onContextMenu={(e) => e.preventDefault()}
              {...orbProps}
            >
              <Orb state={voice.state} readLevel={voice.readLevel} size={80} />
            </button>
            {!typing && voice.canHear && (
              <button
                type="button"
                ref={typeBtn}
                aria-label="Type instead"
                onClick={() => setTyping(true)}
                className="absolute right-0 top-[26px] flex size-11 items-center justify-center rounded-full text-secondary hover:bg-stone [@media(max-height:700px)]:top-[18px]"
              >
                <Keyboard {...ICON} />
              </button>
            )}
          </div>

          {typing || !voice.canHear ? (
            <form onSubmit={submitTyped} className={clsx("mt-1 flex items-center gap-2", css.fresh)}>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label="Type a question"
                placeholder={voice.canHear ? "Type a question" : "Type, or use the keyboard mic"}
                autoFocus={voice.canHear}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && voice.canHear) {
                    e.preventDefault();
                    closeTyping();
                  }
                }}
                className="h-11 min-w-0 flex-1 rounded-full bg-stone px-4 text-[16px] leading-6 outline-none placeholder:text-secondary focus:ring-2 focus:ring-ink"
              />
              <button
                type="submit"
                aria-label="Send"
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
              >
                <Send {...ICON} />
              </button>
              {voice.canHear && (
                <button
                  type="button"
                  aria-label="Close keyboard"
                  onClick={closeTyping}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-stone"
                >
                  <X {...ICON} />
                </button>
              )}
            </form>
          ) : (
            <p className="h-5 text-center text-[13px] leading-5 text-secondary">{hint}</p>
          )}
        </div>
      </div>
    </div>
  );
}
