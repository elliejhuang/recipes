"use client";

import { useSyncExternalStore } from "react";

/** "2026-12-16" in the device's own time zone. */
export const localIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Re-read at local midnight, and when the phone comes back from sleep (the app
// left open overnight should say Today about the new day).
function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = setTimeout(() => {
      onChange();
      arm();
    }, next.getTime() - now.getTime() + 1000);
  };
  arm();
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/**
 * Today's date as the device sees it. The server renders with its own guess
 * (`fallback`): it runs in UTC, which is already tomorrow by evening in New York.
 */
export function useToday(fallback: string) {
  return useSyncExternalStore(subscribe, () => localIso(new Date()), () => fallback);
}
