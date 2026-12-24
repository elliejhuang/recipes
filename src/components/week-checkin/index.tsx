"use client";

/**
 * "Plan next week": the weekly check-in. Her profile, last week's made meals, how it went, leftovers, other factors, photos, notes;
 * one Copy for Claude, then paste Claude's reply to import the new week.
 * Everything she types is kept on this device and prefilled next visit.
 */
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, Droplet, Flower2, Leaf, Moon, Snowflake, Sprout, Sun, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { dayTotals, parseWeek } from "@/lib/plan/format";
import { copyMessage } from "@/lib/copy-message";
import { importWeekAction, rateMeal, saveToWheel } from "@/lib/plan/actions";
import { lastWeekAction } from "@/lib/plan/checkin-actions";
import {
  AUTO, CYCLE, EMPTY_STATE, SEASONS, STORAGE_KEY, buildCopyText, ratingsOf, reviveState, seasonOf,
  type CheckinState, type HistoryMeal, type LastWeek, type MadeMeal,
} from "@/lib/plan/checkin";
import { PERIOD_LABEL, type CookedMeal } from "@/lib/plan/types";
import { CookedSheet, uploadToRecipe, type CookedActions } from "@/components/deck/cooked-sheet";
import { MadeCard } from "./made-card";
import { AboutMe } from "./about-me";
import { FactorRow } from "./factor-row";
import { Attachments, type Attachment } from "./attachments";
import { soft } from "./styles";

type Look = { Icon: LucideIcon; color: string };
const SEASON_LOOK: Record<string, Look> = {
  Winter: { Icon: Snowflake, color: "bg-sky-soft" },
  Spring: { Icon: Flower2, color: "bg-[#e9d2f4]" },
  Summer: { Icon: Sun, color: "bg-lemon" },
  Autumn: { Icon: Leaf, color: "bg-lemon" },
};
const CYCLE_LOOK: Record<string, Look> = {
  period: { Icon: Droplet, color: "bg-[#e9d2f4]" },
  follicular: { Icon: Sprout, color: "bg-[#e9d2f4]" },
  ovulation: { Icon: Sun, color: "bg-[#e9d2f4]" },
  luteal: { Icon: Moon, color: "bg-[#e9d2f4]" },
};

function weekday(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function within(value: number, target: number | undefined, tolerance: number) {
  return target === undefined || Math.abs(value - target) <= target * tolerance;
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-7">
      <h2 id={id} className="mb-2 text-[17px] leading-6 font-medium">{title}</h2>
      {children}
    </section>
  );
}

/** Feedback r6: the label is the box's own filler text, not a heading above it. */
/** Feedback r7: `tall` boxes are twice the height. The box grows with its text, so `rows` alone does nothing. */
function Box({ label, rows = 1, tall, value, onChange }: { label: string; rows?: number; tall?: boolean; value: string; onChange(v: string): void }) {
  return <textarea aria-label={label} placeholder={label} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(soft, "block", tall && "min-h-28")} />;
}

const count = (n: number, what: string) => (n ? `${n} ${what}` : "");

