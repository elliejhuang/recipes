"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Activity, Bike, Camera, ChevronDown, Dumbbell, Flame, Footprints, Mountain, Pencil, Scale, User, Zap, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { ACTIVITY, ACTIVITY_MEANS, GOALS, PHOTO_KEY, PHOTO_SOURCE_KEY, dishes, type CheckinState, type HistoryMeal, type MadeMeal } from "@/lib/plan/checkin";
import { CENTRED } from "@/lib/photo-crop";
import { Fold } from "./fold";
import { History } from "./history";
import { PhotoSheet, readPhoto, type PhotoSource } from "./photo-sheet";

const LEMON = "bg-lemon", SKY = "bg-sky-soft", THISTLE = "bg-[#e9d2f4]";

type Look = { Icon: LucideIcon; color: string };
const GOAL_LOOK: Record<(typeof GOALS)[number], Look> = {
  "Lose fat": { Icon: Flame, color: LEMON },
  "Build muscle": { Icon: Dumbbell, color: SKY },
  "More energy": { Icon: Zap, color: THISTLE },
  Maintain: { Icon: Scale, color: LEMON },
};
const OTHER: Look = { Icon: Pencil, color: THISTLE };
const ACTIVITY_LOOK: Record<(typeof ACTIVITY)[number], Look> = {
  Light: { Icon: Footprints, color: SKY },
  Moderate: { Icon: Bike, color: SKY },
  Active: { Icon: Activity, color: SKY },
  Intense: { Icon: Mountain, color: SKY },
};

/*
 * Feedback r8: "still really cramped and not spacey enough ... find a design reference". The reference is Headspace's
 * choice screen from her inspiration folder: full-width rounded choices, 50pt tall and 15pt apart, 23pt from the edges.
 */
const field = "flex w-full items-center gap-4 rounded-xl py-3.5 text-left text-ink";
const name = "block text-[15px] leading-5 text-secondary";
const tile = "flex min-h-14 w-full items-center gap-3.5 rounded-[18px] px-5 text-left text-[16px] leading-6 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ink";
const value = "block w-full border-0 bg-transparent p-0 text-[17px] leading-7 text-ink placeholder:text-secondary focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink rounded-sm";

/** What the sheet opens on: the uncropped photo if it was kept, else the round one itself. */
function savedSource(photo: string): PhotoSource {
  try {
    const o = JSON.parse(window.localStorage.getItem(PHOTO_SOURCE_KEY) ?? "") as PhotoSource;
    if (o.src.startsWith("data:image/") && [o.crop.x, o.crop.y, o.crop.zoom].every(Number.isFinite)) return o;
  } catch {}
  return { src: photo, crop: CENTRED };
}

