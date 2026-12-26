"use client";

/**
 * Feedback r8: the recipe sheet is always editable, "make it so it's always editable" instead of an Edit button.
 * Everything looks like plain text until it's tapped, and saves when it's left.
 */
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Minus, Plus, X } from "lucide-react";
import { clsx } from "clsx";
import type { Ingredient } from "@/db/schema";
import { shortenAmount, splitAmount } from "@/lib/parse-ingredient";
import { choiceSlots } from "@/lib/slots";
import { ScaleButtons } from "./scale-buttons";
import { Fold } from "./week-checkin/fold";

/** Text that turns into a field where it stands. `onSave` runs only when it changed; a refused value (false) puts the old one back. */
export function InlineText({ label, value, onSave, className, placeholder, twoLines, pill }: { label: string; value: string; onSave(next: string): void | false; className?: string; placeholder?: string; /** Longer than two lines, it ends in "…" until it's tapped. */ twoLines?: boolean; /** A filled pill, for a short value that wouldn't otherwise look like a field. */ pill?: boolean }) {
  const [text, setText] = useState(value);
  const [from, setFrom] = useState(value);
  const el = useRef<HTMLTextAreaElement>(null);
  if (from !== value) {
    setFrom(value);
    setText(value);
  }
  useLayoutEffect(() => {
    const e = el.current;
    if (!e) return;
    const fit = () => {
      e.style.height = "0";
      e.style.height = `${e.scrollHeight}px`;
    };
    fit();
    // Wraps differently once the width settles or changes.
    let w = e.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (e.offsetWidth === w) return;
      w = e.offsetWidth;
      fit();
    });
    ro.observe(e);
    return () => ro.disconnect();
  }, [text]);
  const field = (
    <textarea
      ref={el}
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.currentTarget.blur();
      }}
      onBlur={() => {
        const next = text.trim();
        if (next === value.trim()) setText(value);
        else if (onSave(next) === false) setText(value);
      }}
      className={clsx(
        "peer block resize-none overflow-hidden border-0 [overflow-wrap:anywhere] placeholder:text-grape focus:outline-none",
        pill ? "rounded-lg bg-white/60 px-2.5 py-1 focus:bg-white" : "rounded-[4px] bg-transparent p-0 focus:bg-white/55 focus:shadow-[0_0_0_6px_rgba(255,255,255,0.55)]",
        twoLines && "max-h-[2lh] not-focus:!text-transparent focus:max-h-none",
        className,
      )}
    />
  );
  if (!twoLines) return field;
  return (
    <span className="relative block">
      {field}
      <span aria-hidden className={clsx("pointer-events-none absolute inset-0 line-clamp-2 [overflow-wrap:anywhere] peer-focus:hidden", className)}>
        {text}
      </span>
    </span>
  );
}

/** The blank last line: type, press return, and it joins the list. */
function AddLine({ label, placeholder = label, onAdd }: { label: string; placeholder?: string; onAdd(line: string): void }) {
  const [text, setText] = useState("");
  const add = () => {
    const line = text.trim();
    setText("");
    if (line) onAdd(line);
  };
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <Plus aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-grape" />
      <input
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
        onBlur={add}
        className="h-11 min-w-0 flex-1 rounded-[4px] border-0 bg-transparent p-0 text-[15px] leading-5 text-ink placeholder:text-grape focus:outline-none"
      />
    </span>
  );
}

/** One field for both; the example says so. */
export const ADD_INGREDIENT = "Add ingredient, like 2 tbsp olive oil";

const amountCls = "w-20 shrink-0 text-[15px] leading-5 text-grape tabular-nums";

export type IngredientEdits = {
  choose(option: Ingredient): void;
  change(row: Ingredient, line: string): void;
  remove(row: Ingredient): void;
  add(line: string): void;
  addSwap(row: Ingredient, line: string): void;
};

