/**
 * Replies in the Kokoro voice, made by the server (/api/cook/speak) and played as audio files. Anything that goes wrong
 * (not set up, offline, slow, refused by the browser) hands back to the phone's own voice, so a reply is never lost.
 */

/** The first piece has this long to arrive; after that the phone's voice says the reply. */
const FIRST_MS = 2_000;
/** A later piece may still be on its way when the one before ends. */
const NEXT_MS = 4_000;
/** Audio that hasn't begun by now was refused without saying so. */
const BEGIN_MS = 1_200;
/** After a failure, leave it alone for a while instead of making every reply wait. */
const REST_MS = 60_000;
const KEEP = 24;

let on = false;
let restUntil = 0;
/** One player for the whole app: iOS only lets it play later if it was first played inside a tap. */
let player: HTMLAudioElement | null = null;
const ready = new Map<string, Promise<string>>();

/** Asks the server whether the voice is set up. Until it says yes, the phone's voice is used. */
export async function checkKokoro() {
  try {
    const res = await fetch("/api/cook/speak");
    on = res.ok && ((await res.json()) as { on?: unknown }).on === true;
  } catch {
    on = false;
  }
}

export const kokoroReady = () => on && Date.now() >= restUntil && navigator.onLine !== false;

/** A tenth of a second of silence, made here so there's no file to wait for. */
function silence(): string {
  const samples = 800;
  const b = new DataView(new ArrayBuffer(44 + samples));
  const put = (at: number, s: string) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF"); b.setUint32(4, 36 + samples, true); put(8, "WAVEfmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true);
  put(36, "data"); b.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) b.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
}

/** From a tap, so the replies that follow are allowed to play. */
export function unlockKokoro() {
  if (player || typeof Audio === "undefined") return;
  try {
    player = new Audio(silence());
    void player.play()?.catch((e: Error) => {
      // Not a tap after all: the next one tries again. (A reply starting over the silence is fine.)
      if (e.name === "NotAllowedError") player = null;
    });
  } catch {
    player = null;
  }
}

/** The audio for one piece, as an address to play. Asked for once, and kept for "say that again". */
export function loadKokoro(text: string): Promise<string> {
  const have = ready.get(text);
  if (have) return have;
  const made = (async () => {
    const res = await fetch("/api/cook/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    if (!res.ok) {
      if (res.status === 503) on = false;
      throw new Error(`the voice server said ${res.status}`);
    }
    return URL.createObjectURL(await res.blob());
  })();
  ready.set(text, made);
  made.catch(() => ready.get(text) === made && ready.delete(text));
  if (ready.size > KEEP) {
    const [oldest, url] = ready.entries().next().value!;
    ready.delete(oldest);
    void url.then((u) => URL.revokeObjectURL(u), () => {});
  }
  return made;
}

const within = <T,>(p: Promise<T>, ms: number, why: string) => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error(why)), ms)))]).finally(() => clearTimeout(t));
};

/** Plays one address to its end. */
function play(url: string, stop: AbortSignal, onStart: () => void): Promise<void> {
  const a = (player ??= new Audio());
  return new Promise<void>((done, failed) => {
    let begun = false;
    let late: ReturnType<typeof setTimeout>;
    const begin = setTimeout(() => finish(() => failed(new Error("the phone didn't play it"))), BEGIN_MS);
    const finish = (then: () => void) => {
      clearTimeout(begin);
      clearTimeout(late);
      a.onplaying = a.onended = a.onerror = null;
      stop.removeEventListener("abort", stopped);
      a.pause();
      then();
    };
    const stopped = () => finish(done);
    stop.addEventListener("abort", stopped);
    a.onplaying = () => {
      if (begun) return;
      begun = true;
      clearTimeout(begin);
      // A call or Siri can pause it for good: don't wait on it forever.
      late = setTimeout(() => finish(done), (Number.isFinite(a.duration) ? a.duration * 1000 : 25_000) + 3_000);
      onStart();
    };
    a.onended = () => finish(done);
    a.onerror = () => finish(() => failed(new Error("the audio was broken")));
    a.src = url;
    a.play()?.catch((e: Error) => !stop.aborted && finish(() => failed(new Error(`the phone refused to play it (${e.name})`))));
  });
}

/**
 * Says the pieces in order. Resolves to how many were said, and why it stopped if that isn't all of them, so the phone's
 * voice can pick up from there.
 */
export async function sayKokoro(pieces: string[], stop: AbortSignal, onStart: () => void): Promise<{ said: number; why?: string }> {
  let said = 0;
  try {
    for (; said < pieces.length && !stop.aborted; said++) {
      const url = await within(loadKokoro(pieces[said]), said ? NEXT_MS : FIRST_MS, "it took too long");
      if (stop.aborted) break;
      // The next piece loads while this one plays, so there's no gap.
      if (pieces[said + 1]) loadKokoro(pieces[said + 1]).catch(() => {});
      await play(url, stop, said ? () => {} : onStart);
    }
    return { said };
  } catch (e) {
    restUntil = Date.now() + REST_MS;
    return { said, why: (e as Error).message };
  }
}
