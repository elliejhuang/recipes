import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { getPlanInputs } from "@/lib/plan/server";
import { InputsForm } from "./inputs-form";
import { PasteImport } from "./paste-import";

export const dynamic = "force-dynamic";

function weekday(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

/** Start a new week: see and edit what shapes the plan, then have Claude plan it. */
export default async function NewWeekPage() {
  const { week_of, inputs, weeks_advanced } = await getPlanInputs();

  return (
    <div className="mx-auto max-w-xl pb-16">
      <Link href="/" aria-label="Back to this week" className="icon-btn">
        <ChevronLeft size={20} strokeWidth={1.75} />
      </Link>
      <h1 className="mt-4 text-[28px] leading-9 font-medium tracking-[-0.02em]">New week</h1>
      <p className="mt-2 text-[15px] leading-6 text-secondary">
        Planning the week of {weekday(week_of)}. Claude reads these inputs before it plans, and fills them in again when
        it saves the plan.
      </p>

      <InputsForm initial={inputs} weeksAdvanced={weeks_advanced} />

      <section className="mt-8">
        <h2 className="text-[15px] leading-6 font-medium">Plan it with Claude</h2>
        <p className="mt-1 text-[15px] leading-6 text-secondary">
          With the Recipe Box connector on, ask Claude to plan your week. It saves the plan straight to the app, so there&rsquo;s
          nothing to paste.
        </p>
      </section>

      <details className="mt-6 rounded-[20px] bg-card px-4 py-3">
        <summary className="cursor-pointer text-[15px] leading-6 font-medium">Paste a plan instead</summary>
        <div className="mt-3">
          <PasteImport />
        </div>
      </details>
    </div>
  );
}