export function SheetIngredients({ rows, servings, onServings, onScale, scaling, edits }: { rows: Ingredient[]; servings: number; onServings(n: number): void; onScale(factor: number): void; scaling: boolean; edits: IngredientEdits }) {
  // A plain ingredient that was left out isn't listed.
  const slots = choiceSlots(rows).filter((s) => s.options.length > 1 || s.options[0].selected);
  return (
    <>
      {slots.length > 0 && (
        <div className="pt-1 pb-2">
          <ScaleButtons onScale={onScale} disabled={scaling} />
        </div>
      )}
      <ul>
        {slots.map(({ options }) =>
          options.length > 1 ? <Choice key={options[0].id} options={options} edits={edits} /> : <Line key={options[0].id} row={options[0]} edits={edits} />,
        )}
      </ul>
      {/* Ellie, Dec 26: at the left edge, under the amounts, with an example, so it's clear the amount goes in here too. */}
      <div className="flex">
        <AddLine label="Add an ingredient" placeholder={ADD_INGREDIENT} onAdd={edits.add} />
      </div>
      <Servings value={servings} onChange={onServings} />
    </>
  );
}

/** Feedback r9: "make it more obvious that you can type in an amount": a pill to tap, and it says so when it's empty.
 *  "Amount" for one row: shown short ("2 tbsp"), kept as written unless it's changed. */
function Amount({ row, onLine }: { row: Ingredient; onLine(line: string): void }) {
  const { amount, rest } = splitAmount(row.raw);
  return (
    // The pill is 28px tall; the label around it takes a tap over the row's whole height.
    <label className="-my-2 block shrink-0 py-2">
      <InlineText label="Amount" value={shortenAmount(amount)} onSave={(a) => onLine(`${a} ${amount ? rest : row.raw}`.trim())} placeholder="Amount" pill className={amountCls} />
    </label>
  );
}