/** Saving must never throw: a full or blocked store just means this change isn't kept. */
function store(state: CheckinState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function WeekCheckin() {
  const router = useRouter();
  const [state, setState] = useState<CheckinState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  const [meals, setMeals] = useState<MadeMeal[] | null>(null);
  const [lastFailed, setLastFailed] = useState(false);
  const [rest, setRest] = useState<Omit<LastWeek, "made" | "ratings">>({ missed: [], targets: "" });
  const history = rest.history ?? [];
  const [editing, setEditing] = useState<CookedMeal | null>(null);
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  /** After a copy with photos added: whether they went along. Null before that, and once the photos change. */
  const [photosWent, setPhotosWent] = useState<boolean | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [reply, setReply] = useState("");
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [saving, startSaving] = useTransition();
  // What she has actually entered, a step ahead of what's drawn: saving and copying read this, so a slow phone can't
  // save or send an older version.
  const latest = useRef(EMPTY_STATE);
  const started = useRef(false);

  // Prefill from the device, once.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch {}
    // Anything typed before this ran is newer than what was saved.
    const early = latest.current;
    const typed = Object.entries(early).filter(([k, v]) => k !== "text" && v !== EMPTY_STATE[k as keyof CheckinState]);
    const words = Object.entries(early.text).filter(([, v]) => v);
    const old = reviveState(raw);
    const saved: CheckinState = { ...old, ...Object.fromEntries(typed), text: { ...old.text, ...Object.fromEntries(words) } };
    latest.current = saved;
    setState(saved);
    setLoaded(true);
    loadLast();
  }, []);

  // Auto-save shortly after any change, and once more when the page is left.
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => store(latest.current), 250);
    return () => clearTimeout(t);
  }, [state, loaded]);
  useEffect(() => {
    // Before the saved copy has been read there is nothing to keep, only something to lose.
    const flush = () => started.current && store(latest.current);
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  const patch = (p: Partial<CheckinState>) => {
    latest.current = { ...latest.current, ...p };
    setState(latest.current);
  };
  const write = (key: "how" | "leftovers", value: string) => patch({ text: { ...latest.current.text, [key]: value } });
  const kept = (meals ?? []).filter((m) => !state.leftOut.includes(m.id));
  const parsed = useMemo(() => (reply.trim() ? parseWeek(reply) : null), [reply]);
  const days = parsed?.ok ? dayTotals(parsed.week) : [];
  const targets = parsed?.ok ? parsed.week.targets : {};

  function loadLast() {
    setLastFailed(false);
    // A request that hangs must not keep Copy waiting forever.
    const slow = setTimeout(() => setLastFailed(true), 10_000);
    lastWeekAction().finally(() => clearTimeout(slow)).then(
      ({ made, ...others }) => {
        setLastFailed(false);
        setMeals(made);
        setRest(others);
      },
      () => setLastFailed(true),
    );
  }

  async function copy(withPhotos = true) {
    const text = buildCopyText(latest.current, meals && kept, new Date(), photos.length, { ...rest, ratings: ratingsOf(history) });
    try {
      const went = await copyMessage(text, withPhotos ? photos.map((p) => p.url) : []);
      setPhotosWent(photos.length > 0 ? went : null);
    } catch {
      // Safari allows one try per tap, so if the photos were the trouble, words only is the way through.
      setPhotosWent(photos.length > 0 ? true : null);
      setCopyFailed(true);
      return;
    }
    setCopyFailed(false);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const edit = (m: MadeMeal) => {
    if (m.recipeId === undefined) return;
    setEditing({ mealId: m.id, recipeId: m.recipeId, title: m.title, rating: m.rating, note: m.note, inRotation: !!m.inRotation, photoUrl: m.photoUrl });
  };
  /** A saved change shows everywhere the meal does, without loading the page again. */
  const changed = (is: (m: MadeMeal) => boolean, change: Partial<MadeMeal>) => {
    setMeals((all) => all && all.map((m) => (is(m) ? { ...m, ...change } : m)));
    setRest((all) => ({ ...all, history: all.history?.map((m): HistoryMeal => (is(m) ? { ...m, ...change } as HistoryMeal : m)) }));
  };
  const editActions: CookedActions = {
    async rate(id, rating, note) {
      await rateMeal(id, rating, note);
      changed((m) => m.id === id, { rating, note: note.trim() || null });
    },
    async saveToWheel(id) {
      await saveToWheel(id);
      const recipe = editing?.recipeId;
      changed((m) => m.recipeId === recipe, { inRotation: true });
    },
    async uploadPhoto(recipeId, file, replace) {
      const photoUrl = await uploadToRecipe(recipeId, file, replace);
      changed((m) => m.recipeId === recipeId, { photoUrl });
      return photoUrl;
    },
  };

  function save() {
    setServerErrors([]);
    startSaving(async () => {
      const r = await importWeekAction(reply);
      if (r.ok) router.push("/");
      else setServerErrors(r.errors);
    });
  }

  const season = seasonOf(new Date());
  const waiting = meals === null && !lastFailed;
  const skipped = rest.missed.filter((m) => !m.swappedFor).length;
  const missed = [count(skipped, "skipped"), count(rest.missed.length - skipped, "swapped")].filter(Boolean).join(", ");
  const shownSeason = state.season === AUTO ? season : state.season;

  return (
    <div className="mx-auto max-w-xl pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <Link href="/" aria-label="Back to meal plan" className="icon-btn">
        <ChevronLeft size={20} strokeWidth={1.75} />
      </Link>
      <h1 className="mt-2 text-[34px] leading-10 font-semibold tracking-[-0.02em]">Plan next week</h1>

      <AboutMe state={state} patch={patch} history={history} onEdit={edit} />

      <Section id="sec-last" title="Last week">
        {lastFailed ? (
          <p className="flex items-center justify-between text-[15px] leading-6 text-secondary">
            Couldn&apos;t load last week.
            <button type="button" onClick={loadLast} className="min-h-11 rounded-btn px-3 font-medium text-ink">Try again</button>
          </p>
        ) : meals === null ? (
          <p aria-hidden className="invisible text-[15px] leading-6">&nbsp;</p>
        ) : kept.length ? (
          <>
            {/* Feedback r10: one short line, above the meals. */}
            <p className="-mt-1 mb-3 truncate text-[13px] leading-5 text-secondary">Tap to edit, swipe left to leave out{missed && ` · ${missed}`}</p>
            <div className="space-y-2">
              {kept.map((m) => (
                <MadeCard key={m.id} meal={m} onOpen={() => edit(m)} onRemove={() => patch({ leftOut: [...latest.current.leftOut, m.id] })} />
              ))}
            </div>
          </>
        ) : (
          <p className="text-[15px] leading-6 text-secondary">{meals.length ? "Everything is left out." : "No meals marked made yet."}{missed && ` ${missed}.`}</p>
        )}
        {/* Left-out meals stay left out, so there has to be a way back. */}
        {meals && kept.length < meals.length && (
          <button type="button" onClick={() => patch({ leftOut: latest.current.leftOut.filter((id) => !meals.some((m) => m.id === id)) })} className="-ml-3 min-h-11 rounded-btn px-3 text-[15px] leading-5 font-medium text-ink">
            Put back <span className="font-normal text-secondary">{meals.length - kept.length}</span>
          </button>
        )}
      </Section>

      <div className="mt-7 space-y-3">
        <Box label="How last week went" tall value={state.text.how ?? ""} onChange={(v) => write("how", v)} />
        <Box label="Leftover ingredients" tall value={state.text.leftovers ?? ""} onChange={(v) => write("leftovers", v)} />
      </div>

      <Section id="sec-factors" title="Other factors">
        <div>
          <FactorRow
            label="Season"
            include="Include season"
            on={state.seasonOn}
            onToggle={() => patch({ seasonOn: !state.seasonOn })}
            value={shownSeason}
            options={SEASONS.map((s) => ({ value: s, label: s, ...SEASON_LOOK[s] }))}
            // Picking today's season goes back to following the date, so it never goes stale.
            onChange={(v) => patch({ season: v === season ? AUTO : v })}
          />
          <FactorRow
            label="Cycle phase"
            include="Include cycle phase"
            on={state.cycleOn}
            onToggle={() => patch({ cycleOn: !state.cycleOn })}
            value={state.cycle}
            options={CYCLE.map((c) => ({ value: c.toLowerCase(), label: c, ...CYCLE_LOOK[c.toLowerCase()] }))}
            onChange={(cycle) => patch({ cycle })}
          />
        </div>
      </Section>

      <Section id="sec-media" title="Additional media">
        <Attachments
          photos={photos}
          onChange={(next) => {
            setPhotosWent(null);
            setPhotos(next);
          }}
        />
      </Section>

      <div className="mt-7">
        <Box label="Additional notes" tall value={state.notes} onChange={(notes) => patch({ notes })} />
      </div>

      <button
        type="button"
        aria-label="Copy for Claude"
        // Copying before last week is in would leave it out without a word.
        disabled={waiting}
        onClick={() => copy()}
        className="mt-8 h-14 w-full rounded-btn bg-lemon text-[17px] font-semibold text-ink hover:bg-[#e6e1a8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60 disabled:hover:bg-lemon"
      >
        <span aria-hidden>{copied ? "Copied" : "Copy for Claude"}</span>
      </button>
      <p className="mt-2 text-center text-[13px] leading-5 text-secondary" aria-live="polite">
        {waiting
          ? "Loading last week"
          : copyFailed
            ? "Couldn't copy. Tap to try again."
            : photosWent === true
              ? `Copied with ${count(photos.length, photos.length === 1 ? "photo" : "photos")}. Paste it into Claude.`
              : photosWent === false
                ? "Copied the words. Add the photos in Claude yourself."
                : copied
                  ? "Copied. Paste it into Claude."
                  : "Includes the format Claude should reply in."}
      </p>
      {photosWent && (
        <button type="button" onClick={() => copy(false)} className="mx-auto flex h-11 items-center rounded-btn-sm px-4 text-[15px] text-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-ink">
          Copy only the words
        </button>
      )}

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
              <button type="button" onClick={save} disabled={saving} className="mt-5 h-14 w-full rounded-btn bg-grape text-[17px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
                {saving ? "Adding…" : "Add to plan"}
              </button>
            </div>
          )}
        </div>
      )}
      {editing && <CookedSheet key={editing.mealId} meal={editing} actions={editActions} onClose={() => setEditing(null)} />}
    </div>
  );
}
