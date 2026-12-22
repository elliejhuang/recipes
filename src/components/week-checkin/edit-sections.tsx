"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { CheckinState, Section } from "@/lib/plan/checkin";

const ghost = "inline-flex size-11 items-center justify-center rounded-xl text-secondary hover:bg-black/[0.05] disabled:opacity-30 disabled:hover:bg-transparent";
const field = "w-full rounded-2xl bg-card px-4 py-3 text-[17px] leading-6 text-ink placeholder:text-secondary focus:outline-2 focus:outline-ink";

/** Show or hide, reorder, add and delete the check-in's sections. Hidden sections keep what was written in them. */
export function EditSections({ state, onChange }: { state: CheckinState; onChange(next: CheckinState): void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"text" | "choices">("text");
  const [choices, setChoices] = useState("");

  const set = (sections: Section[]) => onChange({ ...state, sections });
  const move = (i: number, by: number) => {
    const next = [...state.sections];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set(next);
  };
  const options = choices.split(",").map((c) => c.trim()).filter(Boolean);
  const valid = name.trim().length > 0 && (kind === "text" || options.length >= 2);
  const save = () => {
    if (!valid) return;
    const section: Section = { id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, name: name.trim(), kind, visible: true, ...(kind === "choices" ? { choices: options } : null) };
    set([...state.sections, section]);
    setName("");
    setChoices("");
    setKind("text");
    setAdding(false);
  };

  return (
    <div>
      <ul className="divide-y divide-rule">
        {state.sections.map((s, i) => (
          <li key={s.id} className="flex min-h-14 items-center gap-1">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-[17px] leading-6">
              <input
                type="checkbox"
                aria-label={`Show ${s.name}`}
                checked={s.visible}
                onChange={(e) => set(state.sections.map((x) => (x.id === s.id ? { ...x, visible: e.target.checked } : x)))}
                className="size-5 shrink-0 accent-grape"
              />
              <span className="min-w-0 truncate">{s.name}</span>
            </label>
            {s.id.startsWith("c-") && (
              <button type="button" aria-label={`Delete ${s.name}`} onClick={() => set(state.sections.filter((x) => x.id !== s.id))} className="min-h-11 rounded-xl px-2 text-[13px] text-secondary hover:bg-black/[0.05]">
                Delete
              </button>
            )}
            <button type="button" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className={ghost}>
              <ChevronUp size={20} strokeWidth={1.75} aria-hidden />
            </button>
            <button type="button" aria-label={`Move ${s.name} down`} disabled={i === state.sections.length - 1} onClick={() => move(i, 1)} className={ghost}>
              <ChevronDown size={20} strokeWidth={1.75} aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      {adding ? (
        <div className="mt-6 space-y-4">
          <input aria-label="Section name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Section name" className={field} />
          <div className="flex gap-6 text-[17px] leading-6">
            {(["text", "choices"] as const).map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="section-kind" checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-grape" />
                {k === "text" ? "Free text" : "Choices"}
              </label>
            ))}
          </div>
          {kind === "choices" && <input aria-label="Choices" value={choices} onChange={(e) => setChoices(e.target.value)} placeholder="Comma separated: Great, Okay, Low" className={field} />}
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={!valid} className="h-12 flex-1 rounded-xl bg-lemon text-[17px] font-semibold text-ink hover:bg-[#e6e1a8] disabled:opacity-50">
              Save section
            </button>
            <button type="button" onClick={() => setAdding(false)} className="h-12 rounded-xl px-4 text-[15px] text-secondary hover:bg-black/[0.05]">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-2 flex h-14 w-full items-center text-[17px] text-[#1f6a9c] hover:text-ink">
          Add section
        </button>
      )}
    </div>
  );
}
