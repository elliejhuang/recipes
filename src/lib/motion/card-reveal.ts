/**
 * Ellie, Dec 26: "the card color expanding to fill the background". Opening a meal to cook it grows the card's own colour
 * until it is the cooking screen; closing shrinks it back into that card, which is where she left it.
 *
 * It lives outside React, on <body>, because the page underneath changes halfway through. It starts on the tap, so the
 * wait for the next page is spent inside the movement instead of on a loading screen.
 */
import { EASE_SHEET, wantsLessMotion } from "./curves";

/** Colour and title move together, on one curve, so the title never leaves its card. */
const GROW_MS = 340;
/** The growing colour has reached the edges. */
const HIDDEN_MS = 200;
const SHRINK_MS = 340;
const FADE_MS = 160;
const CORNER = 24; // px, the card's radius
/** The next page never came, or isn't one of ours: stop covering it. */
const GIVE_UP_MS = 4000;

type Rect = Pick<DOMRect, "left" | "top" | "width" | "height">;
/** Which card the cooking screen was opened from, and how far down the screen it stood. */
let left: { mealId: number; top: number } | null = null;
let cover: { el: HTMLElement; arrive(): void } | null = null;
let homeward: { mealId: number; covered: Promise<unknown> } | null = null;

/** A card-shaped piece of colour stretched until its rounded corners are past the edges of the screen. */
const filling = ({ left, top, width, height }: Rect) => {
  const sx = window.innerWidth / Math.max(1, width - 2 * CORNER);
  const sy = window.innerHeight / Math.max(1, height - 2 * CORNER);
  return `translate(${-left - CORNER * sx}px, ${-top - CORNER * sy}px) scale(${sx}, ${sy})`;
};

const place = (el: HTMLElement, { left, top, width, height }: Rect) =>
  Object.assign(el.style, { position: "absolute", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, transformOrigin: "0 0" });

function patch(color: string, at: Rect) {
  const el = document.createElement("div");
  place(el, at);
  Object.assign(el.style, { backgroundColor: color, borderRadius: `${CORNER}px`, willChange: "transform" });
  return el;
}

function drop() {
  cover?.el.remove();
  cover = null;
}

/** Covers the screen while the page changes. It takes the taps meant for the page that's leaving. */
function lay(name: string) {
  drop();
  const el = document.createElement("div");
  el.dataset.cardReveal = name;
  el.setAttribute("aria-hidden", "true");
  el.inert = true;
  Object.assign(el.style, { position: "fixed", inset: "0", zIndex: "70", overflow: "hidden" });
  document.body.append(el);
  let arrive = () => {};
  const arrived = new Promise<void>((done) => {
    arrive = done;
    setTimeout(done, GIVE_UP_MS);
  });
  cover = { el, arrive };
  return { el, arrived };
}

/** Fades out whatever is covering, unless something newer has taken its place. */
async function lift(el: HTMLElement) {
  el.style.pointerEvents = "none";
  await el.animate({ opacity: 0 }, { duration: FADE_MS, easing: "ease-out", fill: "forwards" }).finished.catch(() => {});
  if (cover?.el === el) drop();
}

/** A still copy of part of the card. Nothing in it can be mistaken for the real thing by a screen reader or a script. */
function copyOf(node: HTMLElement) {
  const copy = node.cloneNode(true) as HTMLElement;
  for (const n of [copy, ...copy.querySelectorAll<HTMLElement>("*")])
    for (const a of [...n.attributes]) if (/^(id|role|href|data-|aria-)/.test(a.name)) n.removeAttribute(a.name);
  return copy;
}

/**
 * The meal's name goes from its place on the card to its place at the top of the cooking screen. The lines can break
 * differently there. The words up to the first that changes lines travel; the rest leave with the card and appear in place,
 * so no word crosses another. `twin` is the title in the card's copy, and keeps only those.
 */
function travellingTitle(title: HTMLElement, twin: HTMLElement | undefined) {
  const text = [...title.childNodes].find((n): n is Text => n instanceof Text);
  if (!text) return null;
  const px = parseFloat(getComputedStyle(title).fontSize);
  const el = document.createElement("div");
  // The heading in cook-screen.tsx: a column at most 448px wide with 24px sides, 20px under the clock, clear of the close button.
  el.className = "text-ink text-[20px] font-semibold leading-7 tracking-[-0.01em] [overflow-wrap:anywhere]";
  const column = Math.min(448, window.innerWidth);
  Object.assign(el.style, { position: "absolute", left: `${(window.innerWidth - column) / 2 + 24}px`, top: "calc(20px + env(safe-area-inset-top))", width: `${column - 88}px` });
  const words = [...text.data.matchAll(/\S+/g)].map((m) => {
    const range = document.createRange();
    range.setStart(text, m.index);
    range.setEnd(text, m.index + m[0].length);
    const word = document.createElement("span");
    word.textContent = m[0];
    Object.assign(word.style, { display: "inline-block", transformOrigin: "0 50%" });
    el.append(word, " ");
    return { word, from: range.getBoundingClientRect() };
  });
  return {
    el,
    go() {
      const places = words.map(({ word, from }) => ({ word, from, to: word.getBoundingClientRect() }));
      const lineOf = (r: DOMRect, first: DOMRect) => Math.round((r.top - first.top) / first.height);
      const [first] = places;
      const changed = places.findIndex(({ from, to }) => lineOf(from, first.from) !== lineOf(to, first.to));
      const travel = changed < 0 ? places.length : changed;
      const stays = twin && [...twin.childNodes].find((n): n is Text => n instanceof Text);
      stays?.replaceWith(
        ...words.flatMap(({ word }, i) => {
          const same = document.createElement("span");
          same.textContent = word.textContent;
          if (i < travel) same.style.visibility = "hidden";
          return [same, " "];
        }),
      );
      const timing = { duration: GROW_MS, easing: EASE_SHEET, fill: "both" } as const;
      places.forEach(({ word, from, to }, i) => {
        // The heading stops at two lines.
        if (to.top - first.to.top >= 50) word.style.visibility = "hidden";
        const start = `translate(${from.left - to.left}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${px / 20})`;
        if (i < travel) word.animate({ transform: [start, "none"] }, timing);
        else word.animate({ opacity: [0, 1] }, { ...timing, delay: 100, duration: GROW_MS - 100 });
      });
    },
  };
}

