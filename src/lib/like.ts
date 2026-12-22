/** Makes a search term literal inside a LIKE pattern: % and _ aren't wildcards. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}
