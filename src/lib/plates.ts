/** The decorated plates, in the order a recipe is dealt one. Drawn in components/plate.tsx. New ones go last, and none moves, or recipes would change plates. */
export const PLATES = ["vine", "scallops", "seeds", "checks", "cherries", "slices", "waves", "daisies", "petals"] as const;
export type PlateName = (typeof PLATES)[number];

export const PLATE_LABEL: Record<PlateName, string> = {
  vine: "Leafy vine",
  scallops: "Scallops",
  seeds: "Fig seeds",
  checks: "Purple checks",
  cherries: "Cherries",
  slices: "Fig slices",
  waves: "Waves",
  daisies: "Daisies",
  petals: "Petals",
};

export const isPlate = (name: unknown): name is PlateName => PLATES.includes(name as PlateName);

/** The plate picked for a recipe, or else the one it's dealt, which stays the same whatever is added or removed around it. */
export const plateFor = (recipe: { id: number; plate?: string | null }): PlateName => (isPlate(recipe.plate) ? recipe.plate : PLATES[recipe.id % PLATES.length]);
