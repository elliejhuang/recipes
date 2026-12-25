/**
 * What voice mode heard and said, kept on this device only (the last 60 turns), so a wrong answer in the kitchen can be
 * traced afterwards: a sentence cut short, words misheard, or the wrong rule. Read it at /cook/log.
 */
export type Turn = {
  /** When, in ms. */
  at: number;
  /** Everything heard for this turn, in the pieces it arrived in. More than one means it paused and went on. */
  heard: string[];
  /** Why it stopped listening: a short pause after a whole question, the phone deciding she was done, or typed text. */
  ended: "short pause" | "phone" | "typed";
  said: string | null;
  by: "app" | "claude" | "ignored";
  /** From the last words heard to having the answer. */
  ms: number;
  /** What came of saying it out loud. */
  sound?: "started" | "volume down" | "never started" | `failed: ${string}`;
  /** Whose voice it was, and why if it had to change. */
  voice?: string;
};

const KEY = "recipe-box:voice-log@1";
const MOST = 60;

export function readLog(): Turn[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Turn[];
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

function write(turns: Turn[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(turns.slice(-MOST)));
  } catch {
    /* Storage full or off: nothing is kept. */
  }
}

export function logTurn(turn: Turn) {
  write([...readLog(), turn]);
  console.info("voice", JSON.stringify(turn));
}

/** How the last reply's sound went, once that's known. */
export function logSound(at: number, sound: NonNullable<Turn["sound"]>, voice?: string) {
  const turns = readLog();
  const turn = turns.findLast((t) => t.at === at);
  if (!turn) return;
  turn.sound = sound;
  if (voice) turn.voice = voice;
  write(turns);
}

export const clearLog = () => write([]);

const BY = { app: "the app", claude: "Claude", ignored: "nobody (not taken as a question)" };

/** One turn as plain text, for copying. */
export const turnText = (t: Turn) =>
  [
    new Date(t.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }),
    `Heard: ${t.heard.join(" ... ")}`,
    `Said: ${t.said ?? "(nothing)"}`,
    `Answered by ${BY[t.by]} in ${(t.ms / 1000).toFixed(1)}s. Stopped listening: ${t.ended}.${t.sound ? ` Sound: ${t.sound}. Voice: ${t.voice ?? "Apple"}.` : ""}`,
  ].join("\n");
