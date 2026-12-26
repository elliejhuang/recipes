"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { TASTES, byTaste, dishes, type Dish, type HistoryMeal, type MadeMeal, type Taste } from "@/lib/plan/checkin";
import { FoodIcon } from "../food-icons";
import { PERIOD_COLOR, PERIOD_LABEL } from "@/lib/plan/types";
import { Stars } from "./made-card";

const FIRST = 5; // cards shown before "Show all"
const EMPTY: Record<Taste, string> = {
  All: "Meals you mark made show up here.",
  Liked: "Meals you rate 4 or 5 stars show up here.",
  "Didn’t like": "Meals you rate 1 or 2 stars show up here.",
};
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function DishCard({ dish, onEdit }: { dish: Dish; onEdit(): void }) {
  const meta = [PERIOD_LABEL[dish.period], day(dish.lastMade), dish.times > 1 && `${dish.times} times`].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      data-card
      onClick={onEdit}
      className="flex min-h-[76px] w-full items-center gap-3 rounded-[20px] px-5 py-4 text-left text-ink focus-visible:outline-2 focus-visible:outline-ink"
      style={{ backgroundColor: PERIOD_COLOR[dish.period] }}
    >
      {dish.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- her own upload, shown at thumbnail size
        <img src={dish.photoUrl} alt="" className="-ml-1 size-11 shrink-0 rounded-full object-cover" />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[13px] leading-5 text-fig">
            <FoodIcon name={dish.period} size={20} className="-ml-0.5 shrink-0" />
            {meta}
          </span>
        <span className="line-clamp-2 text-[15px] leading-5 font-semibold [overflow-wrap:anywhere]">{dish.title}</span>
        {dish.note && <span className="line-clamp-2 text-[13px] leading-5 text-fig">“{dish.note}”</span>}
      </span>
      {dish.rating ? <Stars rating={dish.rating} /> : <span className="shrink-0 text-[13px] leading-5 font-medium text-fig">Rate</span>}
    </button>
  );
}

/** Everything she has made, newest first, with the ones she liked and didn't like a tap away. Tap a card to change it. */
export function History({ history, onEdit }: { history: HistoryMeal[]; onEdit(m: MadeMeal): void }) {
  const [taste, setTaste] = useState<Taste>("All");
  const [all, setAll] = useState(false);
  const list = byTaste(dishes(history), taste);
  const shown = all || list.length === FIRST + 1 ? list : list.slice(0, FIRST);
  return (
    <div data-history>
      <div role="group" aria-label="Show" className="mb-3 flex gap-2">
        {TASTES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={t === taste}
            onClick={() => {
              setTaste(t);
              setAll(false);
            }}
            className={clsx("min-h-11 rounded-btn px-4 text-[15px] leading-5 font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ink", t === taste ? "bg-fig text-white" : "bg-white text-ink")}
          >
            {t}
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="flex flex-col gap-3">
          {shown.map((d) => (
            <li key={d.id}>
              <DishCard dish={d} onEdit={() => onEdit(d)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] leading-5 text-secondary">{EMPTY[taste]}</p>
      )}
      {list.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 min-h-11 w-full rounded-btn text-[15px] leading-5 font-medium text-ink focus-visible:outline-2 focus-visible:outline-ink">
          Show all {list.length}
        </button>
      )}
    </div>
  );
}
