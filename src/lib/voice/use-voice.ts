"use client";

/**
 * Hearing and speaking for cook mode, built on the browser's own speech
 * recognition and speechSynthesis (no key, no server). The iOS lessons from
 * the old voice test are all here: speech is unlocked inside the first tap,
 * recognition is stopped while the app talks (or it hears itself), and in
 * hands-free mode it starts listening again once the answer is finished.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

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
};
type Ctor = new () => Recognition;

const getCtor = (): Ctor | null => {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Tells iOS what the audio is for (web only, where WebKit offers
 * navigator.audioSession): "playback" lets a reply be heard with the Silent
 * switch on, "auto" hands the session back before the mic opens. Never
 * "play-and-record", which leaves iOS recognition deaf. The app shell runs its
 * own session, so it's skipped there. Best effort: unverified on a real phone.
 */
function setAudioSession(type: "playback" | "auto") {
  const w = window as unknown as { __myTableNative?: unknown };
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (w.__myTableNative || !session) return;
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
export type VoiceMode = "hands-free" | "hold";

/** What was heard goes in; what to say back (or nothing) comes out. */
export type HeardHandler = (text: string, source: "voice" | "text", signal: AbortSignal) => string | null | Promise<string | null>;

export function useVoice(onHeard: HeardHandler, hints: string[] = []) {
  const canHear = useSyncExternalStore(noSubscribe, hearingSupported, () => true);
  const [active, setActive] = useState(false);
  const [holding, setHolding] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** It says it's listening but nothing has come back for a while: show "Tap to talk". */
  const [deaf, setDeaf] = useState(false);
  /** The last reply never started playing. */
  const [unheard, setUnheard] = useState(false);

  const rec = useRef<Recognition | null>(null);
  const activeRef = useRef(false);
  const modeRef = useRef<VoiceMode>("hands-free");
  /** A start the page made on its own (no tap): a refusal isn't an error to show. */
  const quietRef = useRef(false);
  const wasActive = useRef(false);
  const speakingRef = useRef(false);
  const busyRef = useRef(false);
  const holdingRef = useRef(false);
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
  const speakTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const handler = useRef(onHeard);
  const hintsRef = useRef(hints);
  useEffect(() => {
    hintsRef.current = hints;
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
    wasActive.current = false;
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

  const process = useCallback(async (text: string, source: "voice" | "text") => {
    clearDeaf();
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
    busyRef.current = false;
    setThinking(false);
    if (reply && (source === "voice" || activeRef.current)) speak(reply);
    else if (activeRef.current && modeRef.current === "hands-free") listen();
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
    const hold = modeRef.current === "hold";
    r.lang = "en-US";
    r.continuous = hold;
    r.interimResults = true;
    r.hints = hintsRef.current;
    buffer.current = "";
    r.onresult = (e) => {
      clearDeaf();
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
      if (hold) {
        buffer.current = text;
        setInterim(text);
      } else if (final) {
        buffer.current = "";
        setInterim(text);
        r.onend = null;
        rec.current = null;
        micClosedAt.current = Date.now();
        setListening(false);
        void process(text, "voice");
      } else {
        watchForDeaf(r);
        // Kept in case the phone ends the session without ever calling it final.
        buffer.current = text;
        setInterim(text);
      }
    };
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
        void process(text, "voice");
        return;
      }
      setInterim("");
      if (activeRef.current && modeRef.current === "hands-free" && !speakingRef.current && !busyRef.current) {
        restart.current = setTimeout(listen, 300);
      }
    };
    rec.current = r;
    setAudioSession("auto");
    try {
      micOpenedAt.current = Date.now();
      r.start();
      setListening(true);
      if (!hold) watchForDeaf(r);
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
  };

  function speak(text: string) {
    const synth = window.speechSynthesis;
    clearRestart();
    clearSpeakTimers();
    const tok = ++speakTok.current;
    const resume = () => {
      speakingRef.current = false;
      setSpeaking(false);
      setAudioSession("auto");
      if (activeRef.current && modeRef.current === "hands-free") restart.current = setTimeout(listen, 250);
    };
    if (!synth) return resume();
    // Cancelling an idle queue can swallow the next utterance in Chrome and Safari.
    if (synth.speaking || synth.pending) synth.cancel();
    // Chrome can leave the queue paused (tab switch, long reply); a paused queue says nothing.
    if (synth.paused) synth.resume?.();
    // Don't let the mic hear the answer.
    clearDeaf();
    setUnheard(false);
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
    const voice = pickVoice();
    let finished = false;
    const finish = () => {
      // The reply this belonged to was replaced or stopped: stay out of the new one's way.
      if (finished || tok !== speakTok.current) return;
      finished = true;
      resume();
    };
    const utterances = parts.map((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.rate = 1.02;
      u.volume = 1;
      u.lang = voice?.lang ?? "en-US";
      if (voice) u.voice = voice;
      u.onstart = () => {
        clearTimeout(unheardTimer.current);
        if (tok === speakTok.current) setUnheard(false);
      };
      if (i === parts.length - 1) u.onend = finish;
      u.onerror = finish;
      return u;
    });
    // Some browsers never fire onend on long utterances.
    speakTimers.current.push(setTimeout(finish, 3000 + text.length * 95));
    // iOS keeps the audio session in record mode for a moment after the mic
    // closes, and speech started inside that window comes out silent.
    const wait = isIOS() ? Math.max(40, 320 - (Date.now() - micClosedAt.current)) : 40;
    speakTimers.current.push(
      setTimeout(() => {
        if (tok !== speakTok.current) return;
        setAudioSession("playback");
        utterances.forEach((u) => synth.speak(u));
        unheardTimer.current = setTimeout(() => tok === speakTok.current && setUnheard(true), UNHEARD_MS);
      }, wait),
    );
  }

  /** First tap: unlock speech (iOS only allows it from a gesture) and start. */
  const unlock = () => {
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
    if (modeRef.current === "hands-free") listen();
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

  /** Press and hold: listens only while held, then answers once. */
  const hold = {
    down: () => {
      unlock();
      quietRef.current = false;
      captureRun.current = 0;
      holdingRef.current = true;
      setHolding(true);
      wasActive.current = activeRef.current;
      modeRef.current = "hold";
      activeRef.current = true;
      setActive(true);
      dropAnswer();
      clearDeaf();
      clearRestart();
      const old = rec.current;
      rec.current = null;
      if (old) {
        old.onend = null;
        old.abort();
      }
      speakTok.current++;
      clearSpeakTimers();
      window.speechSynthesis?.cancel();
      speakingRef.current = false;
      setSpeaking(false);
      setAudioSession("auto");
      void openMeter();
      listen();
    },
    up: () => {
      if (!holdingRef.current) return;
      holdingRef.current = false;
      setHolding(false);
      // Back to whatever it was before the hold; its recognizer ends on its own.
      modeRef.current = "hands-free";
      activeRef.current = wasActive.current;
      setActive(wasActive.current);
      if (!wasActive.current) setTimeout(closeMeter, 400);
      if (retrying.current) {
        // Nothing is open to stop: drop the retry and carry on as before the hold.
        clearRestart();
        setListening(false);
        if (wasActive.current) listen();
      } else rec.current?.stop();
    },
  };

  const stopSpeaking = () => {
    speakTok.current++;
    clearSpeakTimers();
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    setAudioSession("auto");
    if (activeRef.current && modeRef.current === "hands-free") listen();
  };

  /** Typed text takes the same road as heard text. */
  const submit = (text: string) => {
    unlock();
    void process(text, "text");
  };

  useEffect(
    () => () => {
      activeRef.current = false;
      asking.current?.abort();
      clearTimeout(deafTimer.current);
      clearTimeout(unheardTimer.current);
      clearRestart();
      speakTok.current++;
      speakTimers.current.forEach(clearTimeout);
      rec.current?.abort();
      rec.current = null;
      window.speechSynthesis?.cancel();
      closeMeter();
      setAudioSession("auto");
    },
    [closeMeter],
  );

  const state: VoiceState = speaking ? "speaking" : thinking ? "thinking" : listening ? "listening" : "idle";
  return { canHear, active, holding, state, interim, error, deaf, unheard, start, pause, restartListening, hold, unlock, submit, stopSpeaking, readLevel, speak };
}
