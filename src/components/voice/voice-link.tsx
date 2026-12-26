"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { Orb } from "./orb";

const still = () => 0;

/** The orb as a way into cooking a meal, where voice mode waits for a tap. `size` is the orb; the tap target around it is at least 44px. */
export function VoiceLink({ href, label, size, className, onOpen }: { href: string; label: string; size: number; className?: string; /** Runs on the tap; the page changes when it's done. */ onOpen?(): Promise<unknown> }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      aria-label={label}
      // Only a plain tap: not when it's opening in another tab.
      onNavigate={(e) => {
        if (!onOpen) return;
        e.preventDefault();
        void onOpen().then(() => router.push(href));
      }}
      className={clsx("flex items-center justify-center rounded-full", className)}
    >
      <span className="block overflow-hidden rounded-full bg-white">
        <Orb state="idle" readLevel={still} size={size} />
      </span>
    </Link>
  );
}
