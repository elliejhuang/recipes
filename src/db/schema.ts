import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  index,
  primaryKey,
  date,
  jsonb,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import type { PlanInputs } from "@/lib/plan/inputs";

export const recipes = pgTable(
  "recipes",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    sourceUrl: text("source_url"),
    sourceName: text("source_name"),
    servings: integer("servings").default(4).notNull(),
    prepMinutes: integer("prep_minutes"),
    cookMinutes: integer("cook_minutes"),
    tags: text("tags").array().default([]).notNull(),
    // Free text, not a step list. Imported recipes seed it from whatever the
    // source published; mostly it stays short or empty.
    method: text("method"),
    notes: text("notes"),
    isFavorite: boolean("is_favorite").default(false).notNull(),
    // Any of "breakfast" | "main" | "snack" — the parts of the day Today
    // offers it in. Lunch and dinner share one pool. Empty means not sorted.
    mealPeriods: text("meal_periods").array().default([]).notNull(),
    // Where the round crop of the cover photo sits: a focus point in percent
    // of the image (50/50 is the centre) and a zoom (1 = just fills the circle).
    photoFocusX: real("photo_focus_x").default(50).notNull(),
    photoFocusY: real("photo_focus_y").default(50).notNull(),
    photoZoom: real("photo_zoom").default(1).notNull(),
    // (The "kind" column — recipe vs formula — is still in the database but no
    // longer read: every recipe is an ingredient list, and any ingredient can
    // carry swaps. Drop it once no deployed build selects it.)

    // Set when this recipe was forked from another one in the box. The
    // original stays untouched, so "my version" and "what the site said" can
    // both exist and be compared.
    forkedFromId: integer("forked_from_id"),
    // What you changed and why — the running story of making it yours.
    adaptationNote: text("adaptation_note"),

    // Per-serving nutrition. Null means "unknown", which the UI renders
    // differently from a real zero.
    calories: real("calories"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    sugarG: real("sugar_g"),
    sodiumMg: real("sodium_mg"),
    // "imported" | "manual" | "estimated"
    nutritionSource: text("nutrition_source"),

    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("recipes_title_idx").on(t.title)],
);

export const ingredients = pgTable(
  "ingredients",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    // The line exactly as written, so we never lose the author's phrasing.
    raw: text("raw").notNull(),
    // Parsed pieces, used for scaling and grocery aggregation. Any of these
    // can be null when the line doesn't parse cleanly ("salt to taste").
    quantity: real("quantity"),
    unit: text("unit"),
    name: text("name"),
    note: text("note"),
    // Section header like "For the sauce" groups the lines under it.
    section: text("section"),
    // Which slot of the formula this line fills ("Base", "Protein"). Lines
    // sharing a slot are alternatives; any number of them can be `selected`, and
    // only selected lines count toward nutrition and groceries.
    slot: text("slot"),
    selected: boolean("selected").default(true).notNull(),
    // Hand-entered nutrition for this line (the full recipe's worth of it,
    // not per serving — the same basis the food-lookup path totals before
    // dividing by servings), set when the nutrition table has no match.
    // Always written together as one entry, never merged with an estimate.
    caloriesOverride: real("calories_override"),
    proteinOverride: real("protein_override"),
    carbsOverride: real("carbs_override"),
    fatOverride: real("fat_override"),
    fiberOverride: real("fiber_override"),
    sugarOverride: real("sugar_override"),
  },
  (t) => [index("ingredients_recipe_idx").on(t.recipeId)],
);

/**
 * An ingredient's nutrition, taught once from a hand-entered override and
 * reused for every future line that names it — no matter which recipe or how
 * much of it. Stored per one base unit (a gram, a milliliter, or — for
 * countable ingredients, which don't convert — the exact unit the lesson was
 * taught in) so it scales to whatever quantity a new line calls for.
 */
