/**
 * Synthesised sound for the dish wheel: a soft woody click per detent and a
 * two-note chime when it lands. Web Audio only, no files. Every entry point is
 * safe to call anywhere: it does nothing on the server, without AudioContext,
 * or while the tab is hidden.
 */

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let lastClick = 0;

function audio(): AudioContext | null {
  try {
    if (typeof window === "undefined" || document.visibilityState !== "visible") return null;
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    return ctx;
  } catch {
    return null;
  }
}

/** Call from pointerdown on the wheel: browsers only allow audio after a gesture. */
export function primeWheelSound() {
  try {
    const c = audio();
    if (c && c.state === "suspended") void c.resume().catch(() => {});
  } catch {}
}

/** One detent. `speed` is the dial's speed in deg/s; faster spins click a touch higher. */
export function wheelClick(speed = 0) {
  try {
    const c = audio();
    if (!c || c.state !== "running") return;
    const t = c.currentTime;
    const stamp = performance.now();
    if (stamp - lastClick < 28) return;
    lastClick = stamp;

    if (!noise) {
      noise = c.createBuffer(1, Math.floor(c.sampleRate * 0.04), c.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource();
    src.buffer = noise;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 3;
    band.frequency.value = 2200 + Math.min(1, Math.abs(speed) / 900) * 1100;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.15, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    src.connect(band).connect(gain).connect(c.destination);
    src.start(t);
    src.stop(t + 0.04);
  } catch {}
}

/** A gentle two-note chime for when the wheel comes to rest on a dish. */
export function wheelLand() {
  try {
    const c = audio();
    if (!c || c.state !== "running") return;
    [880, 1320].forEach((freq, i) => {
      const t = c.currentTime + i * 0.06;
      const osc = c.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const gain = c.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  } catch {}
}
