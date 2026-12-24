/**
 * The timer's ring. Safari only lets sound out of a context that was woken inside a tap, so any orb tap primes it, then
 * lets it sleep so it never competes with the microphone.
 */
let ctx: AudioContext | null = null;

const context = () => (ctx ??= typeof AudioContext === "undefined" ? null : new AudioContext());

export function primeChime() {
  // The iPhone app lets sound play without a tap, and waking web audio here would compete with its microphone and voice.
  if ((window as { __myTableNative?: unknown }).__myTableNative) return;
  // Already made, maybe outside a tap (a restored timer): this tap is what lets it be heard.
  if (ctx) return void ctx.resume?.().catch(() => {});
  try {
    const c = context();
    void c?.resume?.().then(() => c.suspend?.()).catch(() => {});
  } catch {
    /* No sound here: "Time's up" still shows. */
  }
}

/** Three rising pairs, about a second and a half. */
export function ring() {
  try {
    const c = context();
    if (!c) return;
    void c.resume?.().catch(() => {});
    for (let i = 0; i < 6; i++) {
      const at = c.currentTime + 0.05 + Math.floor(i / 2) * 0.5 + (i % 2) * 0.16;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = i % 2 ? 1174.7 : 880;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.35, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(at);
      osc.stop(at + 0.34);
    }
  } catch {
    /* Same. */
  }
}
