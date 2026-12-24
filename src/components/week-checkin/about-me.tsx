"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, Bike, Camera, ChevronDown, Dumbbell, Flame, Footprints, Mountain, Pencil, Scale, User, Zap, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { ACTIVITY, GOALS, PHOTO_KEY, type CheckinState, type Rated } from "@/lib/plan/checkin";
import { PERIOD_COLOR, PERIOD_LABEL } from "@/lib/plan/types";
import { Fold } from "./fold";
import { HealthRow } from "./health-row";
import { Stars } from "./made-card";

const SIDE = 256; // px of the stored square photo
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

/** The picked file, cropped to a centred square and shrunk, as a small JPEG data URL. It never leaves the device. */
async function squarePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const crop = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(SIDE, crop);
    const cx = canvas.getContext("2d");
    if (!cx || !crop) throw new Error("No image");
    cx.fillStyle = "#fff"; // JPEG has no transparency: without this it turns black
    cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.imageSmoothingQuality = "high";
    cx.drawImage(img, (img.naturalWidth - crop) / 2, (img.naturalHeight - crop) / 2, crop, crop, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A chosen goal or activity, on its folded field. */
function Tag({ look: { Icon, color }, children }: { look: Look; children: string }) {
  return (
    <span data-goal-tag className={clsx("inline-flex min-w-0 items-center gap-1.5 rounded-full py-1.5 pr-3.5 pl-3 text-[15px] leading-5 font-medium", color)}>
      <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
      <span className="truncate">{children}</span>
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
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={clsx(field, "focus-visible:outline-2 focus-visible:outline-ink")}>
        <span className="min-w-0 flex-1">
          <span className={name}>{label}</span>{" "}
          {!open && <span className="mt-2 flex items-center gap-3">{chosen}</span>}
        </span>
        <ChevronDown aria-hidden size={20} strokeWidth={1.75} className={clsx("shrink-0 text-secondary transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      <Fold id={id} open={open}>
        <div className="pt-1 pb-5">{children}</div>
      </Fold>
    </div>
  );
}

const Dot = ({ on }: { on: boolean }) => <span aria-hidden className={clsx("size-5 shrink-0 rounded-full transition-colors duration-150", on ? "bg-grape" : "bg-ink/10")} />;

function Tile({ look: { Icon, color }, on, label, ...rest }: { look: Look; on: boolean; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={clsx(tile, on ? [color, "font-medium"] : "bg-white hover:bg-white/60")}>
      <Icon aria-hidden size={20} strokeWidth={1.75} className="shrink-0" />
      <span className="min-w-0 flex-1">{label}</span>
      <Dot on={on} />
    </button>
  );
}

/** Feedback r8: "more like a recipe card of some sort", like last week's meals. */
function DislikedCard({ r }: { r: Rated }) {
  const meta = [r.period && PERIOD_LABEL[r.period], r.minutes ? `${r.minutes} min` : null].filter(Boolean).join(" · ");
  return (
    <div data-card className="flex min-h-[76px] items-center gap-3 rounded-[20px] px-5 py-4 text-ink" style={{ backgroundColor: PERIOD_COLOR[r.period ?? "dinner"] }}>
      {r.photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- her own upload, shown at thumbnail size
        <img src={r.photoUrl} alt="" className="-ml-1 size-11 shrink-0 rounded-xl object-cover" />
      )}
      <span className="min-w-0 flex-1">
        {meta && <span className="block text-[13px] leading-5 text-grape">{meta}</span>}
        <span className="block text-[17px] leading-6 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{r.title}</span>
      </span>
      <Stars rating={r.rating} />
    </div>
  );
}

/**
 * Feedback r6: "About me", one grey rounded box that drops open. Tap the photo to change it. Goals, activity, weight and
 * food are the same kind of row; goals and activity open to icon tiles.
 */
export function AboutMe({ state, patch, disliked }: { state: CheckinState; patch(p: Partial<CheckinState>): void; disliked: Rated[] }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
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
    let next: string;
    try {
      next = await squarePhoto(file);
    } catch {
      setError("That photo couldn't be opened. Try another one.");
      return;
    }
    setPhoto(next);
    try {
      window.localStorage.setItem(PHOTO_KEY, next);
    } catch {
      setError("There isn't room on this device to keep the photo.");
    }
  }

  const other = state.otherGoal.trim();
  // Feedback r8: "just show ... the first main goal, and then you say there's more".
  const goals = [...GOALS.filter((g) => state.goals.includes(g)).map((g) => ({ g: g as string, look: GOAL_LOOK[g] })), ...(other ? [{ g: other, look: OTHER }] : [])];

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
          onClick={() => input.current?.click()}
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
            chosen={
              goals.length ? (
                <>
                  <Tag look={goals[0].look}>{goals[0].g}</Tag>
                  {goals.length > 1 && <span className="shrink-0 text-[15px] leading-5 text-secondary">+{goals.length - 1} more</span>}
                </>
              ) : (
                <None>Not selected</None>
              )
            }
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
            chosen={state.activity ? ACTIVITY.filter((a) => a === state.activity).map((a) => <Tag key={a} look={ACTIVITY_LOOK[a]}>{a}</Tag>) : <None>Not selected</None>}
          >
            <div role="radiogroup" aria-label="Activity" className="flex flex-col gap-3">
              {ACTIVITY.map((a) => (
                <Tile key={a} look={ACTIVITY_LOOK[a]} on={state.activity === a} label={a} role="radio" aria-checked={state.activity === a} onClick={() => patch({ activity: state.activity === a ? "" : a })} />
              ))}
            </div>
          </PickRow>

          <HealthRow patch={patch} />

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
          {/* Feedback r7: fills itself from her ratings. Rating a recipe higher later takes it off again. */}
          <PickRow id="disliked-panel" label="Recipes I don’t like" chosen={<None>{disliked.length ? `${disliked.length} ${disliked.length === 1 ? "recipe" : "recipes"}` : "None yet"}</None>}>
            <div data-disliked>
              {disliked.length ? (
                <ul className="flex flex-col gap-3">
                  {disliked.map((r) => (
                    <li key={r.title}>
                      <DislikedCard r={r} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[15px] leading-5 text-secondary">Meals you rate 1 or 2 stars show up here.</p>
              )}
            </div>
          </PickRow>
        </div>
      </Fold>
    </div>
  );
}
