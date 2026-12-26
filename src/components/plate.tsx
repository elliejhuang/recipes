import { memo } from "react";
import { PLATE_INSET } from "@/lib/motion/photo-flight";

/** The colours of the icon's cut-open fig (lib/app-icon.tsx), plus a glaze and a leaf. */
const SKIN = "#5d3b66";
const FLESH = "#d8495c";
const SEED = "#f08a93";
const ROSE = "#f3a9b8";
const GLAZE = "#fdf6ee";
const LEAF = "#7f9a6a";
const LILAC = "#e9d2f4";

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
  /** Pairs of cherries, with a dot between. */
  cherries: (
    <>
      {ground(GLAZE)}
      {line(98.2, FLESH, 2.4)}
      {around(
        10,
        <>
          <path d="M94.5 15C95.5 10 98 6.5 102 5C102.5 9 104 11.5 106 14" fill="none" stroke={LEAF} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M101.5 5.4C104 2.8 108.5 2.8 111.5 5.6C108 8.2 104 8 101.5 5.4Z" fill={LEAF} />
          <circle cx="94" cy="16" r="4.4" fill={FLESH} />
          <circle cx="106" cy="15.6" r="4.4" fill={SKIN} />
        </>,
      )}
      {around(10, <circle cx="100" cy="11.5" r="1.8" fill={ROSE} />, 18)}
    </>
  ),
  /** Figs sliced across into rounds, on lilac. */
  slices: (
    <>
      {ground(LILAC)}
      {around(
        12,
        <>
          <circle cx="100" cy="11" r="8.6" fill={SKIN} />
          <circle cx="100" cy="11" r="7" fill={GLAZE} />
          <circle cx="100" cy="11" r="5.3" fill={FLESH} />
          <circle cx="100" cy="8.4" r="1" fill={GLAZE} />
          <circle cx="97.7" cy="12.4" r="1" fill={GLAZE} />
          <circle cx="102.3" cy="12.4" r="1" fill={GLAZE} />
        </>,
      )}
      {around(12, <circle cx="100" cy="11" r="1.9" fill={SKIN} />, 15)}
    </>
  ),
  /** A white wave on fig purple, with a dot in each dip. */
  waves: (
    <>
      {ground(SKIN)}
      {around(18, <path d="M84.55 12.35C91.4 -6.4 102.6 27.7 115.45 12.35" fill="none" stroke={GLAZE} strokeWidth="2.6" strokeLinecap="round" />)}
      {around(18, <circle cx="100" cy="4.8" r="1.9" fill={ROSE} />, 4)}
      {around(18, <circle cx="100" cy="17.6" r="1.9" fill={ROSE} />, -5)}
    </>
  ),
  /** White daisies on rose. */
  daisies: (
    <>
      {ground(ROSE)}
      {around(
        10,
        <>
          {[0, 60, 120].map((turn) => (
            <ellipse key={turn} cx="100" cy="11" rx="2.7" ry="8.2" fill={GLAZE} transform={`rotate(${turn} 100 11)`} />
          ))}
          <circle cx="100" cy="11" r="2.8" fill={FLESH} />
        </>,
      )}
      {around(10, <path d="M100 6C103 8.6 103 13.4 100 16C97 13.4 97 8.6 100 6Z" fill={LEAF} />, 18)}
    </>
  ),
  /** Long petals in two reds, like an opened flower. */
  petals: (
    <>
      {ground(GLAZE)}
      {around(26, <path d="M100 23C92 16 91 6 100 1.5C109 6 108 16 100 23Z" fill={FLESH} />)}
      {around(26, <path d="M100 21C96.5 16 96 10 100 6.5C104 10 103.5 16 100 21Z" fill={ROSE} />)}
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
export function Plate({ recipeId, children }: { recipeId: number; children: React.ReactNode }) {
  return (
    <>
      <Rim name={plateFor(recipeId)} />
      <div className="absolute flex items-center justify-center overflow-hidden rounded-full" style={{ inset: PLATE_INSET }}>
        {children}
      </div>
    </>
  );
}
