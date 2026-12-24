"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const watch = (change: () => void) => {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
};

// The service worker answers only once per page, so whichever notice hears it first remembers for the other.
let savedCopy = false;

/** Keeps a copy of the screens she opens, and says so when that copy is what she's looking at. */
export function Offline({ cooking = false }: { cooking?: boolean }) {
  const path = usePathname();
  const offline = useSyncExternalStore(watch, () => !navigator.onLine, () => false);

  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
    // Is this a saved copy, shown because the wifi was too slow?
    const heard = (e: MessageEvent) => {
      if (!e.data?.slow) return;
      savedCopy = true;
      setSlow(true);
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- known only after mount
    if (savedCopy) setSlow(true);
    navigator.serviceWorker.addEventListener("message", heard);
    navigator.serviceWorker.startMessages();
    navigator.serviceWorker.controller?.postMessage({ slow: true });
    return () => navigator.serviceWorker.removeEventListener("message", heard);
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    if (path.startsWith("/unlock")) return;
    navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ keep: location.href })).catch(() => {});
  }, [path]);

  // Voice mode covers the whole page, so it shows its own; the one in the layout would sit behind it.
  if (path.startsWith("/cook/") && !cooking) return null;
  // Groceries and the recipe page pull themselves up over the page's top padding, so this has to sit above them.
  if (!offline && slow)
    return (
      <p role="status" className="relative z-30 mx-auto mb-3 flex w-fit items-center rounded-full bg-pill pl-4 text-[13px] leading-5 text-ink">
        Slow connection. This is a saved copy.
        <button type="button" onClick={() => location.reload()} className="min-h-11 px-4 font-semibold">
          Refresh
        </button>
      </p>
    );
  if (!offline) return null;
  return (
    <p role="status" className="relative z-30 mx-auto mb-3 w-fit rounded-full bg-pill px-4 py-1.5 text-[13px] leading-5 text-ink">
      Offline. Changes won&apos;t save.
    </p>
  );
}
