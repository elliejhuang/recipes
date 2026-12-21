"use server";

import { buildWeekNotes } from "./notes";

export async function weekNotesAction(): Promise<string | null> {
  return buildWeekNotes();
}
