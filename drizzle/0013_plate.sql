-- Which plate a recipe's photo sits on. Empty means the one it gets by itself (lib/plates.ts).
ALTER TABLE "recipes" ADD COLUMN IF NOT EXISTS "plate" text;
