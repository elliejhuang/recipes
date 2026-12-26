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
