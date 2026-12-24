import { notFound } from "next/navigation";
import { CookLive } from "@/components/voice/cook-live";
import { closeHref } from "@/lib/cook/close-href";
import { getCookData } from "@/lib/cook/server";

export const dynamic = "force-dynamic";

export default async function CookPage({ params, searchParams }: { params: Promise<{ mealId: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ mealId }, { from }] = await Promise.all([params, searchParams]);
  const data = await getCookData(Number(mealId));
  if (!data) notFound();
  return <CookLive data={data} closeHref={closeHref(from)} />;
}
