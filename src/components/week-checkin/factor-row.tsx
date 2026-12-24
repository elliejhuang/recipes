"use client";

import { ChevronDown, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";

type Props = {
  label: string;
  include: string;
  on: boolean;
  onToggle(): void;
  value: string;
  options: { value: string; label: string }[];
  onChange(value: string): void;
  Icon: LucideIcon;
  color: string;
};

/**
 * One "other factor". Feedback r6: a small select button on the left for whether Claude hears about it, and its value as
 * a pill with its own icon and colour on the right. Picking a value also turns it on.
 */
export function FactorRow({ label, include, on, onToggle, value, options, onChange, Icon, color }: Props) {
  return (
    <div className="flex min-h-[52px] items-center gap-1">
      <button type="button" role="checkbox" aria-checked={on} aria-label={include} onClick={onToggle} className="-ml-2.5 flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ink">
        {/* Feedback r7: "just a filled in dot is enough", no check mark. */}
        <span aria-hidden className={clsx("size-6 rounded-full transition-colors duration-150", on ? "bg-grape" : "shadow-[inset_0_0_0_1.5px_#8e8e93]")} />
      </button>
      <span className="flex-1 text-[16px] leading-6">{label}</span>
      <span className={clsx("relative flex h-11 items-center gap-1.5 rounded-full pr-3 pl-3.5 text-[15px] leading-5 font-medium transition-colors duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink", on ? [color, "text-ink"] : "bg-card text-secondary")}>
        <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        <span aria-hidden>{options.find((o) => o.value === value)?.label}</span>
        <ChevronDown aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        {/* The real select covers the whole pill, so a tap anywhere on it opens the phone's own picker. */}
        <select
          aria-label={label}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            if (!on) onToggle();
          }}
          className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full border-0 bg-transparent text-[16px] opacity-0"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </span>
    </div>
  );
}
