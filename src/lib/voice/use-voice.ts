"use client";

/**
 * Hearing and speaking for cook mode, built on the browser's own speech
 * recognition, with replies in the Kokoro voice (./kokoro.ts) or, when that
 * isn't set up or ready, the browser's speechSynthesis. The iOS lessons from
 * the old voice test are all here: speech is unlocked inside the first tap,
 * recognition is stopped while the app talks (or it hears itself), and it
 * starts listening again by itself once the answer is finished.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { checkKokoro, kokoroReady, loadKokoro, sayKokoro, unlockKokoro } from "./kokoro";
import { logSound, logTurn, type Turn } from "./voice-log";

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  /** Words to expect. Only the iPhone app's recognizer reads this. */
  hints?: string[];
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  /** The iPhone app, every few seconds while sound is still reaching it. */
  onalive?: (() => void) | null;
  /** The iPhone app: how loud the microphone is, 0 to 1. */
  onlevel?: ((level: number) => void) | null;
};
type Ctor = new () => Recognition;

const getCtor = (): Ctor | null => {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** The iPhone app, where the native side listens and speaks (ios/MyTable/bridge.js). */
export const isNativeApp = () => !!(window as unknown as { __myTableNative?: unknown }).__myTableNative;

/**
 * Tells iOS what the audio is for (web only, where WebKit offers
 * navigator.audioSession): "playback" lets the page's own audio be heard with
 * the Silent switch on, "auto" hands the session back before the mic opens.
 * It doesn't reach speechSynthesis on an iPhone: WebKit speaks on a separate
 * session (setUsesApplicationAudioSession:NO), so in Safari only a reply played
 * as an audio file would follow it. Never "play-and-record", which leaves iOS
 * recognition deaf. The app shell runs its own session, so it's skipped there.
 * Unverified on a real phone.
 */
function setAudioSession(type: "playback" | "auto") {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (isNativeApp() || !session) return;
  try {
    session.type = type;
  } catch {
    /* Not supported here: speech plays as it did before. */
  }
}

/** Waits before the second and third try when iOS briefly has no microphone. */
const CAPTURE_RETRY_MS = [400, 900];
/** No result, error or end for this long: the recognizer may have gone deaf (an iOS bug), so stop claiming to listen. */
const DEAF_MS = 12_000;
/** In the iPhone app, a pause this long ends a sentence that is already a whole question. The app alone waits about twice as long. */
const SETTLED_MS = 500;
/** Half a sentence ("how much yogurt in") waits this long for the rest before it's answered as it is. */
const REST_MS = 1_800;
/** A reply that hasn't started by now probably won't be heard. */
const UNHEARD_MS = 2_500;
const PLAIN_ERROR: Record<string, string> = {
  network: "Listening needs the internet. Check your connection.",
  "dictation-off": "Dictation is off. Turn it on in Settings, General, Keyboard.",
};
const LOST_MIC = "Lost the microphone. Tap the orb to keep talking.";

/** A clear English voice if the device has one loaded; otherwise the default. */
function pickVoice(): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis?.getVoices?.() ?? [];
  const en = all.filter((v) => /^en[-_]US/i.test(v.lang));
  return en.find((v) => v.localService && /samantha|ava|allison|google us english/i.test(v.name)) ?? en.find((v) => v.localService) ?? en[0] ?? null;
}