/**
 * The tap that opens the cooking screen. `card` is the coloured part of the meal's card. Resolves once the colour hides the
 * page: changing pages before that would swap Plan for its loading screen around the growing card.
 */
export function growFromCard(mealId: number, card: HTMLElement): Promise<unknown> {
  const at = card.getBoundingClientRect();
  left = { mealId, top: at.top };
  homeward = null;
  const { el, arrived } = lay("open");
  const color = getComputedStyle(card).backgroundColor;

  if (wantsLessMotion()) {
    el.style.backgroundColor = color;
    const faded = el.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: "ease-out" }).finished;
    void Promise.all([faded, arrived]).then(() => lift(el), () => {});
    return faded.catch(() => {});
  }

  const fill = patch(color, at);
  const words = document.createElement("div");
  place(words, at);
  const inside = copyOf(card);
  const title = card.querySelector<HTMLElement>("[data-meal-title]");
  // Found by its place, since a copy keeps no names.
  const twin = title ? ([...inside.querySelectorAll<HTMLElement>("*")][[...card.querySelectorAll("*")].indexOf(title)] ?? undefined) : undefined;
  const name = title && travellingTitle(title, twin);
  inside.style.transform = "none";
  inside.style.backgroundColor = "transparent";
  words.append(inside);
  el.append(fill, words);
  if (name) {
    el.append(name.el);
    name.go();
  }
  fill.animate({ transform: ["none", filling(at)] }, { duration: GROW_MS, easing: EASE_SHEET, fill: "forwards" });
  const grown = el.animate({ opacity: [1, 1] }, { duration: GROW_MS }).finished;
  const hidden = el.animate({ opacity: [1, 1] }, { duration: HIDDEN_MS }).finished;
  words.animate({ opacity: [1, 0] }, { duration: 140, easing: "ease-out", fill: "forwards" });
  void Promise.all([grown, arrived]).then(() => lift(el), () => {});
  return hidden.catch(() => {});
}

/** The cooking screen is on the page, so the colour can hand over to it. */
export const cookScreenShown = () => {
  if (cover?.el.dataset.cardReveal === "open") cover.arrive();
};

/** The tap that closes the cooking screen: its colour stays up until Plan is there to shrink onto. Resolves once it hides the page. */
export function leaveForCard(mealId: number, color: string): Promise<unknown> {
  const { el, arrived } = lay("close");
  el.style.backgroundColor = color;
  // Card colours are CSS variables: keep the colour itself, as growFromCard does.
  el.style.backgroundColor = getComputedStyle(el).backgroundColor;
  const covered = el.animate({ opacity: [0, 1] }, { duration: 120, easing: "ease-out" }).finished.catch(() => {});
  const going = { mealId, covered };
  homeward = going;
  void arrived.then(() => {
    // Never collected: it closed to another page, or Plan didn't come.
    if (homeward !== going) return;
    homeward = null;
    void lift(el);
  });
  return covered;
}

/** The card Plan should have open as it appears, because she's coming back to it. */
export const returningTo = () => (homeward && left?.mealId === homeward.mealId ? homeward.mealId : null);

/** Plan is on the page: put the card back where it was on the screen and shrink the colour onto it. */
export function shrinkToCard(find: (mealId: number) => HTMLElement | null) {
  if (!homeward || !cover) return;
  const { mealId, covered } = homeward;
  const { el } = cover;
  homeward = null;
  const card = find(mealId);
  const top = left?.mealId === mealId ? left.top : null;
  left = null;
  const putBack = () => {
    if (card && top !== null) window.scrollBy({ top: card.getBoundingClientRect().top - top, behavior: "instant" });
  };
  putBack();

  void covered.then(async () => {
    // Laid out and painted once first, so the page doesn't do its heavy first frame in the middle of the movement.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (cover?.el !== el) return;
    // Again, now that every card has measured its own height.
    putBack();
    const at = card?.isConnected ? card.getBoundingClientRect() : null;
    if (!at || wantsLessMotion() || at.bottom <= 0 || at.top >= window.innerHeight) return lift(el);
    el.style.pointerEvents = "none";
    const fill = patch(el.style.backgroundColor, at);
    el.style.backgroundColor = "transparent";
    el.append(fill);
    const timing = { duration: SHRINK_MS, fill: "forwards" } as const;
    fill.animate({ opacity: [1, 1, 0], offset: [0, 0.45, 1] }, timing);
    await fill.animate({ transform: [filling(at), "none"] }, { ...timing, easing: EASE_SHEET }).finished.catch(() => {});
    if (cover?.el === el) drop();
  });
}
