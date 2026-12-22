import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Where to go after unlocking: a path on this site, or "/". A bare
 * startsWith("/") let "//evil.com" and "/\evil.com" through, which browsers
 * read as another host.
 */
export function safeNextPath(raw: string | null | undefined): string {
  const target = raw || "/";
  if (!target.startsWith("/") || target.startsWith("//")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(target)) return "/";
  return target;
}

/** The ?next= query the lock screen is sent to — path and query string both. */
export function unlockSearch(pathname: string, search: string): string {
  const here = pathname + search;
  return here === "/" ? "" : `?next=${encodeURIComponent(here)}`;
}

/** Compared by hash so length and the first wrong character don't leak. */
export function passcodeMatches(entered: string, expected: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(entered), digest(expected));
}
