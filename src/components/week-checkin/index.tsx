"use client";

/**
 * "Your week": the weekly check-in. Last week's made meals, how it went, leftovers, goals and cycle, photos;
 * one Copy for Claude, then paste Claude's reply to import the new week.
 * Everything she types is kept on this device and prefilled next visit.
 */
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { clsx } from "clsx";
import { dayTotals, parseWeek } from "@/lib/plan/format";
import { importWeekAction } from "@/lib/plan/actions";
import { madeMealsAction } from "@/lib/plan/checkin-actions";
import {
  ACTIVITY, CYCLE, EMPTY_STATE, GOALS, STORAGE_KEY, aboutSummary, buildCopyText, cycleValue, reviveState, seasonOf,
  type CheckinState, type MadeMeal, type Section,
} from "@/lib/plan/checkin";
import { PERIOD_LABEL } from "@/lib/plan/types";
import { MadeCard } from "./made-card";
import { EditSections } from "./edit-sections";

const SKY_INK = "text-[#1f6a9c]"; // sky, dark enough for text
const soft = "w-full resize-none [field-sizing:content] rounded-2xl bg-card px-4 py-4 text-[17px] leading-6 text-ink placeholder:text-secondary focus:outline-2 focus:outline-ink";
const chip = "h-10 rounded-xl px-4 text-[14px] leading-5 whitespace-nowrap transition-colors";

