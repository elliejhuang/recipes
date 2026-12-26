import { memo } from "react";
import { PLATE_INSET } from "@/lib/motion/photo-flight";

/** The colours of the icon's cut-open fig (lib/app-icon.tsx), plus a glaze and a leaf. */
export const SKIN = "#5d3b66";
export const FLESH = "#d8495c";
const SEED = "#f08a93";
export const ROSE = "#f3a9b8";
export const GLAZE = "#fdf6ee";
export const LEAF = "#7f9a6a";
const LILAC = "#e9d2f4";
export const MAUVE = "#b99ac6";
export const BLUSH = "#fce4e6";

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
  <circle cx="100" cy="100" r={r} fill="none" stroke={color} strokeWidth="6.5" pathLength={2 * n} strokeDasharray="1 1" transform={`rotate(${turn} 100 100)`} />
);

/** A slice down the middle of a fig, stem out, at the top of the plate. */
const slice = (
  <>
    <path d="M98.8 1.4C99.4 0.9 101 0.9 101.4 1.5C101.5 3.6 102.4 5 104.4 6.8C107.3 9.3 109 11.4 108.8 14.4C108.5 18.8 104.8 21.2 100 21.2C95 21.2 91.3 18.7 91.2 14.3C91.1 11.2 93 9.2 95.7 6.8C97.7 5 98.7 3.6 98.8 1.4Z" fill={SKIN} />
    <path d="M100.1 4C100.8 5.8 102 6.9 103.5 8.2C106 10.4 107.6 12 107.5 14.4C107.2 18 104.2 20 100 20C95.7 20 92.6 17.9 92.5 14.3C92.4 11.9 94.1 10.3 96.6 8.2C98.2 6.9 99.5 5.8 100.1 4Z" fill="#f6ead2" />
    <path d="M100.1 7.2C101 8.4 102.2 9.2 103.4 10.3C105.2 11.9 106 13 105.9 14.6C105.6 17.2 103.4 18.6 100 18.6C96.6 18.6 94.2 17.2 94.1 14.5C94 12.9 95 11.8 96.8 10.3C98.1 9.2 99.3 8.4 100.1 7.2Z" fill={FLESH} />
    <path d="M100.2 11.4C101.1 12.5 102 13.3 101.8 14.5C101.6 15.6 100.8 16 99.9 15.9C98.8 15.8 98.2 15.1 98.3 14.1C98.4 13 99.5 12.4 100.2 11.4Z" fill="#a92f47" />
    {/* Seeds, in two loose rings round the hollow. */}
    <path
      d="M100.2 9.4V10M97.9 10.9L98.2 11.4M102.4 10.8L102.1 11.3M96 12.9L96.6 13.2M104.2 12.7L103.6 13M95.5 15.2L96.1 15.1M104.6 15L104 15M96.8 16.9L97.2 16.5M103.3 16.9L102.9 16.5M98.7 17.7L98.8 17.2M101.4 17.7L101.3 17.2M97 14.4L97.3 14.4M103 14L102.7 14.1M98.9 12.2L99 12.4M101.6 12L101.4 12.2"
      stroke="#fbd9a8"
      strokeWidth="0.7"
      strokeLinecap="round"
    />
  </>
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
  /** Two rows of soft purple checks between fine lines. */
  checks: (
    <>
      {ground(GLAZE)}
      {line(97.6, SKIN, 1.6)}
      {squares(91.4, 30, MAUVE, 0)}
      {squares(84.9, 30, MAUVE, 6)}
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
  /** Figs sliced down the middle, with a leaf between. */
  slices: (
    <>
      {ground(LILAC)}
      {around(10, slice)}
      {around(10, <path d="M100 5.5C103.4 8.6 103.4 13.4 100 16.5C96.6 13.4 96.6 8.6 100 5.5Z" fill={LEAF} />, 18)}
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
  /** One open flower: pale petals side by side, outlined with a fine brush. */
  petals: (
    <>
      {ground(GLAZE)}
      {around(16, <path d="M87 24C86 11 93 4.6 100 3.8C107 4.6 114 11 113 24Z" fill={ROSE} opacity="0.55" />, 11.25)}
      {around(
        16,
        <>
          <path d="M87 25C82.5 13 91 6.4 100 4.6C109 6.4 117.5 13 113 25" fill={BLUSH} stroke={ROSE} strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M100 22V14.5" stroke={ROSE} strokeWidth="1.1" strokeLinecap="round" />
        </>,
      )}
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
