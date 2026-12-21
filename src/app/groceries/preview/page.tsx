"use client";

import { GroceryLists, type GroceryActions } from "@/components/grocery-lists";
import type { GroceryListWithItems } from "@/lib/queries";

const AISLES = ["Produce", "Meat & seafood", "Dairy & eggs", "Pantry"];
const NAMES = [
  ["Spinach", 1, "bunch"], ["Cherry tomatoes", 1, "pint"], ["Lemons", 3, null], ["Salmon fillets", 1.5, "lb"],
  ["Chicken thighs", 2, "lb"], ["Greek yogurt", 32, "oz"], ["Eggs", 12, null], ["Feta", 8, "oz"],
  ["Brown rice", 2, "cup"], ["Chickpeas", 2, "can"], ["Olive oil", null, null], ["Rye bread", 1, "loaf"],
] as const;

const list: GroceryListWithItems = {
  id: 1,
  name: "Week of 2026-12-21",
  isAuto: false,
  position: 0,
  createdAt: new Date(),
  items: NAMES.map(([name, quantity, unit], i) => ({
    id: i + 1,
    listId: 1,
    name,
    quantity,
    unit,
    checked: i === 3,
    position: i,
    detail: AISLES[Math.floor(i / 3)],
    isManual: false,
    createdAt: new Date(),
  })),
} as GroceryListWithItems;

const none = async () => {};
const actions: GroceryActions = {
  add: none, toggle: none, rename: none, remove: none, restore: none, clearChecked: none,
  renameList: none, deleteList: none, createList: async () => 1,
};

/** Fixtures and no-op actions: every grocery interaction can be tried without touching the real list. */
export default function GroceriesPreview() {
  return <GroceryLists lists={[list]} initialOpenId={1} actions={actions} />;
}
