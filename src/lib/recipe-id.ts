/**
 * A recipe id from a URL segment, or null when it isn't one. `Number()` alone
 * accepts "1.5", "1e0" and "0x10" and lets "99999999999" through to Postgres,
 * which answers with a 500 instead of the 404 a bad address deserves.
 */
export function parseRecipeId(raw: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= 2147483647 ? n : null; // Postgres integer ceiling
}
