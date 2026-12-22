import { useSyncExternalStore } from "react";

/* Feedback r1b: the tab island exposes a slot at its right end; the Plan page portals the voice orb into it. */
let slot: HTMLElement | null = null;
const listeners = new Set<() => void>();
export function setNavSlot(el: HTMLElement | null) {
  slot = el;
  listeners.forEach((l) => l());
}
export function useNavSlot() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    () => slot,
    () => null,
  );
}
