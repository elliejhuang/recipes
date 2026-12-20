import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

/**
 * Supabase pauses a free project after about a week with no traffic, and a
 * paused project answers the pooler with "tenant not found" until someone
 * restores it by hand. Vercel Cron calls this once a day (vercel.json), and a
 * real query is enough activity to keep the project awake.
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set,
 * so with it set, nobody else can make this route touch the database.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, at: new Date().toISOString() });
  } catch (error) {
    // A failure here usually means the project is already paused: restore it
    // in the Supabase dashboard, and the daily ping keeps it up from then on.
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ ok: false, error: message }, { status: 503 });
  }
}
