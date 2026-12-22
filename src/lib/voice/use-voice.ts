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
export type HeardHandler = (text: string, source: "voice" | "text") => string | null | Promise<string | null>;

export function useVoice(onHeard: HeardHandler) {
  const canHear = useSyncExternalStore(noSubscribe, hearingSupported, () => true);
  const [active, setActive] = useState(false);
  const [holding, setHolding] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);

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
  /** Which spoken reply is current, so a cancelled one can't resume listening. */
  const speakTok = useRef(0);
  const speakTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const handler = useRef(onHeard);
  useEffect(() => {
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
  };

  const process = useCallback(async (text: string, source: "voice" | "text") => {
    busyRef.current = true;
    setThinking(true);
    setInterim("");
    let reply: string | null = null;
    try {
      reply = await handler.current(text, source);
    } catch {
      // A handler that threw must not leave hands-free deaf: fall through to listening again.
      reply = null;
    } finally {
      busyRef.current = false;
      setThinking(false);
    }
    if (reply && (source === "voice" || activeRef.current)) speak(reply);
    else if (activeRef.current && modeRef.current === "hands-free") listen();
    // speak and listen are hoisted function declarations over refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function listen() {
    const Ctor = getCtor();
    if (!Ctor || speakingRef.current || busyRef.current || rec.current) return;
    clearRestart();
    setError(null);
    const r = new Ctor();
    const hold = modeRef.current === "hold";
    r.lang = "en-US";
    r.continuous = hold;
    r.interimResults = true;
    buffer.current = "";
    r.onresult = (e) => {
      errorRun.current = 0;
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
        setListening(false);
        void process(text, "voice");
      } else setInterim(text);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        if (!quietRef.current) setError("Microphone is blocked. Allow it in Settings, or type instead.");
        activeRef.current = false;
        setActive(false);
      } else if (e.error === "audio-capture" || e.error === "language-not-supported") {
        // Retrying can't fix these: stop and say so instead of looping.
        setError(e.error === "audio-capture" ? "No microphone found. Type instead." : "Speech recognition isn't available here. Type instead.");
        activeRef.current = false;
        setActive(false);
      } else if (e.error !== "aborted" && e.error !== "no-speech") {
        setError(e.error);
        if (++errorRun.current >= 3) {
          activeRef.current = false;
          setActive(false);
        }
      }
    };
    r.onend = () => {
      rec.current = null;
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
    try {
      r.start();
      setListening(true);
    } catch (err) {
      rec.current = null;
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const clearSpeakTimers = () => {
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
      if (activeRef.current && modeRef.current === "hands-free") restart.current = setTimeout(listen, 250);
    };
    if (!synth) return resume();
    // Cancelling an idle queue can swallow the next utterance in Chrome and Safari.
    if (synth.speaking || synth.pending) synth.cancel();
    // Chrome can leave the queue paused (tab switch, long reply); a paused queue says nothing.
    if (synth.paused) synth.resume?.();
    // Don't let the mic hear the answer.
    speakingRef.current = true;
    setSpeaking(true);
    const old = rec.current;
    rec.current = null;
    if (old) {
      old.onend = null;
      old.abort();
      setListening(false);
    }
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
      if (i === parts.length - 1) u.onend = finish;
      u.onerror = finish;
      return u;
    });
    // Some browsers never fire onend on long utterances.
    speakTimers.current.push(setTimeout(finish, 3000 + text.length * 95));
    // iOS keeps the audio session in record mode for a moment after the mic
    // closes, and speech started inside that window comes out silent.
    const wait = old && isIOS() ? 320 : 40;
    speakTimers.current.push(
      setTimeout(() => {
        if (tok !== speakTok.current) return;
        utterances.forEach((u) => synth.speak(u));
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
    activeRef.current = true;
    setActive(true);
    void openMeter();
    if (modeRef.current === "hands-free") listen();
  };

  const pause = () => {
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
  };

  /** Press and hold: listens only while held, then answers once. */
  const hold = {
    down: () => {
      unlock();
      quietRef.current = false;
      holdingRef.current = true;
      setHolding(true);
      wasActive.current = activeRef.current;
      modeRef.current = "hold";
      activeRef.current = true;
      setActive(true);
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
      rec.current?.stop();
    },
  };

  const stopSpeaking = () => {
    speakTok.current++;
    clearSpeakTimers();
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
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
      clearRestart();
      speakTok.current++;
      speakTimers.current.forEach(clearTimeout);
      rec.current?.abort();
      rec.current = null;
      window.speechSynthesis?.cancel();
      closeMeter();
    },
    [closeMeter],
  );

  const state: VoiceState = speaking ? "speaking" : thinking ? "thinking" : listening ? "listening" : "idle";
  return { canHear, active, holding, state, interim, error, start, pause, hold, unlock, submit, stopSpeaking, readLevel, speak };
}
