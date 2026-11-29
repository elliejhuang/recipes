-- Every recipe is a formula: ingredient rows are grouped into named slots
-- ("Base", "Protein"), and the rows sharing a slot are alternatives — one of
-- them selected. Existing recipes convert one-to-one: each ingredient becomes
-- its own single-option slot, named after the ingredient, ready to regroup.
ALTER TABLE "ingredients" ADD COLUMN "slot" text;
--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "selected" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
UPDATE "ingredients" SET "slot" = COALESCE(NULLIF("name", ''), "raw") WHERE "slot" IS NULL;
