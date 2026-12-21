import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Importing a recipe means fetching whatever address someone pastes, from a
 * server that can see places a browser can't: this machine's own services, the
 * cloud metadata endpoint, the home network. So every fetch here only goes to
 * public addresses — checked on the first hop and on every redirect — and gives
 * up on slow or enormous responses.
 */

const FETCH_TIMEOUT_MS = 15_000;
export const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export class PrivateAddressError extends Error {
  constructor() {
    super("That link doesn't point at a public website, so it can't be imported.");
    this.name = "PrivateAddressError";
  }
}

/** The 16 bytes of an IPv6 address, or null when it isn't one. */
function ipv6Bytes(address: string): number[] | null {
  let text = address.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (isIP(text) !== 6) return null;

  // An embedded dotted tail ("::ffff:127.0.0.1") is two more groups.
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted[2].split(".").map(Number);
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const [head, tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = text.includes("::") ? 8 - left.length - right.length : 0;
  const groups = [...left, ...Array<string>(Math.max(0, fill)).fill("0"), ...right];
  if (groups.length !== 8) return null;
  return groups.flatMap((g) => {
    const n = parseInt(g, 16);
    return [n >> 8, n & 255];
  });
}

function privateIPv4(a: number, b: number): boolean {
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, incl. cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224 // multicast and reserved
  );
}

/** True for a hostname or IP that only this machine or its network can reach. */
export function isPrivateHost(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");

  if (isIP(name) === 4) {
    const [a, b] = name.split(".").map(Number);
    return privateIPv4(a, b);
  }

  const bytes = ipv6Bytes(name);
  if (bytes) {
    if (bytes.every((x) => x === 0)) return true; // ::
    if (bytes.slice(0, 15).every((x) => x === 0) && bytes[15] === 1) return true; // ::1
    if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10
    // IPv4 smuggled inside IPv6 (::ffff:a.b.c.d).
    if (bytes.slice(0, 10).every((x) => x === 0) && bytes[10] === 255 && bytes[11] === 255) {
      return privateIPv4(bytes[12], bytes[13]);
    }
    return false;
  }

  return (
    name === "localhost" ||
    name.endsWith(".localhost") ||
    name.endsWith(".local") ||
    name.endsWith(".internal") ||
    name.endsWith(".lan") ||
    !name.includes(".")
  );
}

/** Throws unless the URL is http(s) and every address its host resolves to is public. */
export async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https URLs can be imported.");
  }
  if (isPrivateHost(url.hostname)) throw new PrivateAddressError();

  // A public-looking name can still point at a private address.
  if (!isIP(url.hostname.replace(/^\[|\]$/g, ""))) {
    const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
    if (addresses.some((a) => isPrivateHost(a.address))) throw new PrivateAddressError();
  }
}

/**
 * GET with the checks above on every hop and an overall timeout, which also
 * covers reading the body.
 */
export async function fetchPublic(url: string, headers: HeadersInit): Promise<Response> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let current = new URL(url);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current);
    let response: Response;
    try {
      response = await fetch(current, { headers, redirect: "manual", signal });
    } catch (error) {
      if (signal.aborted) throw new Error("That site took too long to answer.");
      throw error;
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => {});
      current = new URL(location, current);
      continue;
    }
    return response;
  }
  throw new Error("That link redirects too many times.");
}

/** Reads a response body as text, refusing anything over maxBytes. */
export async function readCapped(response: Response, maxBytes: number = MAX_PAGE_BYTES): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new Error("That page is too large to import.");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("That page is too large to import.");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
