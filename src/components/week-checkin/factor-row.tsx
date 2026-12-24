"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";

type Option = { value: string; label: string; Icon: LucideIcon; color: string };
type Props = {
  label: string;
  include: string;
  on: boolean;
  onToggle(): void;
  value: string;
  options: Option[];
  onChange(value: string): void;
};

/**
 * One "other factor". Feedback r6: a small select button on the left for whether Claude hears about it, and its value as
 * a pill with its own icon and colour on the right. Picking a value also turns it on.
 */
export function FactorRow({ label, include, on, onToggle, value, options, onChange }: Props) {
  return (
    <div className="flex min-h-[52px] items-center gap-1">
      <button type="button" role="checkbox" aria-checked={on} aria-label={include} onClick={onToggle} className="-ml-2.5 flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ink">
        {/* Feedback r7: "just a filled in dot is enough", no check mark. */}
        <span aria-hidden className={clsx("size-6 rounded-full transition-colors duration-150", on ? "bg-grape" : "shadow-[inset_0_0_0_1.5px_#8e8e93]")} />
      </button>
      <span className="flex-1 text-[16px] leading-6">{label}</span>
      <PillSelect
        label={label}
        on={on}
        value={value}
        options={options}
        onChange={(v) => {
          onChange(v);
          if (!on) onToggle();
        }}
      />
    </div>
  );
}

/** The pill and its menu. The choices are rounded rectangles that follow the menu's own corners, the current one filled in. */
function PillSelect({ label, on, value, options, onChange }: Pick<Props, "label" | "on" | "value" | "options" | "onChange">) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const chosen = Math.max(0, options.findIndex((o) => o.value === value));
  const { Icon, color, label: shown } = options[chosen];

  const show = () => {
    setActive(chosen);
    setOpen(true);
  };
  const pick = (i: number) => {
    setOpen(false);
    onChange(options[i].value);
  };

  // Opens upward when there isn't room below.
  useLayoutEffect(() => {
    if (!open || !root.current || !menu.current) return;
    const pill = root.current.getBoundingClientRect();
    const need = menu.current.offsetHeight + 16;
    setUp(window.innerHeight - pill.bottom < need && pill.top > need);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <span ref={root} className="relative">
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (step) {
            e.preventDefault();
            if (open) setActive((a) => Math.min(options.length - 1, Math.max(0, a + step)));
            else show();
          } else if (open && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            pick(active);
          } else if (open && (e.key === "Home" || e.key === "End")) {
            e.preventDefault();
            setActive(e.key === "Home" ? 0 : options.length - 1);
          } else if (open && e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={clsx("flex h-11 items-center gap-1.5 rounded-full pr-3 pl-3.5 text-[15px] leading-5 font-medium focus-visible:outline-2 focus-visible:outline-ink", on ? [color, "text-ink"] : "bg-card text-secondary")}
      >
        <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        <span>{shown}</span>
        <ChevronDown aria-hidden size={16} strokeWidth={1.75} className={clsx("shrink-0 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      {open && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="listbox"
          aria-label={label}
          // Keeps focus on the pill, so its keys go on working.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className={clsx("fade-in absolute right-0 z-20 flex w-max min-w-44 flex-col gap-1 rounded-[20px] bg-white p-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.14)]", up ? "bottom-full mb-2" : "top-full mt-2")}
        >
          {options.map((o, i) => (
            <div
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === chosen}
              onClick={() => pick(i)}
              onPointerMove={() => setActive(i)}
              className={clsx("flex min-h-11 cursor-pointer items-center gap-2 rounded-[14px] pr-5 pl-3.5 text-[15px] leading-5 font-medium text-ink", i === chosen ? o.color : i === active && "bg-card")}
            >
              <o.Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
              {o.label}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}
