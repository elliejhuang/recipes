import { clsx } from "clsx";
import { FigBody } from "@/components/fig";
import { FIG_COLOR } from "@/lib/app-icon";
import css from "./tab-fig.module.css";

/**
 * Figg on the Make and History switch (Ellie, Dec 26: "a little bit more fun of a toggle"). It rolls along with the white
 * half: whole on Make, what's still to eat; with a bite gone on History, what's been eaten. Never takes a tap.
 */
export function TabFig({ eaten }: { eaten: boolean }) {
  return (
    <span aria-hidden data-tab-fig={eaten ? "eaten" : "whole"} className={clsx(css.seat, eaten && css.eaten)}>
      <svg viewBox="0 0 100 100" className={css.fig}>
        <mask id="tab-fig-bite">
          <rect width="100" height="100" fill="#fff" />
          <g className={css.bite}>
            <circle cx="86" cy="49" r="13" />
            <circle cx="74" cy="35" r="12" />
            <circle cx="90" cy="33" r="14" />
          </g>
        </mask>
        <g mask="url(#tab-fig-bite)">
          <FigBody />
        </g>
        <circle cx="39" cy="64" r="9" fill="#fff" />
        <circle cx="61" cy="64" r="9" fill="#fff" />
        <g className={css.pupils}>
          <circle cx="39" cy="64" r="5" fill={FIG_COLOR.pupil} />
          <circle cx="61" cy="64" r="5" fill={FIG_COLOR.pupil} />
        </g>
      </svg>
    </span>
  );
}
