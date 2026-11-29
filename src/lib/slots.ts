/**
 * A recipe is a formula: named slots, each holding one or more options, one of
 * them selected. Stored flat — an ingredient row carries its slot name and
 * whether it's the chosen option — and grouped here, in the order the slots
 * first appear.
 */

export type SlotOption = { line: string; selected: boolean };
export type DraftSlot = { name: string; options: SlotOption[] };

type Row = { slot: string | null; name: string | null; raw: string; selected: boolean };

/** Rows (already in position order) → slots, each with exactly one selected option. */
export function groupSlots<T extends Row>(rows: T[]): { name: string; options: T[] }[] {
  const slots: { name: string; options: T[] }[] = [];
  const byName = new Map<string, { name: string; options: T[] }>();
  for (const row of rows) {
    const name = row.slot?.trim() || row.name || row.raw;
    const key = name.toLowerCase();
    let slot = byName.get(key);
    if (!slot) {
      slot = { name, options: [] };
      byName.set(key, slot);
      slots.push(slot);
    }
    slot.options.push(row);
  }
  return slots;
}

/** Drop empties and make sure every slot has exactly one selected option. */
export function normalizeSlots(slots: DraftSlot[]): DraftSlot[] {
  return slots
    .map((slot) => {
      const options = slot.options
        .map((o) => ({ line: o.line.trim(), selected: o.selected }))
        .filter((o) => o.line);
      const chosen = Math.max(0, options.findIndex((o) => o.selected));
      return {
        name: slot.name.trim(),
        options: options.map((o, i) => ({ ...o, selected: i === chosen })),
      };
    })
    .filter((slot) => slot.options.length);
}

/** One line per slot, the way imports and the plain form hand them over. */
export function slotsFromLines(lines: string[], nameOf: (line: string) => string): DraftSlot[] {
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ name: nameOf(line), options: [{ line, selected: true }] }));
}

export function selectedLines(slots: DraftSlot[]): string[] {
  return slots.flatMap((s) => s.options.filter((o) => o.selected).map((o) => o.line));
}
