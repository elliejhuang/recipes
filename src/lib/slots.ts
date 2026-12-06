/**
 * A recipe is a formula: named slots, each holding one or more options, any
 * number of them selected (rice and quinoa both, or no topping). Stored
 * flat — an ingredient row carries its slot name and whether it's chosen —
 * and grouped here, in the order the slots first appear.
 */

export type SlotOption = { line: string; selected: boolean };
export type DraftSlot = { name: string; options: SlotOption[] };

type Row = { slot: string | null; name: string | null; raw: string; selected: boolean };

/** Rows (already in position order) → slots. */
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

/** Drop empty options, and slots left with none. */
export function normalizeSlots(slots: DraftSlot[]): DraftSlot[] {
  return slots
    .map((slot) => {
      const options = slot.options
        .map((o) => ({ line: o.line.trim(), selected: o.selected }))
        .filter((o) => o.line);
      return { name: slot.name.trim(), options };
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
