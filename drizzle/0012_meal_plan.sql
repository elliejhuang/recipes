-- The meal deck: a week imported from Claude, and one row per card.
-- Alternates are rows too (status 'alternate', alternate_of → the meal), so a
-- swap is a status change and every card has a real recipe for cook mode.
CREATE TABLE IF NOT EXISTS "plan_weeks" (
  "id" serial PRIMARY KEY NOT NULL,
  "week_of" date NOT NULL,
  "targets" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "notes" text,
  "raw" text NOT NULL,
  "grocery_list_id" integer REFERENCES "grocery_lists"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plan_meals" (
  "id" serial PRIMARY KEY NOT NULL,
  "week_id" integer NOT NULL REFERENCES "plan_weeks"("id") ON DELETE CASCADE,
  "recipe_id" integer NOT NULL REFERENCES "recipes"("id") ON DELETE CASCADE,
  "plan_key" text NOT NULL,
  "date" date NOT NULL,
  "period" text NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  "title" text NOT NULL,
  "servings" real DEFAULT 1 NOT NULL,
  "minutes" integer,
  "leftover_of_key" text,
  "status" text DEFAULT 'queued' NOT NULL,
  "alternate_of" integer,
  "swapped_to" integer,
  "acted_at" timestamp,
  "calories" real,
  "protein_g" real,
  "carbs_g" real,
  "fat_g" real,
  "fiber_g" real,
  "note" text,
  "rating" integer,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "plan_meals_week_idx" ON "plan_meals" ("week_id", "date", "position");