/** Splits a long reply at sentence ends into pieces of about 220 characters. */
function chunk(text: string): string[] {
  if (text.length <= 280) return [text];
  const out: string[] = [];
  let cur = "";
  for (const sentence of text.match(/[^.!?]+[.!?]+["')]*\s*|[^.!?]+$/g) ?? [text]) {
    if (cur && (cur + sentence).length > 220) {
      out.push(cur.trim());
      cur = "";
    }
    cur += sentence;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const noSubscribe = () => () => {};
let cached: boolean | null = null;
const hearingSupported = () => (cached ??= !!getCtor());

export type VoiceState = "idle" | "listening" | "thinking" | "speaking";

/** What was heard goes in; what to say back (or nothing) comes out. */
export type HeardHandler = (text: string, source: "voice" | "text", signal: AbortSignal) => string | null | Promise<string | null>;

export type VoiceOptions = {
  /** Words to expect. */
  hints?: string[];
  /** Is this already a whole question, so a short pause is enough to answer it? */
  settled?: (text: string) => boolean;
  /** Is this plainly half a sentence, so it should listen for the rest before answering? */
  unfinished?: (text: string) => boolean;
  /** Who answered the last question, for the log. */
  answeredBy?: () => Turn["by"];
  /** She paused, but may go on: a chance to start on a slow answer. */
  onPause?: (text: string) => void;
};

export function useVoice(onHeard: HeardHandler, options: VoiceOptions = {}) {
  const canHear = useSyncExternalStore(noSubscribe, hearingSupported, () => true);
  const [active, setActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** It says it's listening but nothing has come back for a while: show "Tap to talk". */
  const [deaf, setDeaf] = useState(false);
  /** The last reply never started playing, or played with the volume down. */
  const [unheard, setUnheard] = useState(false);
  /** What the iPhone app says went wrong with it. */
  const [unheardWhy, setUnheardWhy] = useState("");

  const rec = useRef<Recognition | null>(null);
  const activeRef = useRef(false);
  /** A start the page made on its own (no tap): a refusal isn't an error to show. */
  const quietRef = useRef(false);
  const speakingRef = useRef(false);
  const busyRef = useRef(false);
  const buffer = useRef("");
  const restart = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Consecutive recognition errors that aren't silence; three in a row stop hands-free. */
  const errorRun = useRef(0);
  /** Microphone failures since something was last heard (or the orb was tapped). */
  const captureRun = useRef(0);
  /** A retry is waiting its turn; the screen still says it's listening. */
  const retrying = useRef(false);
  const micClosedAt = useRef(0);
  const micOpenedAt = useRef(0);
  /** Which spoken reply is current, so a cancelled one can't resume listening. */
  const speakTok = useRef(0);
  const deafTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unheardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The question being answered; stopping aborts it, so a late answer is dropped. */
  const asking = useRef<AbortController | null>(null);
  /** The start of a sentence whose rest it's still listening for. */
  const held = useRef<string[]>([]);
  const restTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** For the log: when the last words came, and what ended the listening. */
  const lastWordAt = useRef(0);
  const endedBy = useRef<Turn["ended"]>("phone");
  /** The logged turn whose reply is being spoken. */
  const loggedAt = useRef(0);
  /** Stops the Kokoro reply being played. */
  const playing = useRef<AbortController | null>(null);
  const speakTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const handler = useRef(onHeard);
  const optionsRef = useRef(options);
  /** Runs out when nothing new has been heard for a moment. */
  const quietTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    optionsRef.current = options;
    handler.current = onHeard;
  });

  /* A 0..1 level the orb reads every frame: the mic if we may open it, else pulses from speech. */
  const level = useRef(0);
  const meter = useRef<{ ctx: AudioContext; analyser: AnalyserNode; stream: MediaStream; data: Uint8Array<ArrayBuffer> } | null>(null);
  const readLevel = useCallback(() => {
    const m = meter.current;
    if (m) {
      m.analyser.getByteTimeDomainData(m.data);
      let sum = 0;
      for (const v of m.data) sum += ((v - 128) / 128) ** 2;
      level.current = Math.max(level.current * 0.85, Math.min(1, Math.sqrt(sum / m.data.length) * 4));
    } else level.current *= 0.9;
    return level.current;
  }, []);

  /** Bumped by closeMeter so a getUserMedia still in flight knows it was cancelled. */
  const meterGen = useRef(0);
  const meterPending = useRef(false);
  const closeMeter = useCallback(() => {
    meterGen.current++;
    meterPending.current = false;
    const m = meter.current;
    meter.current = null;
    if (!m) return;
    m.stream.getTracks().forEach((t) => t.stop());
    void m.ctx.close();
  }, []);

  // iOS shares one audio session between recognition and a second mic stream
  // and drops the recognition, so the real level is for other browsers only.
  const openMeter = useCallback(async () => {
    if (meter.current || meterPending.current || isIOS() || !navigator.mediaDevices?.getUserMedia) return;
    const gen = meterGen.current;
    meterPending.current = true;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Paused or unmounted while the browser was asking: give the mic back.
      if (gen !== meterGen.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(analyser);
      meter.current = { ctx, analyser, stream, data: new Uint8Array(analyser.fftSize) };
    } catch {
      /* No mic permission for metering: the orb falls back to a gentle pulse. */
      if (!meter.current) stream?.getTracks().forEach((t) => t.stop());
    } finally {
      if (gen === meterGen.current) meterPending.current = false;
    }
  }, []);

  const clearRestart = () => {
    if (restart.current) clearTimeout(restart.current);
    restart.current = null;
    retrying.current = false;
  };

  const clearDeaf = () => {
    clearTimeout(deafTimer.current);
    setDeaf(false);
  };

  const watchForDeaf = (r: Recognition) => {
    clearTimeout(deafTimer.current);
    deafTimer.current = setTimeout(() => rec.current === r && setDeaf(true), DEAF_MS);
  };

  /** Forgets the question being answered, and its answer. */
  const dropAnswer = () => {
    asking.current?.abort();
    asking.current = null;
    busyRef.current = false;
    setThinking(false);
  };

  const giveUp = (message: string) => {
    clearDeaf();
    activeRef.current = false;
    setActive(false);
    setListening(false);
    setError(message);
    closeMeter();
    setAudioSession("auto");
  };

  /* iOS has no microphone for a moment while the audio session switches after
     speech, so try again a couple of times before saying so. */
  function captureFailed() {
    const delay = CAPTURE_RETRY_MS[captureRun.current++];
    if (delay === undefined || !activeRef.current) return giveUp(LOST_MIC);
    clearRestart();
    retrying.current = true;
    setListening(true);
    restart.current = setTimeout(listen, delay);
  }

  const dropHeld = () => {
    clearTimeout(restTimer.current);
    const parts = held.current;
    held.current = [];
    return parts;
  };

  /**
   * The phone says the sentence is over. Phones end one at any pause, so half a question is kept while it listens for the
   * rest, and the two are answered as one.
   */
  function heardAll(text: string) {
    const parts = [...dropHeld(), text.trim()];
    if (activeRef.current && parts.length < 4 && optionsRef.current.unfinished?.(parts.join(" "))) {
      held.current = parts;
      setInterim(parts.join(" "));
      restTimer.current = setTimeout(() => {
        // Already hearing more: that will end by itself.
        if (buffer.current) return;
        const old = rec.current;
        rec.current = null;
        if (old) {
          old.onend = null;
          old.abort();
          micClosedAt.current = Date.now();
        }
        setListening(false);
        void process(dropHeld().join(" "), "voice", parts);
      }, REST_MS);
      listen();
      return;
    }
    void process(parts.join(" "), "voice", parts);
  }

  const process = useCallback(async (text: string, source: "voice" | "text", parts: string[] = [text]) => {
    clearDeaf();
    clearRestart();
    dropHeld();
    const asked = Date.now();
    asking.current?.abort();
    const mine = (asking.current = new AbortController());
    busyRef.current = true;
    setThinking(true);
    setInterim("");
    let reply: string | null = null;
    try {
      reply = await handler.current(text, source, mine.signal);
    } catch {
      // A handler that threw must not leave hands-free deaf: fall through to listening again.
      reply = null;
    }
    // Stopped, or replaced by a newer question, while it was being answered.
    if (mine.signal.aborted) return;
    loggedAt.current = reply ? asked : 0;
    logTurn({
      at: asked,
      heard: parts,
      ended: source === "text" ? "typed" : endedBy.current,
      said: reply,
      by: reply ? (optionsRef.current.answeredBy?.() ?? "app") : "ignored",
      ms: Date.now() - (source === "voice" && lastWordAt.current ? lastWordAt.current : asked),
    });
    busyRef.current = false;
    setThinking(false);
    if (reply && (source === "voice" || activeRef.current)) speak(reply);
    else if (activeRef.current) listen();
    // speak and listen are hoisted function declarations over refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function listen() {
    const Ctor = getCtor();
    if (!Ctor || speakingRef.current || busyRef.current || rec.current) return;
    clearRestart();
    clearDeaf();
    // A failure that keeps happening stays on screen through the retries.
    if (!errorRun.current) setError(null);
    const r = new Ctor();
    r.lang = "en-US";
    r.continuous = false;
    r.interimResults = true;
    r.hints = optionsRef.current.hints ?? [];
    buffer.current = "";
    endedBy.current = "phone";
    const soFar = held.current.length ? `${held.current.join(" ")} ` : "";
    r.onresult = (e) => {
      clearDeaf();
      clearTimeout(quietTimer.current);
      setError(null);
      errorRun.current = 0;
      captureRun.current = 0;
      let text = "";
      let final = true;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (!e.results[i].isFinal) final = false;
      }
      level.current = Math.max(level.current, 0.6);
      if (final) {
        buffer.current = "";
        setInterim(text);
        r.onend = null;
        rec.current = null;
        micClosedAt.current = Date.now();
        setListening(false);
        heardAll(text);
      } else {
        watchForDeaf(r);
        lastWordAt.current = Date.now();
        // Kept in case the phone ends the session without ever calling it final.
        buffer.current = text;
        setInterim(soFar + text);
        // Browsers decide for themselves when a sentence is over; the app's own wait is long, so cut it short when it can be.
        if (isNativeApp()) {
          quietTimer.current = setTimeout(() => {
            if (rec.current !== r) return;
            if (optionsRef.current.settled?.(soFar + text)) {
              endedBy.current = "short pause";
              r.stop();
            } else optionsRef.current.onPause?.(soFar + text);
          }, SETTLED_MS);
        }
      }
    };
    r.onlevel = (heard) => {
      if (rec.current === r) level.current = Math.max(level.current, Math.min(1, heard));
    };
    r.onalive = () => rec.current === r && watchForDeaf(r);
    r.onerror = (e) => {
      // A recognizer that was already dropped has nothing left to say.
      if (rec.current !== r) return;
      clearDeaf();
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        if (!quietRef.current) setError("Microphone is blocked. Allow it in Settings, then tap the orb.");
        activeRef.current = false;
        setActive(false);
      } else if (e.error === "audio-capture") {
        // The onend that follows must not start a second listener.
        r.onend = null;
        rec.current = null;
        micClosedAt.current = Date.now();
        captureFailed();
      } else if (e.error === "language-not-supported") {
        // Retrying can't fix this: stop and say so instead of looping.
        giveUp("Speech recognition isn't available here.");
      } else if (e.error === "no-speech") {
        // Silence was heard, so the microphone works.
        captureRun.current = 0;
      } else if (e.error !== "aborted") {
        setError(PLAIN_ERROR[e.error] ?? "I couldn't hear that. Try again.");
        if (++errorRun.current >= 3) {
          activeRef.current = false;
          setActive(false);
        }
      }
    };
    r.onend = () => {
      rec.current = null;
      clearDeaf();
      // It listened for a while, so the microphone works: a later drop is a new one, not the same one again.
      if (Date.now() - micOpenedAt.current > 2000) captureRun.current = 0;
      micClosedAt.current = Date.now();
      setListening(false);
      const text = buffer.current.trim();
      buffer.current = "";
      if (text) {
        heardAll(text);
        return;
      }
      if (!held.current.length) setInterim("");
      if (activeRef.current && !speakingRef.current && !busyRef.current) {
        restart.current = setTimeout(listen, 300);
      }
    };
    rec.current = r;
    setAudioSession("auto");
    try {
      micOpenedAt.current = Date.now();
      r.start();
      setListening(true);
      watchForDeaf(r);
    } catch {
      // Refused outright, as iOS can while the audio session switches: same retries.
      r.onend = null;
      rec.current = null;
      captureFailed();
    }
  }

  const clearSpeakTimers = () => {
    clearTimeout(unheardTimer.current);
    speakTimers.current.forEach(clearTimeout);
    speakTimers.current = [];
    playing.current?.abort();
    playing.current = null;
  };

  /**
   * iOS keeps the audio session in record mode for a moment after the mic closes, and speech started inside that window
   * comes out silent. The app switches its own session before speaking, so it only needs a beat.
   */
  const micWait = () => {
    const sinceMic = Date.now() - micClosedAt.current;
    return isNativeApp() ? Math.max(0, 100 - sinceMic) : isIOS() ? Math.max(40, 320 - sinceMic) : 40;
  };

  function speak(text: string) {
    const synth = window.speechSynthesis;
    clearRestart();
    clearSpeakTimers();
    const tok = ++speakTok.current;
    // Something said without being asked ("Timer's done") belongs to no logged turn.
    const turn = loggedAt.current;
    loggedAt.current = 0;
    const resume = () => {
      speakingRef.current = false;
      setSpeaking(false);
      setAudioSession("auto");
      if (activeRef.current) restart.current = setTimeout(listen, isNativeApp() ? 80 : 250);
    };
    if (!synth && !kokoroReady()) return resume();
    // Cancelling an idle queue can swallow the next utterance in Chrome and Safari.
    if (synth?.speaking || synth?.pending) synth.cancel();
    // Chrome can leave the queue paused (tab switch, long reply); a paused queue says nothing.
    if (synth?.paused) synth.resume?.();
    // Don't let the mic hear the answer.
    clearDeaf();
    setUnheard(false);
    setUnheardWhy("");
    speakingRef.current = true;
    setSpeaking(true);
    const old = rec.current;
    rec.current = null;
    if (old) {
      old.onend = null;
      old.abort();
      micClosedAt.current = Date.now();
    }
    setListening(false);
    // Long replies ("read all the steps") are queued in sentence groups: Chrome
    // cuts a single utterance off after about 15 seconds.
    const parts = chunk(text);
    let finished = false;
    const finish = () => {
      // The reply this belonged to was replaced or stopped: stay out of the new one's way.
      if (finished || tok !== speakTok.current) return;
      finished = true;
      resume();
    };
    if (!kokoroReady()) return onDevice(parts, tok, turn, finish);
    const stop = (playing.current = new AbortController());
    // Asked for right away; played once the microphone has let go of the sound.
    loadKokoro(parts[0]).catch(() => {});
    speakTimers.current.push(
      setTimeout(async () => {
        // The page's own audio should be heard with the Silent switch on; the phone's voice isn't, in Safari.
        setAudioSession("playback");
        const { said, why } = await sayKokoro(parts, stop.signal, () => logSound(turn, "started", "Kokoro"));
        if (stop.signal.aborted || tok !== speakTok.current) return;
        if (said === parts.length) return finish();
        logSound(turn, "started", `Apple, because ${why}`);
        if (synth) onDevice(parts.slice(said), tok, turn, finish);
        else finish();
      }, micWait()),
    );
  }

  /** Says it with the phone's own voice. */
  function onDevice(parts: string[], tok: number, turn: number, finish: () => void) {
    const synth = window.speechSynthesis;
    const voice = pickVoice();
    const utterances = parts.map((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.rate = 1.02;
      u.volume = 1;
      u.lang = voice?.lang ?? "en-US";
      if (voice) u.voice = voice;
      u.onstart = (e) => {
        clearTimeout(unheardTimer.current);
        // Only the iPhone app can tell that the volume is all the way down.
        const muted = !!(e as { muted?: boolean } | undefined)?.muted;
        if (tok === speakTok.current) setUnheard(muted);
        if (i === 0) logSound(turn, muted ? "volume down" : "started");
      };
      if (i === parts.length - 1) u.onend = finish;
      u.onerror = (e) => {
        // The phone tried and couldn't say it (a reply cut short by the next one is not that).
        if (tok === speakTok.current && e?.error && !["interrupted", "canceled"].includes(e.error)) {
          clearTimeout(unheardTimer.current);
          setUnheard(true);
          const why = (e as { detail?: string }).detail ?? "";
          setUnheardWhy(why);
          logSound(turn, `failed: ${why || e.error}`);
        }
        finish();
      };
      return u;
    });
    // Some browsers never fire onend on long utterances.
    speakTimers.current.push(setTimeout(finish, 3000 + parts.join(" ").length * 95));
    speakTimers.current.push(
      setTimeout(() => {
        if (tok !== speakTok.current) return;
        setAudioSession("playback");
        utterances.forEach((u) => synth.speak(u));
        unheardTimer.current = setTimeout(() => {
          if (tok !== speakTok.current) return;
          setUnheard(true);
          logSound(turn, "never started");
        }, UNHEARD_MS);
      }, micWait()),
    );
  }

  /** First tap: unlock speech (iOS only allows it from a gesture) and start. */
  const unlock = () => {
    if (!speakingRef.current) unlockKokoro();
    if (!("speechSynthesis" in window) || speakingRef.current) return;
    // iOS ignores an empty utterance, so the unlock is a silent space there.
    const u = new SpeechSynthesisUtterance(isIOS() ? " " : "");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  };

  const start = (quiet = false) => {
    unlock();
    quietRef.current = quiet;
    errorRun.current = 0;
    captureRun.current = 0;
    activeRef.current = true;
    setActive(true);
    void openMeter();
    listen();
  };

  /** From a tap: drop a recognizer that stopped answering and open a new one. */
  const restartListening = () => {
    const old = rec.current;
    rec.current = null;
    if (old) {
      old.onend = null;
      old.abort();
    }
    captureRun.current = 0;
    listen();
  };

  const pause = () => {
    dropAnswer();
    dropHeld();
    clearDeaf();
    setUnheard(false);
    activeRef.current = false;
    setActive(false);
    clearRestart();
    const old = rec.current;
    rec.current = null;
    if (old) {
      old.onend = null;
      old.abort();
    }
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    setListening(false);
    setInterim("");
    speakTok.current++;
    clearSpeakTimers();
    closeMeter();
    setAudioSession("auto");
  };

  const stopSpeaking = () => {
    speakTok.current++;
    clearSpeakTimers();
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    setAudioSession("auto");
    if (activeRef.current) listen();
  };

  /** Typed text takes the same road as heard text. */
  const submit = (text: string) => {
    unlock();
    void process(text, "text");
  };

  useEffect(() => void checkKokoro(), []);

  /** Gets a likely reply ready, so it starts at once if it's asked for. */
  const prepare = (text: string) => {
    if (kokoroReady() && text) loadKokoro(chunk(text)[0]).catch(() => {});
  };

  useEffect(
    () => () => {
      activeRef.current = false;
      asking.current?.abort();
      clearTimeout(deafTimer.current);
      clearTimeout(quietTimer.current);
      clearTimeout(restTimer.current);
      clearTimeout(unheardTimer.current);
      clearRestart();
      speakTok.current++;
      speakTimers.current.forEach(clearTimeout);
      playing.current?.abort();
      rec.current?.abort();
      rec.current = null;
      window.speechSynthesis?.cancel();
      closeMeter();
      setAudioSession("auto");
    },
    [closeMeter],
  );

  const state: VoiceState = speaking ? "speaking" : thinking ? "thinking" : listening ? "listening" : "idle";
  return { canHear, active, state, interim, error, deaf, unheard, unheardWhy, start, pause, restartListening, unlock, submit, stopSpeaking, readLevel, speak, prepare };
}
