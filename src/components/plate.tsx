import { memo } from "react";
import { clsx } from "clsx";

/** The colours of the icon's cut-open fig (lib/app-icon.tsx), plus a glaze and a leaf. */
const SKIN = "#5d3b66";
const FLESH = "#d8495c";
const SEED = "#f08a93";
const ROSE = "#f3a9b8";
const GLAZE = "#fdf6ee";
const LEAF = "#7f9a6a";
const INK = "#2b2338";

/** `n` copies of a motif, evenly round the rim. Draw it at the top of a 200-unit plate; the rim there runs from y 0 to 22. */
function around(n: number, motif: React.ReactNode, from = 0) {
  return Array.from({ length: n }, (_, i) => (
    <g key={i} transform={`rotate(${from + (i * 360) / n} 100 100)`}>
      {motif}
    </g>
  ));
}

const ground = (color: string) => <circle cx="100" cy="100" r="100" fill={color} />;
const line = (r: number, color: string, width = 1.4) => <circle cx="100" cy="100" r={r} fill="none" stroke={color} strokeWidth={width} />;

/** One ring of `n` squares and `n` gaps. */
const squares = (r: number, n: number, color: string, turn: number) => (
  <circle cx="100" cy="100" r={r} fill="none" stroke={color} strokeWidth="7.4" pathLength={2 * n} strokeDasharray="1 1" transform={`rotate(${turn} 100 100)`} />
);

const RIMS = {
  /** Cut figs, as on the icon, with a leaf between each. */
  figs: (
    <>
      {ground(GLAZE)}
      {line(98.2, ROSE, 2.4)}
      {around(
        9,
        <g transform="translate(88.75 0.6) scale(0.225)">
          <path d="M44 11C44 7.5 56 7.5 56 11C56 17 56.5 21 58 25C62 36 84 46 84 67C84 83 69 92 50 92C31 92 16 83 16 67C16 46 38 36 42 25C43.5 21 44 17 44 11Z" fill={SKIN} />
          <path d="M50 30C54 38 77 47 77 67C77 79 65 86 50 86C35 86 23 79 23 67C23 47 46 38 50 30Z" fill={FLESH} />
          <circle cx="50" cy="52" r="4.5" fill={ROSE} />
          <circle cx="38" cy="66" r="4.5" fill={ROSE} />
          <circle cx="62" cy="66" r="4.5" fill={ROSE} />
        </g>,
      )}
      {around(9, <path d="M100 4.5C105 8 105 14 100 18.5C95 14 95 8 100 4.5Z" fill={LEAF} transform="translate(-20 -1.5) scale(1.2)" />, 20)}
    </>
  ),
  /** A leafy vine with small figs on it. */
  vine: (
    <>
      {ground(GLAZE)}
      {line(98.2, LEAF, 2.4)}
      {line(88, LEAF, 1.8)}
      {around(15, <path d="M100 12C100 6 106 3.6 113 4.4C112.5 10.5 107 13.5 100 12Z" fill={LEAF} />)}
      {around(15, <path d="M100 12C100 18 106 20.4 113 19.6C112.5 13.5 107 10.5 100 12Z" fill={LEAF} />, 12)}
      {around(5, <circle cx="100" cy="12" r="5.6" fill={SKIN} />, -3)}
    </>
  ),
  /** Rose, with a scalloped white well and a dot in each scallop. */
  scallops: (
    <>
      {ground(ROSE)}
      {around(20, <circle cx="100" cy="20" r="12.4" fill={GLAZE} />)}
      {around(20, <circle cx="100" cy="14.5" r="2.6" fill={FLESH} />)}
    </>
  ),
  /** The inside of a fig: seeds pointing out from the middle. */
  seeds: (
    <>
      {ground(FLESH)}
      {around(30, <ellipse cx="100" cy="5.8" rx="1.7" ry="2.8" fill={ROSE} />)}
      {around(30, <ellipse cx="100" cy="11.6" rx="1.7" ry="2.8" fill={SEED} />, 6)}
      {around(30, <ellipse cx="100" cy="17.4" rx="1.5" ry="2.4" fill={ROSE} />)}
    </>
  ),
  /** Picnic checks in fig purple. */
  checks: (
    <>
      {ground(GLAZE)}
      {squares(96.3, 36, SKIN, 0)}
      {squares(88.9, 36, SKIN, 5)}
      {squares(81.5, 36, SKIN, 0)}
    </>
  ),
  /** The icon's side-eye, all the way round. */
  eyes: (
    <>
      {ground(SKIN)}
      {around(
        9,
        <>
          <circle cx="93.4" cy="11" r="6" fill="#ffffff" />
          <circle cx="106.6" cy="11" r="6" fill="#ffffff" />
          <circle cx="91" cy="11" r="3.3" fill={INK} />
          <circle cx="104.2" cy="11" r="3.3" fill={INK} />
        </>,
      )}
      {around(9, <circle cx="100" cy="11" r="2.4" fill={SEED} />, 20)}
    </>
  ),
};

export type PlateName = keyof typeof RIMS;
export const PLATES = Object.keys(RIMS) as PlateName[];

/** Each recipe keeps the same plate everywhere, whatever is added or removed around it. */
export const plateFor = (recipeId: number): PlateName => PLATES[recipeId % PLATES.length];

/** The painted rim. Memoized: the wheel re-renders on every frame it turns, and this never changes. */
const Rim = memo(function Rim({ name }: { name: PlateName }) {
  return (
    <svg aria-hidden data-plate={name} viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 size-full">
      {RIMS[name]}
      <circle cx="100" cy="100" r="78" fill={GLAZE} />
    </svg>
  );
});

/** A decorated plate that fills its round, positioned box, with the photo as the food on it. */
export function Plate({ recipeId, className, children }: { recipeId: number; className?: string; children: React.ReactNode }) {
  return (
    <>
      <Rim name={plateFor(recipeId)} />
      <div className={clsx("absolute inset-[12.5%] flex items-center justify-center overflow-hidden rounded-full", className)}>{children}</div>
    </>
  );
}
