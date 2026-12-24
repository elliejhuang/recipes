"use client";

import { useEffect, useRef, useState } from "react";
import { Apple, Carrot, Cherry, Croissant, Egg, Fish, Salad, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { primeWheelSound, wheelClick } from "@/lib/wheel-sound";
import { useReducedMotion } from "./use-reduced-motion";
import styles from "./wheel-step.module.css";

// The rest of the wheel. The first place, at the top, is left empty for the new dish.
const OTHERS: [LucideIcon, string][] = [
  [Carrot, "bg-lemon"], [Fish, "bg-sky-soft"], [Cherry, "bg-thistle"], [Egg, "bg-lemon"], [Salad, "bg-sky-soft"], [Croissant, "bg-thistle"], [Apple, "bg-lemon"],
];
const SPOT = 360 / (OTHERS.length + 1); // degrees between places
const LAND_MS = 420; // the dish reaches its place
const SPIN_MS = 1300; // then the wheel turns once
const REST_MS = 700; // a moment to see it there before the sheet closes

/** The page after a good rating: the dish waits in the middle of the wheel, and adding it drops it in and spins. */
export function WheelStep({ title, image, onAdd, onClose }: { title: string; image: string | null; onAdd(): Promise<void>; onClose(): void }) {
  const [state, setState] = useState<"ask" | "saving" | "added">("ask");
  const [failed, setFailed] = useState(false);
  const still = useReducedMotion();
  const heading = useRef<HTMLHeadingElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const added = state === "added";

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  async function add() {
    if (state !== "ask") return;
    primeWheelSound();
    setFailed(false);
    setState("saving");
    try {
      await onAdd();
    } catch {
      setState("ask");
      setFailed(true);
      return;
    }
    setState("added");
    const later = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
    // One click per place that passes the top, slowing down as the wheel does.
    if (!still) OTHERS.forEach((_, i) => later(LAND_MS + SPIN_MS * (1 - Math.cbrt(1 - (i + 1) / (OTHERS.length + 1))), () => wheelClick()));
    later(still ? 1200 : LAND_MS + SPIN_MS + REST_MS, onClose);
  }

  return (
    <div className="flex flex-col items-center text-center">
      <div aria-hidden data-wheel-art className={clsx("relative mt-2 size-64", styles.stage)}>
        <div className={clsx("absolute inset-0", added && styles.spin)} style={{ animationDuration: `${SPIN_MS}ms`, animationDelay: `${LAND_MS}ms` }}>
          <span className={clsx(styles.place, "rounded-full border-2 border-dashed border-strong transition-opacity duration-300", added && "opacity-0")} style={{ rotate: "0deg" }} />
          {OTHERS.map(([Icon, color], i) => (
            <span key={i} className={styles.place} style={{ rotate: `${(i + 1) * SPOT}deg` }}>
              <span className={clsx("flex size-full items-center justify-center rounded-full text-grape", color, styles.pop)} style={{ rotate: `${-(i + 1) * SPOT}deg`, animationDelay: `${120 + i * 45}ms` }}>
                <Icon size={22} strokeWidth={1.75} />
              </span>
            </span>
          ))}
          <span data-dish className={clsx("absolute flex items-center justify-center overflow-hidden rounded-full bg-grape text-[40px] font-semibold text-white", styles.dish, added && styles.landed)} style={{ transitionDuration: `${LAND_MS}ms` }}>
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element -- already loaded by the page behind
              <img src={image} alt="" className="size-full object-cover" />
            ) : (
              title.slice(0, 1).toUpperCase()
            )}
          </span>
        </div>
      </div>

      <h2 ref={heading} tabIndex={-1} className="mt-5 text-[22px] leading-7 font-medium text-balance text-ink outline-none" aria-live="polite">
        {added ? "It’s on your wheel" : "Add it to your wheel?"}
      </h2>
      <p className="mt-1 line-clamp-2 min-h-10 max-w-72 text-[15px] leading-5 text-secondary [overflow-wrap:anywhere]">{added ? title : `${title} could come up next time you spin.`}</p>
      {failed && <p role="alert" className="mt-3 text-[13px] leading-5 text-warn">Couldn’t add it. Try again.</p>}

      <div className={clsx("mt-6 flex w-full flex-col gap-1 transition-opacity duration-200", added && "opacity-0")} inert={added}>
        <button type="button" onClick={() => void add()} disabled={state !== "ask"} className="h-14 w-full rounded-full bg-lemon text-[17px] font-semibold text-ink hover:bg-[#e6e1a8]">
          {state === "saving" ? "Adding…" : "Add to wheel"}
        </button>
        <button type="button" onClick={onClose} disabled={state !== "ask"} className="h-11 w-full rounded-full text-[15px] font-medium text-secondary hover:text-ink">
          Not now
        </button>
      </div>
    </div>
  );
}