/** A chosen goal or activity, on its folded field. */
function Tag({ look: { Icon, color }, children }: { look: Look; children: string }) {
  return (
    <span data-goal-tag className={clsx("inline-flex min-w-0 items-center gap-1.5 rounded-full py-1.5 pr-3 pl-2.5 text-[14px] leading-5 font-medium", color)}>
      <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}

const GAP = 6; // px between tags

/** As many tags as fit on one line, then "+N more" only if some don't. */
function TagLine({ tags }: { tags: { text: string; look: Look }[] }) {
  const line = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState(tags.length);
  const words = tags.map((t) => t.text).join("\n");

  useLayoutEffect(() => {
    const el = line.current;
    if (!el) return;
    const measure = () => {
      const widths = [...ruler.current!.children].map((c) => c.getBoundingClientRect().width);
      const more = widths.pop()!;
      const upTo = (n: number) => widths.slice(0, n).reduce((sum, w) => sum + w + GAP, -GAP);
      let n = widths.length;
      if (upTo(n) > el.clientWidth) while (n > 1 && upTo(n) + GAP + more > el.clientWidth) n--;
      // All of them don't fit, so at least one is counted in "more".
      setFit(upTo(widths.length) > el.clientWidth ? Math.min(n, Math.max(1, widths.length - 1)) : n);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [words]);

  return (
    <span ref={line} className="relative flex items-center" style={{ gap: GAP }}>
      {tags.slice(0, fit).map((t) => <Tag key={t.text} look={t.look}>{t.text}</Tag>)}
      {tags.length > fit && <span className="shrink-0 text-[14px] leading-5 whitespace-nowrap text-secondary">+{tags.length - fit} more</span>}
      {/* Every tag at its full width, unseen, to measure. */}
      <span aria-hidden className="pointer-events-none invisible absolute inset-0 overflow-hidden">
        <span ref={ruler} className="flex w-max flex-col items-start">
          {tags.map((t) => (
            <span key={t.text} className="shrink-0 py-1.5 pr-3 pl-[32px] text-[14px] leading-5 font-medium whitespace-nowrap">{t.text}</span>
          ))}
          <span className="shrink-0 text-[14px] leading-5 whitespace-nowrap">+{tags.length} more</span>
        </span>
      </span>
    </span>
  );
}

/** Nothing chosen, said out loud rather than left blank. */
function None({ children }: { children: string }) {
  return <span data-none className="inline-flex items-center rounded-full bg-white px-3.5 py-1.5 text-[15px] leading-5 whitespace-nowrap text-secondary">{children}</span>;
}

/** A field that opens its choices underneath. Folded, what's chosen sits under its name. */
function PickRow({ id, label, chosen, children }: { id: string; label: string; chosen: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="block w-full rounded-xl py-3.5 text-left text-ink focus-visible:outline-2 focus-visible:outline-ink">
        {/* The arrow stays level with the name; what's chosen has the whole row under them. */}
        <span className="flex items-center justify-between gap-4">
          <span className={name}>{label}</span>{" "}
          <ChevronDown aria-hidden size={20} strokeWidth={1.75} className={clsx("shrink-0 text-secondary transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
        </span>
        {!open && <span className="mt-2 block">{chosen}</span>}
      </button>
      <Fold id={id} open={open}>
        <div className="pt-1 pb-5">{children}</div>
      </Fold>
    </div>
  );
}

const Dot = ({ on }: { on: boolean }) => <span aria-hidden className={clsx("size-5 shrink-0 rounded-full transition-colors duration-150", on ? "bg-grape" : "bg-ink/10")} />;

function Tile({ look: { Icon, color }, on, label, about, ...rest }: { look: Look; on: boolean; label: string; about?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={clsx(tile, on ? [color, "font-medium"] : "bg-white hover:bg-white/60")}>
      <Icon aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
      <span className={clsx("min-w-0 flex-1", about && "py-3")}>
        <span className="block">{label}</span>
        {about && <span className="block text-[13px] leading-5 font-normal text-grape">{about}</span>}
      </span>
      <Dot on={on} />
    </button>
  );
}

/**
 * Feedback r6: "About me", one grey rounded box that drops open. Tap the photo to change it. Goals, activity, weight and
 * food are the same kind of row; goals and activity open to icon tiles.
 */
export function AboutMe({ state, patch, history, onEdit }: { state: CheckinState; patch(p: Partial<CheckinState>): void; history: HistoryMeal[]; onEdit(m: MadeMeal): void }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const [adjusting, setAdjusting] = useState<PhotoSource | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PHOTO_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage can only happen after mount
      if (saved?.startsWith("data:image/")) setPhoto(saved);
    } catch {}
  }, []);

  async function pick(file: File) {
    setError("");
    try {
      setAdjusting(await readPhoto(file));
    } catch {
      setAdjusting(null);
      setError("That photo couldn't be opened. Try another one.");
    }
  }

  function keep(next: string, source: PhotoSource) {
    setAdjusting(null);
    setPhoto(next);
    setError("");
    try {
      // The old uncropped copy goes first: it's the big one, and it no longer matches.
      window.localStorage.removeItem(PHOTO_SOURCE_KEY);
      window.localStorage.setItem(PHOTO_KEY, next);
    } catch {
      setError("There isn't room on this device to keep the photo.");
      return;
    }
    try {
      window.localStorage.setItem(PHOTO_SOURCE_KEY, JSON.stringify(source));
    } catch {} // Only means it can't be zoomed back out later.
  }

  const other = state.otherGoal.trim();
  const goals = [...GOALS.filter((g) => state.goals.includes(g)).map((g) => ({ text: g as string, look: GOAL_LOOK[g] })), ...(other ? [{ text: other, look: OTHER }] : [])];
  const made = dishes(history).length;

  return (
    <div data-about className="mt-4 rounded-[24px] bg-card px-6">
      <div className="-ml-2 flex min-h-20 items-center gap-4">
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void pick(file);
          }}
        />
        <button
          type="button"
          aria-label="Change photo"
          onClick={() => (photo ? setAdjusting(savedSource(photo)) : input.current?.click())}
          className="relative size-12 shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <span data-profile-photo className="flex size-full items-center justify-center overflow-hidden rounded-full bg-white text-secondary">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- a data URL kept on this device
              <img src={photo} alt="" className="size-full object-cover" />
            ) : (
              <User aria-hidden size={20} strokeWidth={1.75} />
            )}
          </span>
          {/* Only while the box is open: a small hint that the photo can be tapped. */}
          <span aria-hidden className={clsx("absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-grape text-white transition-opacity duration-200", open ? "opacity-100" : "opacity-0")}>
            <Camera size={12} strokeWidth={1.75} />
          </span>
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="about-panel"
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-14 flex-1 items-center justify-between rounded-xl text-left text-[17px] leading-6 font-medium focus-visible:outline-2 focus-visible:outline-ink"
        >
          About me
          <ChevronDown aria-hidden size={20} strokeWidth={1.75} className={clsx("shrink-0 text-secondary transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      <p role="status" className={clsx("text-[13px] leading-5 text-warn", error && "pb-3")}>{error}</p>

      <Fold id="about-panel" open={open}>
        <div className="pb-3">
          <PickRow
            id="goals-panel"
            label="Goals"
            chosen={goals.length ? <TagLine tags={goals} /> : <None>Not selected</None>}
          >
            <div role="group" aria-label="Goals" className="flex flex-col gap-3">
              {GOALS.map((g) => {
                const on = state.goals.includes(g);
                return (
                  <Tile
                    key={g}
                    look={GOAL_LOOK[g]}
                    on={on}
                    label={g}
                    aria-pressed={on}
                    onClick={() => patch({ goals: on ? state.goals.filter((x) => x !== g) : GOALS.filter((x) => x === g || state.goals.includes(x)) })}
                  />
                );
              })}
              <label data-other-goal className={clsx(tile, "cursor-text focus-within:outline-2 focus-within:outline-ink", other ? THISTLE : "bg-white")}>
                <Pencil aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
                <input
                  aria-label="Other goal"
                  placeholder="Other"
                  maxLength={80}
                  value={state.otherGoal}
                  onChange={(e) => patch({ otherGoal: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className={clsx("h-14 min-w-0 flex-1 border-0 bg-transparent p-0 text-[16px] leading-6 placeholder:text-ink focus:outline-none", other && "font-medium")}
                />
                <Dot on={!!other} />
              </label>
            </div>
          </PickRow>

          <PickRow
            id="activity-panel"
            label="Activity"
            chosen={state.activity ? ACTIVITY.filter((a) => a === state.activity).map((a) => (
              <span key={a} className="block">
                <Tag look={ACTIVITY_LOOK[a]}>{a}</Tag>
                <span className="mt-1.5 block text-[13px] leading-5 text-secondary">{ACTIVITY_MEANS[a]}</span>
              </span>
            )) : <None>Not selected</None>}
          >
            <div role="radiogroup" aria-label="Activity" className="flex flex-col gap-3">
              {ACTIVITY.map((a) => (
                <Tile key={a} look={ACTIVITY_LOOK[a]} on={state.activity === a} label={a} about={ACTIVITY_MEANS[a]} aria-label={a} role="radio" aria-checked={state.activity === a} onClick={() => patch({ activity: state.activity === a ? "" : a })} />
              ))}
            </div>
          </PickRow>

          <label className={clsx(field, "cursor-text")}>
            <span className="min-w-0 flex-1">
              <span className={name}>Weight</span>
              <span className="mt-1 flex items-baseline gap-1.5">
                <input
                  aria-label="Weight"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={state.weight}
                  onChange={(e) => patch({ weight: e.target.value })}
                  placeholder="Add"
                  // As wide as the number, so "lb" sits right after it.
                  style={state.weight !== "" ? { width: `${state.weight.length + 0.5}ch` } : undefined}
                  className={clsx(value, "[appearance:textfield] tabular-nums [&::-webkit-inner-spin-button]:appearance-none")}
                />
                {state.weight !== "" && <span aria-hidden className="text-[17px] leading-7 text-secondary">lb</span>}
              </span>
            </span>
          </label>
          {([["Food I like", "prefs"], ["Food I avoid", "avoid"]] as const).map(([label, key]) => (
            <label key={key} className={clsx(field, "cursor-text")}>
              <span className="min-w-0 flex-1">
                <span className={name}>{label}</span>
                <textarea aria-label={label} rows={1} placeholder="Add" value={state[key]} onChange={(e) => patch({ [key]: e.target.value })} className={clsx(value, "mt-1 resize-none [field-sizing:content]")} />
              </span>
            </label>
          ))}
          <PickRow id="history-panel" label="Recipes I’ve made" chosen={<None>{made ? `${made} ${made === 1 ? "recipe" : "recipes"}` : "None yet"}</None>}>
            <History history={history} onEdit={onEdit} />
          </PickRow>
        </div>
      </Fold>
      {adjusting && <PhotoSheet key={adjusting.src} source={adjusting} onPickAnother={() => input.current?.click()} onSave={keep} onClose={() => setAdjusting(null)} />}
    </div>
  );
}
