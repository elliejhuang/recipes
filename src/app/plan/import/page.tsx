"use client";

/**
 * Import week: paste Claude's whole reply, check it, save it.
 * The check runs here as you paste; the server parses again before saving.
 */
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Copy } from "lucide-react";
import { dayTotals, parseWeek } from "@/lib/plan/format";
import { importWeekAction } from "@/lib/plan/actions";
import { CLAUDE_PROMPT } from "@/lib/plan/prompt";
import { PERIOD_LABEL } from "@/lib/plan/types";

function weekday(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function within(value: number, target: number | undefined, tolerance: number) {
  return target === undefined || Math.abs(value - target) <= target * tolerance;
}

export default function ImportWeekPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, startSaving] = useTransition();

  const result = useMemo(() => (text.trim() ? parseWeek(text) : null), [text]);
  const days = result?.ok ? dayTotals(result.week) : [];
  const targets = result?.ok ? result.week.targets : {};

  async function copyPrompt() {
    await navigator.clipboard.writeText(CLAUDE_PROMPT);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function save() {
    setServerErrors([]);
    startSaving(async () => {
      const r = await importWeekAction(text);
      if (r.ok) router.push("/");
      else setServerErrors(r.errors);
    });
  }

  return (
    <div className="mx-auto max-w-xl pb-16">
      <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted">
        <ChevronLeft size={16} /> Today
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Import week</h1>
      <p className="mt-2 text-sm leading-relaxed text-secondary">
        Paste Claude&rsquo;s whole reply. The plan&rsquo;s JSON block is found for you.
      </p>

      <button type="button" onClick={copyPrompt} className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-stone px-3.5 py-2 text-sm font-semibold text-ink">
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied ? "Copied" : "Copy prompt for Claude"}
      </button>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder="Paste Claude's reply here"
        className="field mt-4 w-full resize-y font-mono !text-[13px] leading-relaxed"
      />

      {result && !result.ok && (
        <ul className="mt-3 space-y-1 rounded-xl border border-rule bg-card p-3.5 text-sm text-warn">
          {result.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      {result?.ok && (
        <section className="mt-5">
          <h2 className="text-sm font-semibold">
            Week of {weekday(result.week.week_of)} · {result.week.meals.length} meals
          </h2>
          {result.week.notes && <p className="mt-1 text-sm text-secondary">{result.week.notes}</p>}

          <ul className="mt-3 divide-y divide-rule overflow-hidden rounded-2xl bg-card">
            {days.map((d) => {
              const meals = result.week.meals.filter((m) => m.date === d.date);
              const onTarget = within(d.calories, targets.calories, 0.1) && (targets.protein_g === undefined || d.protein >= targets.protein_g * 0.95);
              return (
                <li key={d.date} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold">{weekday(d.date)}</span>
                    <span className={onTarget ? "text-xs text-secondary tabular-nums" : "text-xs text-warn tabular-nums"}>
                      {Math.round(d.calories)} cal · {Math.round(d.protein)}g protein · {Math.round(d.fat)}g fat · {Math.round(d.fiber)}g fiber
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {meals.map((m) => `${PERIOD_LABEL[m.period]}: ${m.title}`).join(" · ")}
                  </p>
                </li>
              );
            })}
          </ul>

          {result.week.groceries.length > 0 && (
            <p className="mt-3 text-xs text-muted">{result.week.groceries.length} grocery {result.week.groceries.length === 1 ? "item goes" : "items go"} into a new list.</p>
          )}
          {result.warnings.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-warn">
              {result.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {serverErrors.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-warn">
              {serverErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}

          <button type="button" onClick={save} disabled={saving} className="btn btn-primary mt-5 w-full">
            {saving ? "Importing…" : "Import week"}
          </button>
        </section>
      )}
    </div>
  );
}
