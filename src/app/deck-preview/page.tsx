"use client";

import { MealDeck } from "@/components/deck";
import { fixtureDeck } from "@/lib/plan/fixtures";
import type { DeckActions } from "@/lib/plan/types";

const later = (name: string, ...args: unknown[]) => {
  console.log(`[deck-preview] ${name}`, ...args);
  return new Promise<void>((resolve) => setTimeout(resolve, 300));
};

const actions: DeckActions = {
  done: (id) => later("done", id),
  skip: (id) => later("skip", id),
  swap: (id, key) => later("swap", id, key),
  undo: (id) => later("undo", id),
};

export default function DeckPreview() {
  return <MealDeck data={fixtureDeck} actions={actions} />;
}
