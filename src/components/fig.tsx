import { memo, type ReactNode } from "react";
import { FIG_COLOR, FIG_FLESH, FIG_SKIN, SEEDS } from "@/lib/app-icon";

/** The app icon's fig without its eyes, for a 100 by 100 drawing. */
export function FigBody() {
  return (
    <>
      <path d={FIG_SKIN} fill={FIG_COLOR.skin} />
      <path d={FIG_FLESH} fill={FIG_COLOR.flesh} />
      {SEEDS.map(({ x, y, turn }) => (
        <ellipse key={`${x} ${y}`} cx={x} cy={y} rx="1.4" ry="2.1" fill={FIG_COLOR.seed} transform={`rotate(${turn} ${x} ${y})`} />
      ))}
    </>
  );
}

const PITH = "#f6ead2";

const ring = (n: number, r: number, seed: ReactNode, from = 0) =>
  Array.from({ length: n }, (_, i) => (
    <g key={`${r} ${i}`} transform={`rotate(${from + (i * 360) / n} 50 50) translate(0 ${50 - r})`}>
      {seed}
    </g>
  ));

/** A round slice of fig: skin, pale pith, red inside and seeds. Fills its box. Memoized: the wheel redraws every frame. */
export const FigSlice = memo(function FigSlice({ className }: { className?: string }) {
  return (
    <svg aria-hidden data-fig="slice" viewBox="0 0 100 100" className={className}>
      <circle cx="50" cy="50" r="50" fill={FIG_COLOR.skin} />
      <circle cx="50" cy="50" r="45" fill={PITH} />
      <circle cx="50" cy="50" r="38" fill={FIG_COLOR.flesh} />
      {ring(18, 32, <ellipse cx="50" cy="0" rx="1.4" ry="2.4" fill={PITH} />)}
      {ring(14, 25, <ellipse cx="50" cy="0" rx="1.3" ry="2.2" fill={FIG_COLOR.seed} />, 9)}
    </svg>
  );
});

/** What a recipe without a photo shows: the app icon's fig, on its rose ground (Ellie, Dec 26: not the first letter). */
export const FigPhoto = memo(function FigPhoto() {
  return (
    <svg aria-hidden data-fig="photo" viewBox="0 0 100 100" className="absolute inset-0 size-full">
      <rect width="100" height="100" fill={FIG_COLOR.ground} />
      <g transform="translate(13 9) scale(0.74)">
        <FigBody />
        <circle cx="39" cy="64" r="9" fill="#fff" />
        <circle cx="61" cy="64" r="9" fill="#fff" />
        <circle cx="35.5" cy="64" r="5" fill={FIG_COLOR.pupil} />
        <circle cx="57.5" cy="64" r="5" fill={FIG_COLOR.pupil} />
      </g>
    </svg>
  );
});

/** A whole fig from above, not cut yet: where a new recipe goes. */
export const WholeFig = memo(function WholeFig({ className }: { className?: string }) {
  return (
    <svg aria-hidden data-fig="whole" viewBox="0 0 100 100" className={className}>
      <circle cx="50" cy="50" r="50" fill={FIG_COLOR.skin} />
      {ring(12, 47, <path d="M50 0C52.6 8 52 17 50 24C48 17 47.4 8 50 0Z" fill="#7d5788" />)}
    </svg>
  );
});
