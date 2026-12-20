import type { PlanPeriod } from "@/lib/plan/types";

const base = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function PeriodIcon({ period }: { period: PlanPeriod }) {
  switch (period) {
    case "breakfast": // cup
      return (
        <svg {...base}>
          <path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9Z" />
          <path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H15.5" />
          <path d="M9 3.5v2M12.5 3.5v2" />
        </svg>
      );
    case "lunch": // sun
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="3.8" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
        </svg>
      );
    case "snack": // leaf
      return (
        <svg {...base}>
          <path d="M5 19c0-8 4-13 14-14 0 9-4 14-12 14" />
          <path d="M5 19c3-4 6-6 9-8" />
        </svg>
      );
    case "dinner": // moon
      return (
        <svg {...base}>
          <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z" />
        </svg>
      );
    case "dessert": // cake slice
      return (
        <svg {...base}>
          <path d="M4 18h16M5 18v-4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4" />
          <path d="M12 12V9M12 9c-1 0-1.5-.8-1.2-1.6.3-.7 1.2-1.4 1.2-2.4 0 1 .9 1.7 1.2 2.4.3.8-.2 1.6-1.2 1.6Z" />
        </svg>
      );
  }
}

export const Check = () => (
  <svg {...base} width={16} height={16} strokeWidth={2.2}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const Swap = () => (
  <svg {...base} width={16} height={16}>
    <path d="M7 4 4 7l3 3M4 7h13M17 20l3-3-3-3M20 17H7" />
  </svg>
);
export const Close = () => (
  <svg {...base} width={16} height={16} strokeWidth={2}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);
export const Chevron = () => (
  <svg {...base} width={14} height={14} strokeWidth={2}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
