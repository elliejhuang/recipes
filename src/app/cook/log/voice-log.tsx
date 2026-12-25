"use client";

/** What voice mode heard and said on this device, newest first, to read or copy when an answer was wrong. */
import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { isNativeApp } from "@/lib/voice/use-voice";
import { readLog, turnText, type Turn } from "@/lib/voice/voice-log";

/** Which app this is matters for sound: only builds since replies got their own playback session can read Health. */
function device(): string {
  if (!isNativeApp()) return "Opened in a browser, not the iPhone app.";
  const app = (window as unknown as { __myTableNative?: { readHealth?: unknown } }).__myTableNative;
  return app?.readHealth ? "iPhone app, with the Silent mode fix." : "iPhone app from before the Silent mode fix. Install it again from the Mac to get it.";
}

type Seen = { turns: Turn[]; device: string };
let seen: Seen | null = null;
const read = () => (seen ??= { turns: readLog().reverse(), device: device() });
const subscribe = () => () => {
  seen = null;
};

export function VoiceLog() {
  const router = useRouter();
  const log = useSyncExternalStore(subscribe, read, () => null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  if (!log) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText([log.device, ...log.turns.map(turnText)].join("\n\n"));
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-paper text-ink">
      <main className="mx-auto w-full max-w-md px-6 pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))]">
        <div className="flex items-start gap-2">
          <h1 className="min-w-0 flex-1 pt-2 text-[20px] font-semibold leading-7 tracking-[-0.01em]">What voice mode heard</h1>
          <button
            type="button"
            aria-label="Close"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
            className="-mr-3 flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-black/[0.05]"
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>
        <p className="mt-1 text-[15px] leading-5 text-grape">Kept on this phone only. {log.device}</p>
        {log.turns.length === 0 ? (
          <p className="mt-6 text-[17px] leading-6 text-grape">Nothing yet. Ask voice mode something first.</p>
        ) : (
          <>
            <button type="button" onClick={copy} className="mt-4 h-11 rounded-btn bg-black/[0.05] px-4 text-[15px] font-medium leading-5">
              {copied === "yes" ? "Copied" : copied === "no" ? "Couldn't copy. Try again" : "Copy the log"}
            </button>
            <ul role="list" className="mt-4 space-y-5">
              {log.turns.map((t, i) => (
                <li key={`${t.at}-${i}`} className="whitespace-pre-line text-[15px] leading-6 [overflow-wrap:anywhere]">
                  {turnText(t)}
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
