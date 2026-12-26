"use client";

import { useEffect, useRef } from "react";
import { clsx } from "clsx";
import type { VoiceState } from "@/lib/voice/use-voice";
import { FIG_COLOR, FIG_FLESH, FIG_SKIN, SEEDS } from "@/lib/app-icon";
import css from "./orb.module.css";

/**
 * The voice button: Figg, the fig from the app icon, on its rose ground. Its eyes
 * say what it's doing. Idle glances sideways and blinks now and then; listening
 * looks straight at you, and is the one state with a ring and ripples; thinking
 * looks up and around with a short arc going round; speaking bobs. It swells with
 * your voice (the mic level when we have it, pulses from the transcript when we
 * don't). With reduced motion it holds still, and the eyes and ring do the telling.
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
      {state === "listening" && (
        <>
          <div className={css.ripple} />
          <div className={clsx(css.ripple, css.late)} />
          <div className={css.ring} />
        </>
      )}
      {state === "thinking" && <div className={css.arc} />}
      <div className={css.body}>
        <svg className={css.fig} viewBox="0 0 100 100">
          <path d={FIG_SKIN} fill={FIG_COLOR.skin} />
          <path d={FIG_FLESH} fill={FIG_COLOR.flesh} />
          {SEEDS.map(({ x, y, turn }) => (
            <ellipse key={`${x} ${y}`} cx={x} cy={y} rx="1.4" ry="2.1" fill={FIG_COLOR.seed} transform={`rotate(${turn} ${x} ${y})`} />
          ))}
          <g className={css.eyes}>
            <circle cx="39" cy="64" r="9" fill="#fff" />
            <circle cx="61" cy="64" r="9" fill="#fff" />
            <g className={css.pupils}>
              <circle cx="39" cy="64" r="5" fill={FIG_COLOR.pupil} />
              <circle cx="61" cy="64" r="5" fill={FIG_COLOR.pupil} />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
