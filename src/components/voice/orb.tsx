"use client";

import { useEffect, useRef } from "react";
import { clsx } from "clsx";
import type { VoiceState } from "@/lib/voice/use-voice";
import css from "./orb.module.css";

/**
 * The Siri-like orb. Idle breathes, listening swells with your voice (the
 * mic level when we have it, pulses from the transcript when we don't),
 * thinking churns, speaking rolls. With reduced motion it holds still.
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
      if (s === "listening") target = readLevel();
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
