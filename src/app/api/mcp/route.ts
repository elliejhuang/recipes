import { connectorAllowed } from "@/lib/mcp/auth";
import { handleBatch, handleMessage, type RpcMessage } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Where Claude reaches the app as a custom connector (MCP, Streamable HTTP).
 * It sits outside the passcode gate (see src/proxy.ts) and checks its own key;
 * with no MCP_TOKEN set it refuses everything.
 */
const authorized = (request: Request) => connectorAllowed(request, process.env.MCP_TOKEN);

const rejected = () => new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!authorized(request)) return rejected();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const reply = Array.isArray(body) ? await handleBatch(body as RpcMessage[]) : await handleMessage(body as RpcMessage);
  // Only notifications or responses came in: acknowledge with no body.
  if (reply === null || (Array.isArray(reply) && reply.length === 0)) return new Response(null, { status: 202 });
  return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
}

// No server-initiated stream and no sessions: say so, as the spec allows.
export async function GET(request: Request) {
  return authorized(request) ? new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } }) : rejected();
}

export async function DELETE(request: Request) {
  return authorized(request) ? new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } }) : rejected();
}
