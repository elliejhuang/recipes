-- A recipe can belong to more than one meal (overnight oats are breakfast and
-- a snack). The single meal_period becomes a list, carrying each recipe's
-- existing meal across, then the old column goes.
ALTER TABLE "recipes" ADD COLUMN "meal_periods" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
UPDATE "recipes" SET "meal_periods" = ARRAY["meal_period"] WHERE "meal_period" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "recipes" DROP COLUMN "meal_period";
--> statement-breakpoint
-- Where the round crop of the photo sits: the focus point as percentages of
-- the image (50/50 is the centre) and how far it's zoomed in (1 = fill).
ALTER TABLE "recipes" ADD COLUMN "photo_focus_x" real DEFAULT 50 NOT NULL;
--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "photo_focus_y" real DEFAULT 50 NOT NULL;
--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "photo_zoom" real DEFAULT 1 NOT NULL;
