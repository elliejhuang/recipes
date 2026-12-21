import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="file"]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * While `panel` is mounted: Tab and Shift+Tab cycle inside it, and every other
 * child of <body> (the page behind) is made inert. Focus returns to the opener on unmount.
 * `portalRoot` is the dialog's own top-level ancestor, which is left alone.
 */
export function useFocusTrap(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const opener = document.activeElement as HTMLElement | null;

    // Background: inert the siblings along the path from <body> down to the dialog.
    const inerted: HTMLElement[] = [];
    for (let node: HTMLElement = el; node.parentElement; node = node.parentElement) {
      for (const sib of Array.from(node.parentElement.children)) {
        if (sib === node || !(sib instanceof HTMLElement) || sib.inert) continue;
        if (sib.tagName === "SCRIPT" || sib.tagName === "STYLE" || sib.getAttribute("role") === "status") continue;
        sib.inert = true;
        inerted.push(sib);
      }
      if (node.parentElement === document.body) break;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.tabIndex >= 0);
      if (!items.length) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!el.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const s of inerted) s.inert = false;
      if (opener && opener.isConnected) opener.focus?.();
    };
  }, [panel]);
}