export const learnedIngredients = pgTable("learned_ingredients", {
  id: serial("id").primaryKey(),
  // Normalized (trimmed, lowercased) ingredient name — the reuse key.
  name: text("name").notNull().unique(),
  unitFamily: text("unit_family").notNull(), // "weight" | "volume" | "count"
  // Only meaningful for "count": counts don't convert across units, so reuse
  // requires the exact unit the lesson was taught in.
  unitLabel: text("unit_label"),
  caloriesPerBase: real("calories_per_base"),
  proteinPerBase: real("protein_per_base"),
  carbsPerBase: real("carbs_per_base"),
  fatPerBase: real("fat_per_base"),
  fiberPerBase: real("fiber_per_base"),
  sugarPerBase: real("sugar_per_base"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const photos = pgTable(
  "photos",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    // Path within the storage bucket, kept so the file can be deleted later.
    storagePath: text("storage_path").notNull(),
    url: text("url").notNull(),
    caption: text("caption"),
    position: integer("position").notNull().default(0),
    // The one that represents the recipe in lists and cards.
    isCover: boolean("is_cover").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("photos_recipe_idx").on(t.recipeId)],
);

/**
 * A named collection of recipes.
 *
 * Filing them and choosing what to cook turned out to be the same act, so
 * there's one concept rather than folders and a separate shelf. Exactly one
 * list is `isDefault` — "To Make" — and it's the one the grocery list is built
 * from. Separate from `recipes.tags`, which is whatever the source site
 * published and is nobody's idea of a filing system.
 */
export const lists = pgTable("lists", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  isDefault: boolean("is_default").default(false).notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const listMembers = pgTable(
  "list_recipes",
  {
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    listId: integer("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.recipeId, t.listId] }),
    index("list_recipes_list_idx").on(t.listId),
  ],
);

/**
 * A shopping list. Exactly one is `isAuto`, rebuilt from the plan whenever the
 * plan changes; the rest are yours to make and delete.
 */
export const groceryLists = pgTable("grocery_lists", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  isAuto: boolean("is_auto").default(false).notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const groceryItems = pgTable(
  "grocery_items",
  {
    id: serial("id").primaryKey(),
    listId: integer("list_id")
      .notNull()
      .references(() => groceryLists.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    quantity: real("quantity"),
    unit: text("unit"),
    checked: boolean("checked").default(false).notNull(),
    position: integer("position").notNull().default(0),
    // Free text like "2 recipes" or the original lines, for provenance.
    detail: text("detail"),
    // True when you typed it in yourself rather than it coming from the plan,
    // which is what protects it from being wiped on regenerate.
    isManual: boolean("is_manual").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("grocery_list_idx").on(t.listId)],
);

/** One row per time you actually made something — the "22× made" count. */
export const cooks = pgTable(
  "cooks",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    cookedAt: timestamp("cooked_at").defaultNow().notNull(),
  },
  (t) => [index("cooks_recipe_idx").on(t.recipeId)],
);

/** One imported weekly plan from Claude (format recipe-box/week@1). */
export const planWeeks = pgTable("plan_weeks", {
  id: serial("id").primaryKey(),
  weekOf: date("week_of", { mode: "string" }).notNull(),
  targets: jsonb("targets").$type<{ calories?: number; protein_g?: number; fat_g?: number; fiber_g?: number }>()
    .default({})
    .notNull(),
  notes: text("notes"),
  // The pasted reply, kept so a bad import can be looked at or redone.
  raw: text("raw").notNull(),
  // The inputs this week was planned from (season, cycle week, weight, goal, targets, preferences).
  inputs: jsonb("inputs").$type<PlanInputs>(),
  groceryListId: integer("grocery_list_id").references(() => groceryLists.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** The one editable set of plan inputs (row id 1), as of the week it describes. */
export const planInputs = pgTable("plan_inputs", {
  id: serial("id").primaryKey(),
  data: jsonb("data").$type<PlanInputs>().default({}).notNull(),
  asOf: date("as_of", { mode: "string" }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * One card in the deck. Claude's alternates are rows too (status
 * "alternate", alternate_of → the meal), so swapping one in is a status
 * change, and every row has a real recipe behind it for cook mode.
 */
export const planMeals = pgTable(
  "plan_meals",
  {
    id: serial("id").primaryKey(),
    weekId: integer("week_id")
      .notNull()
      .references(() => planWeeks.id, { onDelete: "cascade" }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    planKey: text("plan_key").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    period: text("period").notNull(),
    position: integer("position").notNull().default(0),
    title: text("title").notNull(),
    servings: real("servings").default(1).notNull(),
    minutes: integer("minutes"),
    leftoverOfKey: text("leftover_of_key"),
    // queued | done | skipped | swapped | alternate
    status: text("status").default("queued").notNull(),
    alternateOf: integer("alternate_of"),
    // Where a swapped-out meal went, so undo can put it back.
    swappedTo: integer("swapped_to"),
    actedAt: timestamp("acted_at"),
    // Claude's per-serving numbers at import, kept even if the recipe is edited.
    calories: real("calories"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    note: text("note"),
    rating: integer("rating"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("plan_meals_week_idx").on(t.weekId, t.date, t.position)],
);

export const recipesRelations = relations(recipes, ({ many }) => ({
  ingredients: many(ingredients),
  photos: many(photos),
  members: many(listMembers),
}));

export const ingredientsRelations = relations(ingredients, ({ one }) => ({
  recipe: one(recipes, {
    fields: [ingredients.recipeId],
    references: [recipes.id],
  }),
}));

export const photosRelations = relations(photos, ({ one }) => ({
  recipe: one(recipes, { fields: [photos.recipeId], references: [recipes.id] }),
}));

export const listsRelations = relations(lists, ({ many }) => ({
  members: many(listMembers),
}));

export const listMembersRelations = relations(listMembers, ({ one }) => ({
  recipe: one(recipes, {
    fields: [listMembers.recipeId],
    references: [recipes.id],
  }),
  list: one(lists, { fields: [listMembers.listId], references: [lists.id] }),
}));

export const groceryListsRelations = relations(groceryLists, ({ many }) => ({
  items: many(groceryItems),
}));

export const groceryItemsRelations = relations(groceryItems, ({ one }) => ({
  list: one(groceryLists, {
    fields: [groceryItems.listId],
    references: [groceryLists.id],
  }),
}));

export type Recipe = typeof recipes.$inferSelect;
export type Ingredient = typeof ingredients.$inferSelect;
export type LearnedIngredient = typeof learnedIngredients.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type RecipeList = typeof lists.$inferSelect;
export type GroceryList = typeof groceryLists.$inferSelect;
export type GroceryItem = typeof groceryItems.$inferSelect;
export type PlanWeekRow = typeof planWeeks.$inferSelect;
export type PlanMealRow = typeof planMeals.$inferSelect;
