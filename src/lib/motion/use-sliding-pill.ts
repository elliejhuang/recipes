"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { EASE, wantsLessMotion } from "./curves";

const MS = 240;

/**
 * One white pill that moves to the tab you pick, instead of one going out and another coming on.
 *
 * At rest each tab draws its own pill (`[data-pill]`, the white part). When `active` changes, `slider`, a layer behind the
 * labels, shows the pill travelling while both tabs hold theirs back.
 */
export function useSlidingPill(track: RefObject<HTMLElement | null>, slider: RefObject<HTMLElement | null>, active: string) {
  const was = useRef<string | null>(null);
  useLayoutEffect(() => {
    const before = was.current;
    was.current = active;
    const layer = slider.current;
    if (before === null || before === active || !layer || wantsLessMotion()) return;
    const pill = (key: string) => track.current?.querySelector<HTMLElement>(`[data-pill="${key}"]`);
    const [from, to] = [pill(before), pill(active)];
    if (!from || !to) return;

    const box = layer.getBoundingClientRect();
    const around = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      // A fully round corner is written as millions of pixels, which iPhones draw square here. This is the size it's really drawn at.
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.height / 2, r.width / 2);
      return `inset(${r.top - box.top}px ${box.right - r.right}px ${box.bottom - r.bottom}px ${r.left - box.left}px round ${radius}px)`;
    };
    // Tapped again on the way: carry on from where the pill is.
    const moving = layer.getAnimations().length > 0;
    const start = moving ? getComputedStyle(layer).clipPath : around(from);
    layer.getAnimations().forEach((a) => a.cancel());
    layer.animate({ clipPath: [start, around(to)], opacity: [1, 1] }, { duration: MS, easing: EASE });
    for (const el of [from, to]) {
      el.getAnimations().filter((a) => a.id === "pill").forEach((a) => a.cancel());
      el.animate({ backgroundColor: ["transparent", "transparent"] }, { id: "pill", duration: MS });
    }
  }, [active, track, slider]);
}
