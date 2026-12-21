/** A recipe id from a URL segment, or null when it isn't one. */
export function parseRecipeId(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
