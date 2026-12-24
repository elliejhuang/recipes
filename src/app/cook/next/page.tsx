import Link from "next/link";
import { redirect } from "next/navigation";
import { closeHref } from "@/lib/cook/close-href";
import { nextMealId } from "@/lib/plan/server";

export const dynamic = "force-dynamic";

/** Where the bar's voice button goes from Recipes and Groceries: voice mode for the next meal to cook. */
export default async function CookNext({ searchParams }: { searchParams: Promise<{ from?: string; day?: string }> }) {
  const { from, day } = await searchParams;
  // The device's own date; the server's is a stand-in until the page knows it.
  const today = /^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ? day! : new Date().toISOString().slice(0, 10);
  const id = await nextMealId(today);
  if (id !== null) redirect(`/cook/${id}?listen=1${from ? `&from=${encodeURIComponent(from)}` : ""}`);

  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center text-center">
      <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em]">Nothing to cook yet</h1>
      <p className="mt-2 max-w-[19rem] text-[15px] leading-6 text-secondary">Voice mode walks you through the next meal in your plan. Add a week and it&apos;s ready.</p>
      <Link href="/plan/import" className="btn btn-primary mt-6">
        Import week
      </Link>
      <Link href={closeHref(from)} className="btn mt-2">
        Go back
      </Link>
    </div>
  );
}
