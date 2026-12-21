"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { groceryItems } from "@/db/schema";

export type RestoredItem = {
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  position: number;
  detail: string | null;
  isManual: boolean;
};

/** Puts back an item that was just deleted (the Undo on the delete toast). */
export async function restoreGroceryItem(listId: number, item: RestoredItem) {
  await db.insert(groceryItems).values({ listId, ...item });
  revalidatePath("/groceries");
}
