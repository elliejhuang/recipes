import { GroceryLists } from "@/components/grocery-lists";
import { getWeekListId } from "@/lib/plan/server";
import { ensureAutoList, getGroceryLists } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function GroceriesPage({
  searchParams,
}: {
  searchParams: Promise<{ list?: string }>;
}) {
  const { list } = await searchParams;
  // A fresh database has no lists at all, and the auto one is always there.
  await ensureAutoList();
  const lists = await getGroceryLists();
  // The Groceries tab sends ?list=week: open this week's list.
  const weekListId = await getWeekListId();
  const openId = list === "week" ? weekListId : Number(list) || null;

  return <GroceryLists lists={lists} initialOpenId={openId} weekListId={weekListId} />;
}
