import type { CSSProperties } from "react";
import { BLUSH, FLESH, GLAZE, LEAF, MAUVE, ROSE, SKIN } from "./plate";
import { FIG_FLESH, FIG_SKIN, SEEDS } from "@/lib/app-icon";
import type { PlanPeriod } from "@/lib/plan/types";

/**
 * Small painted icons in the style of the recipe plates (Ellie, Dec 26: "little Fig style hand-drawn icons to represent,
 * like, breakfast, lunch, snack, dinner, dessert"): flat plate colours inside a fig-skin line, with edges drawn a little
 * uneven on purpose. No eyes; those belong to Figg.
 */
const YOLK = "#f4b860";
const CRUST = "#e3ab72";

/** The line round everything. On the tab bar, which is the same purple, it turns cream so the shapes still stand out. */
const LINE = "var(--food-line)";
const ink = { stroke: LINE, strokeWidth: 2.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const ART = {
  /** A fried egg. */
  breakfast: (
    <>
      <path d="M23 6.5C29.5 4.6 35.6 8 37.6 13.4C39.2 17.6 43.8 20.4 43.4 27.2C43 34 37 35.2 32.4 38.6C26.6 42.8 18.4 43.6 13 39.4C8.8 36.2 4.4 32.6 4.8 25.8C5.2 19.8 9.4 18.2 12.2 14C14.8 10 17.6 8 23 6.5Z" fill={GLAZE} {...ink} />
      <path d="M24.6 15.4C30 15.2 33.6 19 33.4 24C33.2 29.2 29.4 32.4 24.4 32.4C19.2 32.4 15.8 28.8 15.8 24C15.8 19.2 19.4 15.6 24.6 15.4Z" fill={YOLK} />
      <path d="M20.2 23C20.6 21 21.8 19.8 23.8 19.4" fill="none" stroke={GLAZE} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  /** Half a sandwich, cut corner to corner. */
  lunch: (
    <>
      <path d="M27 5.6C28.4 3.8 30.4 3.8 31.6 5.8L44.4 27.4C45.6 29.6 44.6 31.4 42.2 31.4L16 32Z" fill={CRUST} {...ink} />
      <path d="M22.4 8.6C25.4 8.2 26 10.8 27.8 12.6C29.8 14.4 31.2 15.4 31.4 18C31.6 20.6 34.4 21.4 35.8 23.6C37.2 25.8 37 27.8 39 29.4C41.4 31.4 41.4 34.6 38.4 35.4L12 36Z" fill={LEAF} {...ink} />
      <path d="M17.6 13.4C18.8 11.4 21 11.4 22.2 13.4L36.2 37.8C37.4 40 36.4 42 33.8 42L6.4 42.4C3.8 42.4 2.8 40.4 4 38.2Z" fill={GLAZE} {...ink} />
      <path d="M19.8 21.4L28.6 36.4L11.2 36.6Z" fill={ROSE} stroke={ROSE} strokeWidth="3" strokeLinejoin="round" />
    </>
  ),
  /** A pair of cherries, one fig-coloured. */
  snack: (
    <>
      <path d="M15.4 27.4C16.6 18.8 20.8 11.4 28 7C29.4 14.4 31.6 20 35 25.4" fill="none" {...ink} />
      <path d="M28 7.2C32 2.8 39.4 3 43.4 8.2C38.8 13.2 31.8 12.8 28 7.2Z" fill={LEAF} {...ink} />
      <path d="M14.2 25.4C19.4 25.2 23.2 28.8 23.2 34C23.2 39.4 19.2 43.2 13.8 43.2C8.4 43.2 4.8 39.4 4.8 34.4C4.8 29.2 8.8 25.6 14.2 25.4Z" fill={FLESH} {...ink} />
      <path d="M34.8 23.8C40 23.8 43.6 27.6 43.6 32.4C43.6 37.6 39.8 41.2 34.6 41.2C29.4 41.2 25.6 37.4 25.6 32.6C25.6 27.6 29.6 23.8 34.8 23.8Z" fill={MAUVE} {...ink} />
      <path d="M9.8 33.4C10.2 31.6 11.4 30.6 13 30.4M30.4 31.6C30.8 29.8 32 28.8 33.6 28.6" fill="none" stroke={GLAZE} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  /** A lidded pot, with the plates' scallops round it. */
  dinner: (
    <>
      <path d="M8 25.4C4.6 24.8 2.8 26.4 3 28.8C3.2 31.2 5.2 32.4 8.6 31.8M40 25.4C43.4 24.8 45.2 26.4 45 28.8C44.8 31.2 42.8 32.4 39.4 31.8" fill="none" {...ink} />
      <path d="M7.8 21.4L40.4 21C40.8 27.4 40.6 32.6 39 37C37.8 40.6 35.4 42.2 31.8 42.4C26.6 42.8 21.4 42.8 16.4 42.4C12.6 42.2 10.2 40.4 9.2 37C7.8 32.4 7.6 27.6 7.8 21.4Z" fill={MAUVE} {...ink} />
      <path d="M9.4 22.6H39C39 27 34.4 28.4 31.6 25.8C29.6 29 19.4 29 16.8 25.8C14 28.4 9.4 27 9.4 22.6Z" fill={GLAZE} />
      <path d="M6 21.2C7.4 13.8 14.4 10.6 24.2 10.6C34 10.6 41 13.8 42.2 21C36 22 12.4 22.2 6 21.2Z" fill={FLESH} {...ink} />
      <path d="M24.2 4.6C26.6 4.6 28 5.8 28 7.6C28 9.6 26.6 10.6 24.2 10.6C21.8 10.6 20.4 9.6 20.4 7.6C20.4 5.8 21.8 4.6 24.2 4.6Z" fill={GLAZE} {...ink} />
      <path d="M13.4 17C14.6 15.6 16.4 14.8 18.8 14.4" fill="none" stroke={ROSE} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  /** A cupcake with a little fig on top. */
  dessert: (
    <>
      <path d="M10 28.6L38.4 28.4L35 41.2C34.6 42.8 33.6 43.6 32 43.6L16.6 43.8C15 43.8 14 43 13.6 41.4Z" fill={GLAZE} {...ink} />
      <path d="M18.4 33L19.6 39.4M24.2 33V39.4M30 33L28.8 39.4" fill="none" stroke={ROSE} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M11.4 30C6.6 30 4.4 26.8 5.4 23.4C6.2 20.8 8.4 19.6 11 19.8C11.2 15.4 15 13 19 13.6H29.4C33.6 13 37 15.6 37 19.8C40 19.6 42.4 21 43 23.8C43.6 27.4 41.2 30 36.8 30C33.6 30 32.6 28.6 30.4 28.6C28 28.6 27 30.4 24 30.4C21 30.4 20 28.6 17.6 28.6C15.4 28.6 14.4 30 11.4 30Z" fill={ROSE} {...ink} />
      <path d="M12.4 24.2C13 22.4 14.4 21.4 16.4 21.4" fill="none" stroke={GLAZE} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M24.4 3.4C24.8 6.4 31 8.2 31 13.4C31 17 28 18.8 24.2 18.8C20.4 18.8 17.4 17 17.4 13.4C17.4 8.2 23.8 6.4 24.4 3.4Z" fill={FLESH} {...ink} />
    </>
  ),
  /** The app icon's fig, without its eyes. */
  fig: (
    <g transform="translate(2 1.4) scale(0.45)">
      <path d={FIG_SKIN} fill={SKIN} />
      <path d={FIG_FLESH} fill={FLESH} />
      {SEEDS.map(({ x, y, turn }) => (
        <ellipse key={`${x} ${y}`} cx={x} cy={y} rx="2.2" ry="3.4" fill={ROSE} transform={`rotate(${turn} ${x} ${y})`} />
      ))}
    </g>
  ),
  /** Plan: a calendar page. */
  plan: (
    <>
      <path d="M12.4 9.4L35.8 9C39.4 9 41.6 11 41.8 14.6C42.2 21.6 42.2 28.6 41.8 35.6C41.6 39.4 39.6 41.4 36 41.6C28 42.2 20 42.2 12.2 41.6C8.4 41.4 6.4 39.4 6.2 35.8C5.8 28.8 5.8 21.8 6.2 14.8C6.4 11.4 8.6 9.4 12.4 9.4Z" fill={GLAZE} {...ink} />
      <path d="M12.4 10.6L35.8 10.4C38.6 10.4 40.2 12 40.4 14.6L40.6 19.6L7.4 19.8L7.6 15C7.8 12.2 9.4 10.6 12.4 10.6Z" fill={FLESH} />
      <path d="M15.6 5.4V12.6M32.4 5.2V12.4" fill="none" stroke={LINE} strokeWidth="7" strokeLinecap="round" />
      <path d="M15.6 5.4V12.6M32.4 5.2V12.4" fill="none" stroke={ROSE} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M15 27.2H15.1M24 27H24.1M33 27.2H33.1M15 35H15.1" stroke={MAUVE} strokeWidth="5" strokeLinecap="round" />
      <path d="M24 34.9H24.1" stroke={FLESH} strokeWidth="6.4" strokeLinecap="round" />
    </>
  ),
  /** Recipes: an open cookbook with a ribbon. */
  recipes: (
    <>
      <path d="M4.4 12.4L43.6 12.2C44.6 21.4 44.6 30.8 43.6 40L26.8 40.4L24 42.4L21.2 40.4L4.4 40C3.4 30.8 3.4 21.4 4.4 12.4Z" fill={FLESH} {...ink} />
      <path d="M24 11.6C20 7.4 13.6 6.2 7.8 7.4C7.2 16.6 7.2 25.6 7.8 34.8C13.8 33.6 19.8 34.6 24 38.4C28.2 34.6 34.2 33.6 40.2 34.8C40.8 25.6 40.8 16.6 40.2 7.4C34.4 6.2 28 7.4 24 11.6Z" fill={GLAZE} {...ink} />
      <path d="M24 12V37" fill="none" stroke={MAUVE} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M12.8 15.6C14.8 15.4 16.6 15.8 18.6 16.8M12.8 22.8C14.8 22.6 16.6 23 18.6 24" fill="none" stroke={MAUVE} strokeWidth="2.8" strokeLinecap="round" />
      <path d="M30 8.4L36.4 7.2V22.4L33.2 19.8L30 23.4Z" fill={LEAF} />
    </>
  ),
  /** Groceries: an apple. */
  groceries: (
    <>
      <path d="M23.8 15.4C28 11.8 34.6 11.6 38.8 15.6C43.4 20 43 28.2 39.6 34.6C36.4 40.8 31.4 44.4 27.6 42.8C25 41.8 22.8 41.8 20.4 42.8C16.4 44.4 11.4 40.6 8.4 34.6C5 28 5 19.8 9.4 15.6C13.4 11.6 19.8 11.8 23.8 15.4Z" fill={FLESH} {...ink} />
      <path d="M24 16.4C23.6 12.4 24 9.4 25.4 6.4" fill="none" stroke={CRUST} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M26.4 10C27.4 4.6 32.4 2 38.2 3C37.6 8.8 32.2 12 26.4 10Z" fill={LEAF} {...ink} strokeWidth="2" />
      <path d="M12.4 25.6C12.2 22.4 13.4 20 16 18.8" fill="none" stroke={BLUSH} strokeWidth="3" strokeLinecap="round" />
    </>
  ),
};

export type FoodIconName = PlanPeriod | "fig" | "plan" | "recipes" | "groceries";

/** Decoration beside a word that says the same thing, so screen readers skip it. */
export function FoodIcon({ name, size = 22, onFig = false, className }: { name: FoodIconName; size?: number; /** On the fig-purple tab bar. */ onFig?: boolean; className?: string }) {
  return (
    <svg aria-hidden data-food-icon={name} width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} style={{ "--food-line": onFig ? GLAZE : SKIN } as CSSProperties}>
      {ART[name]}
    </svg>
  );
}
