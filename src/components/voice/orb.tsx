"use client";

import { useEffect, useRef } from "react";
import { clsx } from "clsx";
import type { VoiceState } from "@/lib/voice/use-voice";
import css from "./orb.module.css";

/**
 * The Siri-like orb. Idle breathes. Listening is the one state with a ring
 * around it and ripples going out, and it swells with your voice (the mic
 * level when we have it, pulses from the transcript when we don't). Thinking
 * has a short arc going round, speaking rolls. With reduced motion it holds
 * still, and the ring alone says it's listening.
 */
export function Orb({
  state,
  readLevel,
  size = 96,
}: {
  state: VoiceState;
  readLevel: () => number;
  size?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let shown = 0;
    const tick = (t: number) => {
      const s = stateRef.current;
      let target = 0;
      if (s === "listening") target = 0.1 + 0.08 * Math.sin(t / 420) + 0.9 * readLevel();
      else if (s === "speaking") target = 0.35 + 0.25 * Math.sin(t / 140) * Math.sin(t / 370);
      else if (s === "thinking") target = 0.12;
      shown += (target - shown) * (target > shown ? 0.35 : 0.12);
      el.style.transform = `scale(${1 + shown * 0.22})`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [readLevel]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={clsx(css.wrap, css[state])}
      style={{ ["--orb" as string]: `${size}px` }}
    >
      <div className={css.glow} />
      {state === "listening" && (
        <>
          <div className={css.ripple} />
          <div className={clsx(css.ripple, css.late)} />
          <div className={css.ring} />
        </>
      )}
      {state === "thinking" && <div className={css.arc} />}
      <div className={css.body}>
        <div className={clsx(css.blob, css.b1)} />
        <div className={clsx(css.blob, css.b2)} />
        <div className={clsx(css.blob, css.b3)} />
        <div className={clsx(css.blob, css.b4)} />
        <div className={css.sheen} />
      </div>
    </div>
  );
}
