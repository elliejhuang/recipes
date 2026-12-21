"use server";

import { inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { groceryItems } from "@/db/schema";

/** Ticks (or unticks) grocery rows from voice: "I got eggs and spinach". */
export async function checkGroceries(ids: number[], checked: boolean) {
  const clean = ids.filter((n) => Number.isInteger(n));
  if (!clean.length) return;
  await db.update(groceryItems).set({ checked }).where(inArray(groceryItems.id, clean));
  revalidatePath("/groceries");
}
