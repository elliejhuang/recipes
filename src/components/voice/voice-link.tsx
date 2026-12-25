"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { useNavSlot } from "@/components/nav-slot";
import { unlockKokoro } from "@/lib/voice/kokoro";
import { Orb } from "./orb";

const still = () => 0;

/** iOS only lets speech play after a tap: a silent utterance on the press unlocks it for the voice screen. */
function primeSpeech() {
  if (!(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis?.speak(u);
  } catch {}
}

/** The orb as a way into voice mode. `size` is the orb; the tap target around it is at least 44px. */
export function VoiceLink({ href, label = "Voice mode", size = 56, className }: { href: string; label?: string; size?: number; className?: string }) {
  return (
    <Link href={href} aria-label={label} onPointerDown={primeSpeech} onClick={unlockKokoro} className={clsx("flex items-center justify-center rounded-full", className)}>
      <span className="block overflow-hidden rounded-full bg-white">
        <Orb state="idle" readLevel={still} size={size} />
      </span>
    </Link>
  );
}

/** The bar's orb on Plan, which knows from its own cards (saved or not yet) what's next to cook. */
export function PlanVoiceTab({ href = "/cook/next?listen=1" }: { href?: string }) {
  const slot = useNavSlot();
  return slot && createPortal(<VoiceLink href={href} className="ml-1 size-14" />, slot);
}
