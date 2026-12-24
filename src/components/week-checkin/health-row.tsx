"use client";

import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import type { CheckinState } from "@/lib/plan/checkin";
import { HEALTH_KEY, NO_LINK, applyHealth, healthReader, reviveLink, type HealthLink } from "@/lib/plan/health";

const PROBLEM: Record<string, string> = {
  empty: "Nothing found. In the Health app, tap your picture, then Apps, and allow My Table.",
  locked: "Unlock your iPhone and try again.",
};
const FAILED = "Apple Health isn’t available in this install.";

function save(link: HealthLink) {
  try {
    window.localStorage.setItem(HEALTH_KEY, JSON.stringify(link));
  } catch {}
}

/** Weight and activity from Apple Health. Only shown in the iPhone app; once on, it refreshes each time this page opens. */
export function HealthRow({ patch }: { patch(p: Partial<CheckinState>): void }) {
  const [shown, setShown] = useState(false);
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState("");
  const link = useRef<HealthLink>(NO_LINK);
  const started = useRef(false);

  async function read() {
    const reader = healthReader();
    if (!reader) return;
    setOn(true);
    setStatus("Reading…");
    const result = await reader();
    // Turned off while Apple's permission screen was up.
    if (!link.current.on) return;
    if ("error" in result) return setStatus(PROBLEM[result.error] ?? FAILED);
    const next = applyHealth(result.data, link.current);
    link.current = next.link;
    save(next.link);
    patch(next.patch);
    setStatus(next.found ? "Weight and activity are up to date." : PROBLEM.empty);
  }

  useEffect(() => {
    if (started.current || !healthReader()) return;
    started.current = true;
    try {
      link.current = reviveLink(window.localStorage.getItem(HEALTH_KEY));
    } catch {}
    setShown(true);
    if (link.current.on) void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);

  function toggle() {
    if (on) {
      link.current = NO_LINK;
      save(NO_LINK);
      setOn(false);
      setStatus("");
      return;
    }
    link.current = { ...NO_LINK, on: true };
    save(link.current);
    void read();
  }

  if (!shown) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Apple Health"
      aria-describedby="health-status"
      onClick={toggle}
      className="flex w-full items-center gap-4 rounded-xl py-3.5 text-left text-ink focus-visible:outline-2 focus-visible:outline-ink"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 text-secondary">Apple Health</span>
        <span id="health-status" role="status" className="mt-1 block text-[15px] leading-6">
          {status || "Fill in weight and activity for me"}
        </span>
      </span>
      <span aria-hidden className={clsx("flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 motion-reduce:transition-none", on ? "bg-grape" : "bg-ink/15")}>
        <span className={clsx("size-6 rounded-full bg-white transition-transform duration-200 motion-reduce:transition-none", on && "translate-x-5")} />
      </span>
    </button>
  );
}
