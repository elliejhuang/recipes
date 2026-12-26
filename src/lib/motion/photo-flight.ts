/**
 * A recipe's photo is one plate, wherever it's shown: opening a recipe carries it from where it was tapped into the sheet,
 * and closing carries it back.
 */
import { wantsLessMotion } from "./curves";

let landing: (() => void) | null = null;

/** `to` is where the photo ends up, if that isn't where the element is now (its sheet is still sliding). */
export function flyPhoto(from: HTMLElement | null, to: HTMLElement | null, { ms, easing, at }: { ms: number; easing: string; at?: DOMRect }) {
  landing?.();
  const img = from?.querySelector("img") ?? to?.querySelector("img");
  if (!from || !to || !img?.complete || !img.naturalWidth || wantsLessMotion()) return;
  const a = from.getBoundingClientRect();
  const b = at ?? to.getBoundingClientRect();
  if (!a.width || !b.width) return;

  // Drawn at the larger of the two sizes and scaled down, so it's sharp at both ends.
  const size = Math.max(a.width, b.width);
  const plate = document.createElement("div");
  plate.dataset.photoFlight = "";
  plate.setAttribute("aria-hidden", "true");
  Object.assign(plate.style, {
    position: "fixed", left: "0", top: "0", width: `${size}px`, height: `${size}px`, zIndex: "60", overflow: "hidden",
    borderRadius: "999px", transformOrigin: "0 0", pointerEvents: "none", willChange: "transform",
  });
  const copy = img.cloneNode() as HTMLImageElement;
  copy.removeAttribute("srcset");
  copy.removeAttribute("loading");
  copy.src = img.currentSrc || img.src;
  Object.assign(copy.style, { position: "absolute", inset: "0", width: "100%", height: "100%", maxWidth: "none", objectFit: "cover" });
  plate.append(copy);
  document.body.append(plate);

  const hidden = [from, to];
  for (const el of hidden) el.style.visibility = "hidden";
  const where = (r: DOMRect) => `translate(${r.left}px, ${r.top}px) scale(${r.width / size})`;
  const flight = plate.animate({ transform: [where(a), where(b)] }, { duration: ms, easing, fill: "forwards" });
  const land = () => {
    if (landing === land) landing = null;
    for (const el of hidden) el.style.visibility = "";
    plate.remove();
    flight.cancel();
  };
  landing = land;
  flight.finished.then(land, () => {});
}

/** The sheet has been caught mid-flight: the photo is simply where it belongs. */
export const landPhoto = () => landing?.();
