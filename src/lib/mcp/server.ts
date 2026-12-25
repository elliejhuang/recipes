/**
 * A small MCP server: Streamable HTTP transport, stateless, JSON responses.
 *
 * Claude's custom connector only needs `initialize`, `tools/list` and
 * `tools/call` over POST, and a stateless server suits Vercel (no session to
 * lose between invocations), so this speaks that much of the protocol directly
 * rather than pulling in an SDK. The tools themselves are in ./tools.ts.
 */
import { TOOLS, callTool } from "./tools";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type RpcId = string | number | null;
export type RpcMessage = { jsonrpc?: string; id?: RpcId; method?: string; params?: Record<string, unknown> };
export type RpcResponse =
  | { jsonrpc: "2.0"; id: RpcId; result: unknown }
  | { jsonrpc: "2.0"; id: RpcId; error: { code: number; message: string } };

const failure = (id: RpcId, code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

/** Answers one JSON-RPC message; null for notifications and responses, which get no reply. */
export async function handleMessage(msg: RpcMessage): Promise<RpcResponse | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return failure(null, -32600, "Not a JSON-RPC 2.0 message");
  // No method means a response to something we sent; we never send requests.
  if (typeof msg.method !== "string") return null;
  if (msg.id === undefined || msg.id === null) return null; // notification
  const id = msg.id;
  const params = msg.params ?? {};

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[1],
          capabilities: { tools: {} },
          serverInfo: { name: "recipe-box", version: "1.0.0" },
          instructions:
            "The user's meal-planning app. Before planning a week, call get_my_week. When the plan is ready, save it with save_week_plan.",
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) return failure(id, -32602, `Unknown tool${typeof name === "string" ? `: ${name}` : ""}`);
      return { jsonrpc: "2.0", id, result: await callTool(name, params.arguments) };
    }
    default:
      return failure(id, -32601, `Method not found: ${msg.method}`);
  }
}

/** Several messages in one request, answered in order, so a read after a save sees what was saved. */
export async function handleBatch(messages: RpcMessage[]): Promise<RpcResponse | RpcResponse[]> {
  if (messages.length === 0) return failure(null, -32600, "Empty batch");
  const replies: RpcResponse[] = [];
  for (const m of messages) {
    const reply = await handleMessage(m);
    if (reply) replies.push(reply);
  }
  return replies;
}
