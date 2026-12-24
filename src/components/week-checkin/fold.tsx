import { clsx } from "clsx";

/** Content that glides open in place. Closed, it can't be reached by tap, keyboard or screen reader. */
export function Fold({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  return (
    <div
      id={id}
      className={clsx(
        "grid transition-[grid-template-rows,visibility] duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
        open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
      )}
    >
      {/* The small side bleed keeps focus outlines from being clipped by the fold. */}
      <div className="-mx-1 min-h-0 overflow-hidden px-1" inert={!open}>
        {children}
      </div>
    </div>
  );
}
