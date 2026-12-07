/**
 * A recipe is a list of ingredients, and any of them can carry swaps: other
 * things that could go in its place, any number of them chosen (rice and
 * quinoa both, or no topping). Underneath, each ingredient is a slot and its
 * swaps are the slot's other options. The slot's name never shows; it's only
 * how rows find their group, so it's whatever the first ingredient was. Stored flat — an ingredient row carries its slot name and
 * whether it's chosen — and grouped here, in the order the slots first appear.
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
  const slots = lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ name: nameOf(line), options: [{ line, selected: true }] }));
  return withUniqueNames(slots, nameOf);
}

/**
 * Slots are told apart by name, so two that share one ("1 tbsp olive oil" for
 * the pan, "2 tbsp olive oil" for the dressing) would read back as one
 * ingredient with a swap. A repeat gets a number — "olive oil (2)". A slot with no name is named
 * after its first option.
 */
export function withUniqueNames(slots: DraftSlot[], nameOf: (line: string) => string): DraftSlot[] {
  const taken = new Set<string>();
  return slots.map((slot) => {
    const base = slot.name.trim() || nameOf(slot.options[0]?.line ?? "") || "Ingredient";
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    return { ...slot, name };
  });
}

export function selectedLines(slots: DraftSlot[]): string[] {
  return slots.flatMap((s) => s.options.filter((o) => o.selected).map((o) => o.line));
}
