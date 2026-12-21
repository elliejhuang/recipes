/** Where to go after unlocking: a path on this site, or "/". */
export function safeNextPath(raw: string | null | undefined): string {
  const target = raw || "/";
  return target.startsWith("/") ? target : "/";
}

/** The ?next= query the lock screen is sent to. */
export function unlockSearch(pathname: string, _search: string): string {
  return pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
}

export function passcodeMatches(entered: string, expected: string): boolean {
  return entered === expected;
}
