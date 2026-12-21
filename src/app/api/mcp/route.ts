import { createHash, timingSafeEqual } from "node:crypto";
import { handleMessage, type RpcMessage } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Remote MCP endpoint (Streamable HTTP) for adding Recipe Box to Claude as a
 * custom connector.
 *
 * Claude's connector form has no field for an Authorization header, so the
 * secret travels in the URL: `/api/mcp?token=<MCP_TOKEN>`. `Authorization:
 * Bearer <MCP_TOKEN>` is accepted too, for clients that can send it. This
 * route sits outside the app's passcode gate (see src/proxy.ts) and does its
 * own check; with MCP_TOKEN unset, or shorter than 24 characters, it refuses
 * everything rather than running open.
 */
const digest = (value: string) => createHash("sha256").update(value).digest();

function authorized(request: Request): boolean {
  const secret = process.env.MCP_TOKEN;
  if (!secret || secret.length < 24) return false;
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const given = bearer ?? new URL(request.url).searchParams.get("token") ?? "";
  return timingSafeEqual(digest(given), digest(secret));
}

const rejected = () => new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!authorized(request)) return rejected();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const batch = Array.isArray(body);
  const messages = (Array.isArray(body) ? body : [body]) as RpcMessage[];
  const replies = (await Promise.all(messages.map(handleMessage))).filter((r) => r !== null);
  // Only notifications or responses came in: acknowledge with no body.
  if (replies.length === 0) return new Response(null, { status: 202 });
  return Response.json(batch ? replies : replies[0], { headers: { "Cache-Control": "no-store" } });
}

// No server-initiated stream and no sessions: say so, as the spec allows.
export async function GET(request: Request) {
  return authorized(request) ? new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } }) : rejected();
}

export async function DELETE(request: Request) {
  return authorized(request) ? new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } }) : rejected();
}
