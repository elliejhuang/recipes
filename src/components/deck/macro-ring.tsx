/** One macro as a ring: grape arc = value as a share of target, value inside, label beneath. No target: track only. */
export function MacroRing({
  label,
  value,
  fraction,
  size,
  stroke,
  aria,
  inside,
  below,
}: {
  label: string;
  /** Text shown inside the ring (ignored when `inside` is given). */
  value?: string;
  /** 0..1 share of target, or null when there is no target. */
  fraction: number | null;
  size: number;
  stroke: number;
  /** Readable summary for screen readers, e.g. "Calories 620 of 1,900". */
  aria?: string;
  inside?: React.ReactNode;
  below?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = fraction === null ? 0 : Math.max(0, Math.min(1, fraction));
  return (
    <div className="flex min-w-0 flex-col items-center" role={aria ? "img" : undefined} aria-label={aria}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(0,0,0,0.1)" strokeWidth={stroke} />
          {f > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="var(--color-grape)"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${f * c} ${c}`}
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[13px] leading-none font-medium text-ink tabular-nums">
          {inside ?? value}
        </span>
      </div>
      {below ?? <span className="mt-1 text-[12px] leading-4 text-grape">{label}</span>}
    </div>
  );
}
