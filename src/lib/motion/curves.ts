/** The app's motion in one place: a fast start and a soft landing, and nothing over 400 ms. */
export const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
/** The iOS sheet curve, for anything that crosses most of the screen. */
export const EASE_SHEET = "cubic-bezier(0.32, 0.72, 0, 1)";

export const wantsLessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
