-- Which part of the day a recipe belongs to — "breakfast", "main" (lunch &
-- dinner share one pool) or "snack". Null means not sorted yet; Today only
-- deals cards from recipes that have one.
ALTER TABLE "recipes" ADD COLUMN "meal_period" text;
--> statement-breakpoint
-- One row per time you actually made something. The count ("22× made") and
-- "last time" both come from here.
CREATE TABLE "cooks" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer NOT NULL REFERENCES "recipes"("id") ON DELETE cascade,
	"cooked_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "cooks_recipe_idx" ON "cooks" USING btree ("recipe_id");
