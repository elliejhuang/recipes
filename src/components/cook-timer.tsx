"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { ring } from "@/lib/voice/chime";
import { endTimer, finishedTimer, type FinishedTimer } from "@/lib/voice/cook-memory";

/** A timer set while cooking still rings after she leaves voice mode. Voice mode shows its own, so this stays out of it. */
export function CookTimer() {
  // Starts over each time she leaves voice mode, so one dismissed there doesn't come back here.
  return usePathname().startsWith("/cook") ? null : <Watcher />;
}

function Watcher() {
  const [done, setDone] = useState<FinishedTimer | null>(null);

  useEffect(() => {
    const look = () =>
      setDone((d) => {
        const now = finishedTimer();
        return now?.mealId === d?.mealId ? d : now;
      });
    const id = setInterval(look, 1000);
    return () => clearInterval(id);
  }, []);

  const rings = done !== null;
  useEffect(() => {
    if (!rings) return;
    ring();
    const again = [setTimeout(ring, 12_000), setTimeout(ring, 24_000)];
    return () => again.forEach(clearTimeout);
  }, [rings]);

  if (!rings) return null;
  const clear = () => {
    endTimer(done.mealId);
    setDone(null);
  };
  return (
    <div role="alert" className="fixed inset-x-4 bottom-[calc(108px+env(safe-area-inset-bottom))] z-[70] mx-auto flex max-w-md items-center gap-1 rounded-[20px] bg-lemon py-2 pr-1 pl-4 text-ink">
      <Link href={done.mealId ? `/cook/${done.mealId}` : "/cook/preview"} onClick={clear} className="min-w-0 flex-1 py-1">
        <span className="block text-[17px] leading-6 font-semibold">Time&apos;s up</span>
        <span className="block truncate text-[15px] leading-5">{done.title}</span>
      </Link>
      <button type="button" aria-label="Dismiss timer" onClick={clear} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-black/[0.05]">
        <X aria-hidden size={20} strokeWidth={1.75} />
      </button>
    </div>
  );
}
