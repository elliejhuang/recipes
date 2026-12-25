import { passcodeMatches } from "@/lib/passcode";

/**
 * Who may use the Claude connector. Claude's form has no field for a header, so
 * the key travels in the address (?token=); a Bearer header works too. With no
 * key set, or one under 24 characters, everyone is refused.
 */
export function connectorAllowed(request: Request, key: string | undefined): boolean {
  if (!key || key.length < 24) return false;
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  return passcodeMatches(bearer ?? new URL(request.url).searchParams.get("token") ?? "", key);
}
