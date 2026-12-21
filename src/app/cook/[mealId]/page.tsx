import { notFound } from "next/navigation";
import { CookLive } from "@/components/voice/cook-live";
import { getCookData } from "@/lib/cook/server";

export const dynamic = "force-dynamic";

export default async function CookPage({ params }: { params: Promise<{ mealId: string }> }) {
  const { mealId } = await params;
  const data = await getCookData(Number(mealId));
  if (!data) notFound();
  return <CookLive data={data} />;
}
