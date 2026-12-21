"use client";

/**
 * Import week: paste Claude's whole reply, check it, save it.
 * The check runs here as you paste; the server parses again before saving.
 */
import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Copy, NotebookPen } from "lucide-react";
import { dayTotals, parseWeek } from "@/lib/plan/format";
import { importWeekAction } from "@/lib/plan/actions";
import { weekNotesAction } from "@/lib/plan/notes-actions";
import { CLAUDE_PROMPT } from "@/lib/plan/prompt";
import { PERIOD_LABEL } from "@/lib/plan/types";

function weekday(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function within(value: number, target: number | undefined, tolerance: number) {
  return target === undefined || Math.abs(value - target) <= target * tolerance;
}

export default function ImportWeekPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const [hasNotes, setHasNotes] = useState(false);
  const [notesCopied, setNotesCopied] = useState(false);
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

  useEffect(() => {
    weekNotesAction().then(
      (t) => setHasNotes(Boolean(t)),
      () => {},
    );
  }, []);

  async function copyNotes() {
    const t = await weekNotesAction();
    if (!t) return;
    let shared = false;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text: t });
        shared = true;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    if (!shared) await navigator.clipboard.writeText(t);
    setNotesCopied(true);
    setTimeout(() => setNotesCopied(false), 1800);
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
      <Link href="/" aria-label="Back to this week" className="icon-btn">
        <ChevronLeft size={20} strokeWidth={1.75} />
      </Link>
      <h1 className="mt-4 text-[28px] leading-9 font-medium tracking-[-0.02em]">
        Import week
      </h1>
      <p className="mt-2 text-[15px] leading-6 text-secondary">
        Paste Claude&rsquo;s whole reply. The plan&rsquo;s JSON block is found
        for you.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copyPrompt}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-stone px-5 text-[15px] font-medium text-ink hover:bg-pill"
        >
          {copied ? (
            <Check size={20} strokeWidth={1.75} />
          ) : (
            <Copy size={20} strokeWidth={1.75} />
          )}
          {copied ? "Copied" : "Copy prompt"}
        </button>
        <button
          type="button"
          onClick={copyNotes}
          disabled={!hasNotes}
          aria-hidden={!hasNotes}
          className={
            "inline-flex h-11 items-center gap-2 rounded-full bg-stone px-5 text-[15px] font-medium text-ink hover:bg-pill" +
            (hasNotes ? "" : " invisible")
          }
        >
          {notesCopied ? (
            <Check size={20} strokeWidth={1.75} />
          ) : (
            <NotebookPen size={20} strokeWidth={1.75} />
          )}
          {notesCopied ? "Copied" : "Copy notes for Claude"}
        </button>
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder="Paste Claude's reply here"
        className="field mt-4 min-h-[186px] w-full resize-y font-mono !text-[13px] leading-5"
      />

      {result && !result.ok && (
        <ul className="mt-3 space-y-1 rounded-[20px] border border-rule bg-card p-4 text-[15px] leading-6 text-warn">
          {result.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      {result?.ok && (
        <section className="mt-5">
          <h2 className="text-[15px] leading-6 font-medium">
            Week of {weekday(result.week.week_of)} · {result.week.meals.length}{" "}
            meals
          </h2>
          {result.week.notes && (
            <p className="mt-1 text-[15px] leading-6 text-secondary">
              {result.week.notes}
            </p>
          )}

          <ul className="mt-3 divide-y divide-rule overflow-hidden rounded-[20px] bg-card">
            {days.map((d) => {
              const meals = result.week.meals.filter((m) => m.date === d.date);
              const onTarget =
                within(d.calories, targets.calories, 0.1) &&
                (targets.protein_g === undefined ||
                  d.protein >= targets.protein_g * 0.95);
              return (
                <li key={d.date} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] leading-6 font-medium">
                      {weekday(d.date)}
                    </span>
                    <span
                      className={
                        onTarget
                          ? "text-[13px] leading-5 text-secondary tabular-nums"
                          : "text-[13px] leading-5 text-warn tabular-nums"
                      }
                    >
                      {Math.round(d.calories)} cal · {Math.round(d.protein)}g
                      protein · {Math.round(d.fat)}g fat · {Math.round(d.fiber)}
                      g fiber
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-5 text-secondary">
                    {meals
                      .map((m) => `${PERIOD_LABEL[m.period]}: ${m.title}`)
                      .join(" · ")}
                  </p>
                </li>
              );
            })}
          </ul>

          {result.week.groceries.length > 0 && (
            <p className="mt-3 text-[13px] leading-5 text-secondary">
              {result.week.groceries.length} grocery{" "}
              {result.week.groceries.length === 1 ? "item goes" : "items go"}{" "}
              into a new list.
            </p>
          )}
          {result.warnings.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13px] leading-5 text-warn">
              {result.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {serverErrors.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13px] leading-5 text-warn">
              {serverErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="btn btn-primary mt-5 w-full"
          >
            {saving ? "Importing…" : "Import week"}
          </button>
        </section>
      )}
    </div>
  );
}
