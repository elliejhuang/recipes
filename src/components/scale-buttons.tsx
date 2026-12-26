import { SCALES } from "@/lib/scale-line";

const NAME: Record<(typeof SCALES)[number], [shown: string, said: string]> = {
  0.5: ["½×", "Halve the amounts"],
  2: ["2×", "Double the amounts"],
  4: ["4×", "Quadruple the amounts"],
};

/** Ellie, Dec 26: half, double or quadruple a recipe in one tap. Each tap changes the amounts as they are now. */
export function ScaleButtons({ onScale, disabled }: { onScale(factor: number): void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Change all amounts" className="flex items-center justify-between gap-3">
      <span aria-hidden className="text-[13px] leading-5 text-grape">Change all amounts</span>
      <span className="flex gap-1.5">
        {SCALES.map((factor) => (
          <button
            key={factor}
            type="button"
            aria-label={NAME[factor][1]}
            disabled={disabled}
            onClick={() => onScale(factor)}
            className="h-11 min-w-12 rounded-btn bg-white/60 px-3 text-[15px] leading-5 font-medium text-ink tabular-nums hover:bg-white focus-visible:outline-ink disabled:opacity-60"
          >
            {NAME[factor][0]}
          </button>
        ))}
      </span>
    </div>
  );
}
