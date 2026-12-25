import { NextResponse } from "next/server";
import { z } from "zod";
import { sayAloud } from "@/lib/voice/say-aloud";

export const runtime = "nodejs";
export const maxDuration = 15;

/**
 * Which Kokoro voice reads the replies. Others to try: af_bella, am_michael, bf_emma (British).
 * KOKORO_VOICE in the server's settings changes it without touching the code.
 */
const VOICE = "af_heart";
const voice = () => (/^[a-z]{2}_[a-z]+$/.test(process.env.KOKORO_VOICE ?? "") ? process.env.KOKORO_VOICE! : VOICE);

/** The page sends long replies in pieces of about 220 characters; one long sentence can run over. */
const Speak = z.object({ text: z.string().trim().min(1).max(1200) });

/** Whether there's a voice to ask for, so the page doesn't try (and wait) without one. */
export function GET(request: Request) {
  void request.headers;
  return NextResponse.json({ on: !!process.env.OPENROUTER_API_KEY }, { headers: { "cache-control": "no-store" } });
}

/** One piece of a reply, read by Kokoro (an open voice, hosted through OpenRouter). The key never leaves the server. */
export async function POST(request: Request) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return NextResponse.json({ error: "Not set up." }, { status: 503 });
  const parsed = Speak.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  try {
    const res = await fetch("https://openrouter.ai/api/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      // The page was closed, or this has taken far longer than it waits.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
      body: JSON.stringify({ model: "hexgrad/kokoro-82m", input: sayAloud(parsed.data.text), voice: voice(), response_format: "mp3" }),
    });
    if (!res.ok || !res.body || !res.headers.get("content-type")?.startsWith("audio/")) {
      console.error("cook/speak: no audio", res.status, (await res.text().catch(() => "")).slice(0, 300));
      // A bad key or no credit left won't fix itself during this cook; anything else might.
      const lasting = [401, 402, 403].includes(res.status);
      return NextResponse.json({ error: "No voice." }, { status: lasting ? 503 : 502 });
    }
    return new Response(res.body, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
  } catch (error) {
    if (!request.signal.aborted) console.error("cook/speak: request failed", error);
    return NextResponse.json({ error: "No voice." }, { status: 502 });
  }
}