function Line({ row, edits }: { row: Ingredient; edits: IngredientEdits }) {
  const { amount, rest } = splitAmount(row.raw);
  const [active, setActive] = useState(false);
  const id = useId();
  return (
    <li onFocus={() => setActive(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setActive(false)}>
      <Row amount={<Amount row={row} onLine={(l) => edits.change(row, l)} />}>
      <InlineText
        label="Ingredient"
        value={amount ? rest : row.raw}
        // Emptied: it comes off the list, with Undo.
        onSave={(name) => (name ? edits.change(row, `${amount} ${name}`.trim()) : edits.remove(row))}
        className="min-w-0 flex-1 self-center text-[15px] leading-5 text-ink"
      />
      </Row>
      {/* Offered only on the line being edited, so the list stays quiet. */}
      <Fold id={id} open={active}>
        <div className="flex pl-[90px]">
          <AddLine label="Add a swap" onAdd={(line) => edits.addSwap(row, line)} />
        </div>
      </Fold>
    </li>
  );
}

function Row({ amount, children }: { amount: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-start gap-2.5 py-2">
      {amount}
      {children}
    </div>
  );
}

/**
 * Feedback r8: "the multiple ingredient one is styled so differently". A choice is a plain row like the others with a
 * small arrow; tapped, the options open under it as plain rows with a filled dot on the one in use.
 */
function Choice({ options, edits }: { options: Ingredient[]; edits: IngredientEdits }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const id = useId();
  const on = options.filter((o) => o.selected);
  // Several chosen at once: each keeps its own amount in its name, since one column can't speak for all of them.
  const several = on.length > 1;
  const chosen = on[0] ?? options[0];
  const nameOf = (o: Ingredient) => {
    const p = splitAmount(o.raw);
    return p.amount ? p.rest : o.raw;
  };
  const sameAmount = new Set(options.map((o) => splitAmount(o.raw).amount)).size === 1;
  return (
    <li>
      <Row amount={several ? <span className={amountCls} /> : <Amount row={chosen} onLine={(l) => edits.change(chosen, l)} />}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="-my-2 flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-sm py-2 text-left text-[15px] leading-5 text-ink focus-visible:outline-ink"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{several ? on.map((o) => o.raw).join(" + ") : nameOf(chosen)}</span>
          <ChevronDown aria-hidden size={16} strokeWidth={1.75} className={clsx("shrink-0 text-grape transition-transform duration-300 motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </Row>
      <Fold id={id} open={open}>
        <div className="pb-2 pl-[90px]">
        {editing ? (
          <ul aria-label="Edit options">
            {options.map((o) => (
              <li key={o.id} className="flex min-h-11 items-center gap-2">
                <InlineText label="Option" value={o.raw} onSave={(line) => (line ? edits.change(o, line) : edits.remove(o))} className="min-w-0 flex-1 text-[15px] leading-5 text-ink" />
                <button type="button" aria-label={`Remove ${nameOf(o)}`} onClick={() => edits.remove(o)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-grape hover:bg-white/60 focus-visible:outline-ink">
                  <X aria-hidden size={16} strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
        <div role="group" aria-label={several ? "Choose any" : "Choose one"}>
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={o.selected}
              onClick={() => {
                edits.choose(o);
                if (!several) setOpen(false);
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded-sm py-2 text-left text-[15px] leading-5 text-ink focus-visible:outline-ink"
            >
              <span aria-hidden className={clsx("size-4 shrink-0 rounded-full", o.selected ? "bg-grape" : "shadow-[inset_0_0_0_1.5px_#4d4f6b]")} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{sameAmount && !several ? nameOf(o) : o.raw}</span>
            </button>
          ))}
        </div>
        )}
          <div className="flex items-center">
            <AddLine label="Add a swap" onAdd={(line) => edits.addSwap(chosen, line)} />
            <button type="button" onClick={() => setEditing((e) => !e)} className="min-h-11 shrink-0 rounded-sm pl-2 text-[13px] leading-5 text-grape hover:text-ink focus-visible:outline-ink">
              {editing ? "Done" : "Edit swaps"}
            </button>
          </div>
        </div>
      </Fold>
    </li>
  );
}

function Servings({ value, onChange }: { value: number; onChange(n: number): void }) {
  const step = (by: number, label: string, Icon: typeof Plus, off: boolean) => (
    <button type="button" aria-label={label} disabled={off} onClick={() => onChange(value + by)} className="flex size-11 items-center justify-center rounded-full hover:bg-white/60 focus-visible:outline-ink disabled:opacity-35">
      <Icon aria-hidden size={18} strokeWidth={2} />
    </button>
  );
  return (
    <div role="group" aria-label="Servings" className="mt-5 flex w-max items-center rounded-btn bg-white/60 text-ink">
      {step(-1, "Fewer servings", Minus, value <= 1)}
      <span aria-live="polite" className="min-w-[5.5rem] text-center text-[15px] leading-5 font-medium tabular-nums">
        {value === 1 ? "1 serving" : `${value} servings`}
      </span>
      {step(1, "More servings", Plus, value >= 99)}
    </div>
  );
}

export const linesOf = (method: string | null) => (method ?? "").split("\n").map((l) => l.trim().replace(/^(\d+[.)]|[-\u2022*])\s+/, "")).filter(Boolean);

export type StepEdits = { change(index: number, text: string): void; remove(index: number): void; add(text: string): void };

/** Feedback r8b: each step keeps its own key, so removing one can't hand its field (and the cursor in it) to the next. */
export function SheetSteps({ method, edits }: { method: string | null; edits: StepEdits }) {
  const lines = linesOf(method);
  const [steps, setSteps] = useState(() => lines.map((text, key) => ({ key, text })));
  const [nextKey, setNextKey] = useState(lines.length);
  if (steps.length !== lines.length || steps.some((s, i) => s.text !== lines[i])) {
    // Same count: a rewrite where it stands. Otherwise match what's unchanged from the top and from the bottom.
    let top = 0;
    while (top < steps.length && top < lines.length && steps[top].text === lines[top]) top++;
    let end = 0;
    while (end < Math.min(steps.length, lines.length) - top && steps[steps.length - 1 - end].text === lines[lines.length - 1 - end]) end++;
    let key = nextKey;
    setSteps(
      lines.map((text, i) => {
        if (steps.length === lines.length || i < top) return { key: steps[i].key, text };
        if (i >= lines.length - end) return { key: steps[steps.length - (lines.length - i)].key, text };
        return { key: key++, text };
      }),
    );
    setNextKey(key);
  }
  return (
    <>
      <ol>
        {steps.map((step, i) => (
          <li key={step.key} className="flex gap-3 py-2.5 text-[15px] leading-[22px]">
            <span aria-hidden className="w-4 shrink-0 text-grape tabular-nums">{i + 1}</span>
            <InlineText
              label="Step"
              value={step.text}
              onSave={(next) => {
                if (next) return edits.change(i, next);
                // Dropped here by its key: when the next step says the same thing, the text alone can't tell which one went.
                setSteps((all) => all.filter((s) => s.key !== step.key));
                edits.remove(i);
              }}
              className="min-w-0 flex-1 text-[15px] leading-[22px] text-ink"
            />
          </li>
        ))}
      </ol>
      <div className="flex pl-7">
        <AddLine label="Add a step" onAdd={edits.add} />
      </div>
    </>
  );
}
