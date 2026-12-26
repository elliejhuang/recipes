"use client";

import Link from "next/link";
import { clsx } from "clsx";
import { Orb } from "./orb";

const still = () => 0;

/** The orb as a way into cooking a meal, where voice mode waits for a tap. `size` is the orb; the tap target around it is at least 44px. */
export function VoiceLink({ href, label, size, className }: { href: string; label: string; size: number; className?: string }) {
  return (
    <Link href={href} aria-label={label} className={clsx("flex items-center justify-center rounded-full", className)}>
      <span className="block overflow-hidden rounded-full bg-white">
        <Orb state="idle" readLevel={still} size={size} />
      </span>
    </Link>
  );
}
