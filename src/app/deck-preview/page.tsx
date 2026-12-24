"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { MealDeck } from "@/components/deck";
import type { CookedActions } from "@/components/deck/cooked-sheet";
import { fixtureDeck } from "@/lib/plan/fixtures";
import type { CookedMeal, DeckActions } from "@/lib/plan/types";

const later = (name: string, ...args: unknown[]) => {
  console.log(`[deck-preview] ${name}`, ...args);
  return new Promise<void>((resolve) => setTimeout(resolve, 300));
};

const actions: DeckActions = {
  done: (id) => later("done", id),
  skip: (id) => later("skip", id),
  swap: (id, key) => later("swap", id, key),
  restore: (id, date) => later("restore", id, date),
  putBack: (id, place) => later("putBack", id, place),
  undo: (id) => later("undo", id),
};

const cookedActions: CookedActions = {
  rate: (id, rating, note) => later("rate", id, rating, note),
  saveToWheel: (id) => later("saveToWheel", id),
  uploadPhoto: async (_recipeId, file) => {
    await later("uploadPhoto", file.name);
    return URL.createObjectURL(file);
  },
};

function Preview() {
  const open = useSearchParams().get("cooked");
  const meal = open ? (fixtureDeck.meals.find((m) => m.status === "queued") ?? null) : null;
  const cooked: CookedMeal | null = meal
    ? { mealId: meal.id, recipeId: meal.recipeId, title: meal.title, rating: null, note: null, inRotation: false, photoUrl: null }
    : null;
  return (
    <MealDeck
      data={fixtureDeck}
      actions={actions}
      cookedActions={cookedActions}
      initialCooked={cooked}
      cookHref={() => "/cook/preview"}
      importHref="/plan/import"
    />
  );
}

export default function DeckPreview() {
  return (
    <Suspense>
      <Preview />
    </Suspense>
  );
}
