import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { listMembers, lists, planMeals } from "@/db/schema";
import { getCurrentWeek, ROTATION_LIST } from "./server";

const DAY = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
const WEEK = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const n = (v: number | null) => Math.round(v ?? 0);

/** Read-only: plain-text summary of the newest imported week, or null when none. */
export async function buildWeekNotes(): Promise<string | null> {
  const week = await getCurrentWeek();
  if (!week) return null;
  const rows = await db
    .select()
    .from(planMeals)
    .where(eq(planMeals.weekId, week.id))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));
  const rotation = await db
    .select({ recipeId: listMembers.recipeId })
    .from(listMembers)
    .innerJoin(lists, and(eq(listMembers.listId, lists.id), eq(lists.name, ROTATION_LIST)));
  const rotIds = new Set(rotation.map((r) => r.recipeId));
  const byId = new Map(rows.map((r) => [r.id, r]));

  const lines = [`Last week's notes (week of ${WEEK(week.weekOf)})`, ""];
  const saved: string[] = [];
  for (const m of rows) {
    if (m.status === "queued" || m.status === "alternate") continue;
    const label = `${DAY(m.date)} ${m.period}`;
    if (m.status === "done") {
      const bits = [`made${m.rating ? `, ${m.rating}/5` : ""}`];
      if (m.note) bits.push(`"${m.note.replace(/\s+/g, " ").trim()}"`);
      lines.push(`${label}: ${m.title} — ${bits.join(" — ")}`);
    } else if (m.status === "skipped") {
      lines.push(`${label}: ${m.title} — skipped`);
    } else if (m.status === "swapped") {
      const to = m.swappedTo ? byId.get(m.swappedTo)?.title : null;
      lines.push(`${label}: ${m.title} — swapped${to ? ` for ${to}` : ""}`);
    }
    if (rotIds.has(m.recipeId) && m.status === "done" && !saved.includes(m.title)) saved.push(m.title);
  }
  if (lines.length === 2) lines.push("Nothing logged yet.");

  const t = { calories: week.targets.calories ?? "?", protein_g: week.targets.protein_g ?? "?", fat_g: week.targets.fat_g ?? "?", fiber_g: week.targets.fiber_g ?? "?" };
  const days = [...new Set(rows.filter((r) => r.status === "done").map((r) => r.date))];
  if (days.length) {
    lines.push("", "Eaten vs target per day (cal / protein / fat / fiber):");
    for (const d of days) {
      const s = rows.filter((r) => r.date === d && r.status === "done");
      const sum = (k: "calories" | "proteinG" | "fatG" | "fiberG") => s.reduce((a, r) => a + (r[k] ?? 0), 0);
      lines.push(`${DAY(d)}: ${n(sum("calories"))}/${t.calories} · ${n(sum("proteinG"))}/${t.protein_g}g · ${n(sum("fatG"))}/${t.fat_g}g · ${n(sum("fiberG"))}/${t.fiber_g}g`);
    }
  }
  lines.push("", `Saved to Rotation: ${saved.length ? saved.join(", ") : "none"}`);
  return lines.join("\n");
}
