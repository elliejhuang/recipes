-- What shapes a meal plan: season, cycle week, weight, goal, targets and
-- preferences. One editable profile row (plan_inputs, id 1) for the week being
-- planned, plus a copy on each saved week so you can see what shaped it.
CREATE TABLE IF NOT EXISTS "plan_inputs" (
  "id" serial PRIMARY KEY NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "as_of" date,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_weeks" ADD COLUMN IF NOT EXISTS "inputs" jsonb;
