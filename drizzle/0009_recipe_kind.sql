-- Not everything is a formula. A "recipe" is a plain ingredient list (one
-- line, one ingredient); a "formula" is named slots with swappable options.
-- Anything imported from a site arrived as a plain list, so it starts as a
-- recipe; everything typed in here was built as a formula.
ALTER TABLE "recipes" ADD COLUMN "kind" text DEFAULT 'formula' NOT NULL;
--> statement-breakpoint
UPDATE "recipes" SET "kind" = 'recipe' WHERE "source_url" IS NOT NULL;
