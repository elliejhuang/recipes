/** How far back counts as "how fast the finger was going when it let go". */
const WINDOW_MS = 100;

/** Release speed from the last moments of a drag, so resting first doesn't dull a flick and holding still isn't one. */
export function createFlick() {
  let samples: { at: number; t: number }[] = [];
  return {
    add(at: number, t: number) {
      samples.push({ at, t });
      if (samples.length > 24) samples.shift();
    },
    /** Pixels per ms, positive downwards or to the right. */
    speed(t: number) {
      const recent = samples.filter((s) => t - s.t < WINDOW_MS);
      // A busy phone may report only one position in that time: measure it from the one just before.
      const before = samples[samples.length - recent.length - 1];
      if (recent.length === 1 && before && t - before.t < 2.5 * WINDOW_MS) recent.unshift(before);
      const [a, b] = [recent[0], recent[recent.length - 1]];
      return recent.length > 1 && b.t > a.t ? (b.at - a.at) / (b.t - a.t) : 0;
    },
    clear() {
      samples = [];
    },
  };
}
