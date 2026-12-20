"use client";

/**
 * Phase 0 spike: does voice work on the phone, from the home-screen app?
 *
 * Speech-to-text is the browser's Web Speech API and the answers are spoken
 * with speechSynthesis — both free, no key. The thing being tested is iOS:
 * recognition inside a standalone (home-screen) web app has been unreliable
 * in some iOS versions, and this page reports exactly what it finds.
 * Throwaway — cook mode replaces it.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clsx } from "clsx";
import { answer } from "@/lib/voice/intents";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

type Entry = { heard: string; reply: string; ok: boolean };

const SAMPLES = [
  "How many grams is a cup of rice?",
  "Convert 150 grams of oats to cups",
  "How many tablespoons in a quarter cup?",
  "Set a timer for 1 minute",
];

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type Env = { recognition: boolean; synthesis: boolean; standalone: boolean };
let cachedEnv: Env | null = null;
function envSnapshot(): Env {
  cachedEnv ??= {
    recognition: !!getCtor(),
    synthesis: "speechSynthesis" in window,
    standalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true,
  };
  return cachedEnv;
}
const noSubscribe = () => () => {};

export default function VoiceTest() {
  const env = useSyncExternalStore(noSubscribe, envSnapshot, () => null);
  const [listening, setListening] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [interim, setInterim] = useState("");
  const [log, setLog] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const timer = timerEnd === null ? null : Math.max(0, Math.ceil((timerEnd - now) / 1000));

  const rec = useRef<Recognition | null>(null);
  const handsFreeRef = useRef(false);
  const speaking = useRef(false);
  // Recognition callbacks outlive renders, so they read the timer from here.
  const timerEndRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerEnd === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= timerEnd) {
        say("Timer's done.");
        timerEndRef.current = null;
        setTimerEnd(null);
      }
    }, 250);
    return () => clearInterval(id);
    // say only touches refs and the speech engine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerEnd]);

  function say(text: string) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.02;
    speaking.current = true;
    // Don't let the mic hear the answer; pick listening back up after it.
    rec.current?.abort();
    u.onend = () => {
      speaking.current = false;
      if (handsFreeRef.current) startListening();
    };
    window.speechSynthesis.speak(u);
  }

  function handle(heard: string) {
    const result = answer(heard);
    let reply = result.text;
    if (result.kind === "timer") {
      timerEndRef.current = Date.now() + result.seconds * 1000;
      setNow(Date.now());
      setTimerEnd(timerEndRef.current);
    } else if (result.kind === "cancel-timer") {
      if (timerEndRef.current === null) reply = "There's no timer running.";
      timerEndRef.current = null;
      setTimerEnd(null);
    } else if (result.kind === "time-left") {
      const left = timerEndRef.current === null ? 0 : Math.ceil((timerEndRef.current - Date.now()) / 1000);
      const m = Math.floor(left / 60);
      const sec = left % 60;
      reply =
        left <= 0
          ? "There's no timer running."
          : `${m ? `${m} minute${m === 1 ? "" : "s"}${sec ? " and " : ""}` : ""}${sec ? `${sec} second${sec === 1 ? "" : "s"}` : ""} left.`;
    }
    setLog((l) => [{ heard, reply, ok: result.kind !== "unknown" }, ...l]);
    say(reply);
  }

  function startListening() {
    const Ctor = getCtor();
    if (!Ctor || speaking.current) return;
    setError(null);
    const r = new Ctor();
    r.lang = "en-US";
    r.continuous = false;
    r.interimResults = true;
    r.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      const text = last[0].transcript;
      if (last.isFinal) {
        setInterim("");
        handle(text);
      } else setInterim(text);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted" && e.error !== "no-speech") setError(e.error);
    };
    r.onend = () => {
      setListening(false);
      if (handsFreeRef.current && !speaking.current) setTimeout(startListening, 250);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function stopListening() {
    rec.current?.stop();
  }

  /* iOS only lets speech start from a tap; speak nothing once to unlock it. */
  function unlockAudio() {
    if ("speechSynthesis" in window && !speaking.current) {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(""));
    }
  }

  function toggleHandsFree() {
    unlockAudio();
    const next = !handsFree;
    setHandsFree(next);
    handsFreeRef.current = next;
    if (next) startListening();
    else rec.current?.abort();
  }

  return (
    <main className="mx-auto flex max-w-md flex-col gap-5 px-5 py-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Voice test</h1>
        <p className="mt-1 text-sm text-stone-500">
          Phase 0 check. Try it from the home-screen app, then in Safari, and send Claude what this page says.
        </p>
      </header>

      {env && (
        <ul className="grid grid-cols-3 gap-2 text-center text-xs">
          {[
            ["Hearing", env.recognition],
            ["Speaking", env.synthesis],
            ["Home-screen app", env.standalone],
          ].map(([label, ok]) => (
            <li
              key={label as string}
              className={clsx("rounded-xl px-2 py-2", ok ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-500")}
            >
              <div className="font-medium">{label}</div>
              <div>{ok ? "yes" : "no"}</div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          disabled={!env?.recognition || handsFree}
          onPointerDown={(e) => {
            e.preventDefault();
            unlockAudio();
            startListening();
          }}
          onPointerUp={stopListening}
          onPointerLeave={() => listening && !handsFree && stopListening()}
          className={clsx(
            "size-32 select-none rounded-full text-sm font-medium transition-transform touch-none",
            listening ? "scale-105 bg-stone-900 text-white" : "bg-stone-200 text-stone-900",
            "disabled:opacity-40",
          )}
        >
          {listening ? "Listening…" : "Hold to talk"}
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={handsFree} onChange={toggleHandsFree} disabled={!env?.recognition} />
          Hands-free (keeps listening between answers)
        </label>
        <p className="min-h-5 text-sm italic text-stone-500">{interim}</p>
        {timer !== null && (
          <p className="text-3xl font-semibold tabular-nums">
            {Math.floor(timer / 60)}:{String(timer % 60).padStart(2, "0")}
          </p>
        )}
        {error && <p className="text-sm text-red-600">Mic error: {error}</p>}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed.trim()) return;
          unlockAudio();
          handle(typed);
          setTyped("");
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Or type / use keyboard dictation"
          className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-base"
        />
        <button className="rounded-xl bg-stone-900 px-4 text-sm font-medium text-white">Ask</button>
      </form>

      <div className="flex flex-wrap gap-2">
        {SAMPLES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              unlockAudio();
              handle(s);
            }}
            className="rounded-full bg-stone-100 px-3 py-1.5 text-xs text-stone-700"
          >
            {s}
          </button>
        ))}
      </div>

      <ol className="flex flex-col gap-3">
        {log.map((entry, i) => (
          <li key={log.length - i} className="rounded-2xl bg-stone-50 px-4 py-3">
            <p className="text-xs text-stone-500">“{entry.heard}”</p>
            <p className={clsx("mt-1 text-sm", entry.ok ? "text-stone-900" : "text-amber-700")}>{entry.reply}</p>
          </li>
        ))}
      </ol>
    </main>
  );
}