function weekday(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function within(value: number, target: number | undefined, tolerance: number) {
  return target === undefined || Math.abs(value - target) <= target * tolerance;
}

function Header({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mt-8 mb-2 text-[13px] leading-5 text-secondary">
      {children}
    </h2>
  );
}

export function WeekCheckin() {
  const router = useRouter();
  const [state, setState] = useState<CheckinState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  const [meals, setMeals] = useState<MadeMeal[] | null>(null);
  const [removed, setRemoved] = useState<number[]>([]);
  const [editing, setEditing] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [photos, setPhotos] = useState<{ url: string; name: string }[]>([]);
  const [copied, setCopied] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [reply, setReply] = useState("");
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, startSaving] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(state);

  // Prefill from the device, once.
  useEffect(() => {
    const saved = reviveState(window.localStorage.getItem(STORAGE_KEY));
    latest.current = saved;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage can only happen after mount
    setState(saved);
    setLoaded(true);
    madeMealsAction().then(setMeals, () => setMeals([]));
  }, []);

  // Auto-save shortly after any change, and once more when the page is left.
  useEffect(() => {
    if (!loaded) return;
    latest.current = state;
    const t = setTimeout(() => window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)), 250);
    return () => clearTimeout(t);
  }, [state, loaded]);
  useEffect(() => {
    const flush = () => window.localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current));
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  const patch = (p: Partial<CheckinState>) => setState((s) => ({ ...s, ...p }));
  const kept = (meals ?? []).filter((m) => !removed.includes(m.id));
  const parsed = useMemo(() => (reply.trim() ? parseWeek(reply) : null), [reply]);
  const days = parsed?.ok ? dayTotals(parsed.week) : [];
  const targets = parsed?.ok ? parsed.week.targets : {};

  async function copy() {
    const text = buildCopyText(state, kept, new Date(), photos.length);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function save() {
    setServerErrors([]);
    startSaving(async () => {
      const r = await importWeekAction(reply);
      if (r.ok) router.push("/");
      else setServerErrors(r.errors);
    });
  }

  const season = seasonOf(new Date());

  function renderSection(s: Section) {
    const hid = `sec-${s.id}`;
    switch (s.kind) {
      case "last":
        return (
          <section key={s.id} aria-labelledby={hid}>
            <Header id={hid}>{s.name}</Header>
            {meals === null ? (
              <p aria-hidden className="invisible text-[15px] leading-6">&nbsp;</p>
            ) : kept.length ? (
              <>
                <div className="space-y-2">
                  {kept.map((m) => (
                    <MadeCard key={m.id} meal={m} onRemove={() => setRemoved((r) => [...r, m.id])} />
                  ))}
                </div>
                <p className="mt-2 text-[13px] leading-5 text-secondary">Swipe left to leave a meal out of the copy.</p>
              </>
            ) : (
              <p className="text-[15px] leading-6 text-secondary">{meals.length ? "Everything is left out." : "No meals marked made yet."}</p>
            )}
          </section>
        );
      case "text":
        return (
          <section key={s.id} aria-labelledby={hid}>
            <Header id={hid}>{s.name}</Header>
            <textarea
              aria-labelledby={hid}
              rows={s.id === "how" ? 2 : 1}
              value={state.text[s.id] ?? ""}
              onChange={(e) => setState((st) => ({ ...st, text: { ...st.text, [s.id]: e.target.value } }))}
              className={soft}
            />
          </section>
        );
      case "choices":
        return (
          <section key={s.id} aria-labelledby={hid}>
            <Header id={hid}>{s.name}</Header>
            <div role="group" aria-labelledby={hid} className="flex flex-wrap gap-2">
              {(s.choices ?? []).map((c) => {
                const on = state.choice[s.id] === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setState((st) => ({ ...st, choice: { ...st.choice, [s.id]: on ? "" : c } }))}
                    className={clsx(chip, on ? "bg-lemon font-medium text-ink" : "bg-card text-ink hover:bg-pill")}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </section>
        );
      case "about":
        return (
          <section key={s.id} aria-labelledby={hid}>
            <Header id={hid}>{s.name}</Header>
            <div className="divide-y divide-rule">
              <div>
                <button
                  type="button"
                  aria-expanded={aboutOpen}
                  onClick={() => setAboutOpen((o) => !o)}
                  className="flex min-h-14 w-full items-center justify-between gap-4 rounded-xl py-1 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-[17px] leading-6 font-medium">About you</span>
                    <span className="block truncate text-[13px] leading-5 text-secondary">{aboutSummary(state)}</span>
                  </span>
                  <ChevronDown aria-hidden size={20} strokeWidth={1.75} className={clsx("shrink-0 text-secondary transition-transform", aboutOpen && "rotate-180")} />
                </button>
                {aboutOpen && (
                  <div className="pb-4">
                    <p id="goals-label" className="mb-2 text-[13px] leading-5 text-secondary">Goals</p>
                    <div role="group" aria-labelledby="goals-label" className="flex flex-wrap gap-2">
                      {GOALS.map((g) => {
                        const on = state.goals.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            aria-pressed={on}
                            onClick={() => patch({ goals: on ? state.goals.filter((x) => x !== g) : GOALS.filter((x) => x === g || state.goals.includes(x)) })}
                            className={clsx(chip, on ? "bg-lemon font-medium text-ink" : "bg-card text-ink hover:bg-pill")}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                    <p id="activity-label" className="mt-4 mb-2 text-[13px] leading-5 text-secondary">Activity level</p>
                    <div role="radiogroup" aria-labelledby="activity-label" className="flex gap-1 rounded-2xl bg-card p-1">
                      {ACTIVITY.map((a) => {
                        const on = state.activity === a;
                        return (
                          <button
                            key={a}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => patch({ activity: a })}
                            className={clsx("h-9 flex-1 rounded-xl text-[14px] leading-5 transition-colors", on ? "bg-lemon font-medium" : "hover:bg-pill")}
                          >
                            {a}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-4 flex items-baseline justify-between">
                      <label htmlFor="weight" className="text-[17px] leading-6">Weight</label>
                      <span className={clsx("flex items-end gap-1", SKY_INK)}>
                        <input
                          id="weight"
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          aria-label="Weight"
                          value={state.weight}
                          onChange={(e) => patch({ weight: e.target.value })}
                          placeholder="0"
                          className="w-24 border-0 bg-transparent p-0 text-right text-[44px] leading-[44px] font-semibold tracking-[-0.03em] [appearance:textfield] placeholder:text-faint focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <span className="pb-2 text-[17px] leading-6 font-medium">lb</span>
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] leading-5 text-secondary">Season: {season}, from today&rsquo;s date</p>
                  </div>
                )}
              </div>
              <label className="flex min-h-14 items-center justify-between gap-4">
                <span className="text-[17px] leading-6">Cycle phase</span>
                <select
                  aria-label="Cycle phase"
                  value={state.cycle}
                  onChange={(e) => patch({ cycle: e.target.value })}
                  className="min-h-11 cursor-pointer appearance-none rounded-xl border-0 bg-transparent py-0 pl-3 text-right text-[17px] leading-6 text-secondary [text-align-last:right] focus:outline-none focus-visible:outline-2 focus-visible:outline-ink"
                >
                  {CYCLE.map((c) => (
                    <option key={c} value={cycleValue(c)}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        );
      case "media":
        return (
          <section key={s.id} aria-labelledby={hid}>
            <Header id={hid}>{s.name}</Header>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])].map((f) => ({ url: URL.createObjectURL(f), name: f.name }));
                setPhotos((p) => [...p, ...files]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Add photos"
              aria-describedby={`${hid}-help`}
              onClick={() => fileInput.current?.click()}
              className="flex h-28 w-full flex-col items-center justify-center gap-0.5 rounded-2xl border-[1.5px] border-dashed border-[#8e8e93] px-6 text-center text-[17px] leading-6 hover:bg-black/[0.03]"
            >
              <Plus aria-hidden size={20} strokeWidth={1.75} />
              <span>Add photos</span>
              <span id={`${hid}-help`} className="text-[13px] leading-5 text-secondary">
                Include any additional info, like Nourish or health screenshots.
              </span>
            </button>
            {photos.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-2">
                {photos.map((p) => (
                  <button key={p.url} type="button" aria-label={`Remove photo ${p.name}`} onClick={() => setPhotos((all) => all.filter((x) => x.url !== p.url))} className="size-14 overflow-hidden rounded-xl bg-placeholder">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a file she just picked */}
                    <img src={p.url} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            )}
            {photos.length > 0 && <p className="mt-2 text-[13px] leading-5 text-secondary">Attach these in your Claude chat; they are not part of the copied text.</p>}
          </section>
        );
    }
  }

  return (
    <div className="mx-auto max-w-xl pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between">
        <Link href="/" aria-label="Back to meal plan" className="icon-btn">
          <ChevronLeft size={20} strokeWidth={1.75} />
        </Link>
        <button type="button" onClick={() => setEditing((e) => !e)} className={clsx("-mr-2 min-h-11 rounded-xl px-2 text-[15px] hover:bg-black/[0.05]", SKY_INK)}>
          {editing ? "Done" : "Edit sections"}
        </button>
      </div>
      <h1 className="mt-2 text-[34px] leading-10 font-semibold tracking-[-0.02em]">Your week</h1>

      {editing ? (
        <div className="mt-6">
          <EditSections state={state} onChange={setState} />
        </div>
      ) : (
        <>
          <div className="-mt-2">{state.sections.filter((s) => s.visible).map(renderSection)}</div>

          <button
            type="button"
            aria-label="Copy for Claude"
            onClick={copy}
            className="mt-10 h-14 w-full rounded-xl bg-lemon text-[17px] font-semibold text-ink hover:bg-[#e6e1a8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span aria-hidden>{copied ? "Copied" : "Copy for Claude"}</span>
          </button>
          <p className="mt-2 text-center text-[13px] leading-5 text-secondary" aria-live="polite">
            {copied ? "Copied. Paste it into Claude." : "Includes the format Claude should reply in."}
          </p>

          <button
            type="button"
            aria-expanded={pasteOpen}
            onClick={() => setPasteOpen((o) => !o)}
            className="mt-2 flex h-12 w-full items-center justify-between rounded-xl text-[15px] text-secondary hover:text-ink"
          >
            {"Paste Claude's reply"}
            {pasteOpen ? <ChevronDown aria-hidden size={20} strokeWidth={1.75} /> : <ChevronRight aria-hidden size={20} strokeWidth={1.75} />}
          </button>

          {pasteOpen && (
            <div className="mt-2">
              <textarea
                aria-label="Claude's reply"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                rows={8}
                placeholder="Paste Claude's whole reply here"
                className={clsx(soft, "min-h-[186px] resize-y font-mono !text-[13px] leading-5")}
              />

              {parsed && !parsed.ok && (
                <ul className="mt-3 space-y-1 text-[15px] leading-6 text-warn">
                  {parsed.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}

              {parsed?.ok && (
                <div className="mt-5">
                  <h2 className="text-[15px] leading-6 font-medium">
                    Week of {weekday(parsed.week.week_of)} · {parsed.week.meals.length} meals
                  </h2>
                  {parsed.week.notes && <p className="mt-1 text-[15px] leading-6 text-secondary">{parsed.week.notes}</p>}
                  <ul className="mt-3 divide-y divide-rule">
                    {days.map((d) => {
                      const dayMeals = parsed.week.meals.filter((m) => m.date === d.date);
                      const onTarget = within(d.calories, targets.calories, 0.1) && (targets.protein_g === undefined || d.protein >= targets.protein_g * 0.95);
                      return (
                        <li key={d.date} className="py-3">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-[15px] leading-6 font-medium">{weekday(d.date)}</span>
                            <span className={clsx("text-[13px] leading-5 tabular-nums", onTarget ? "text-secondary" : "text-warn")}>
                              {Math.round(d.calories)} kcal · {Math.round(d.protein)} g protein · {Math.round(d.fat)} g fat · {Math.round(d.fiber)} g fiber
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] leading-5 text-secondary">{dayMeals.map((m) => `${PERIOD_LABEL[m.period]}: ${m.title}`).join(" · ")}</p>
                        </li>
                      );
                    })}
                  </ul>
                  {parsed.week.groceries.length > 0 && (
                    <p className="mt-3 text-[13px] leading-5 text-secondary">
                      {parsed.week.groceries.length} grocery {parsed.week.groceries.length === 1 ? "item goes" : "items go"} into a new list.
                    </p>
                  )}
                  {[...parsed.warnings, ...serverErrors].length > 0 && (
                    <ul className="mt-3 space-y-1 text-[13px] leading-5 text-warn">
                      {[...parsed.warnings, ...serverErrors].map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}
                  <button type="button" onClick={save} disabled={saving} className="mt-5 h-14 w-full rounded-xl bg-grape text-[17px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
                    {saving ? "Importing…" : "Import week"}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
