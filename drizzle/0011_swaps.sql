-- Recipe vs formula is gone: every recipe is an ingredient list, and an
-- ingredient's swaps are the other rows in its slot. A "recipe" never meant
-- its same-named rows as alternatives — "1 tbsp olive oil" for the pan and
-- "2 tbsp olive oil" for the dressing are two ingredients — so give each
-- repeat its own slot, "olive oil (2)", before they're read as swaps.
-- The kind column stays for now, so a build still selecting it keeps working;
-- a later migration drops it.
UPDATE "ingredients" AS i
SET "slot" = d.base || ' (' || d.n || ')'
FROM (
  SELECT
    ing."id",
    COALESCE(NULLIF(TRIM(ing."slot"), ''), NULLIF(ing."name", ''), ing."raw") AS base,
    ROW_NUMBER() OVER (
      PARTITION BY ing."recipe_id",
        LOWER(COALESCE(NULLIF(TRIM(ing."slot"), ''), NULLIF(ing."name", ''), ing."raw"))
      ORDER BY ing."position", ing."id"
    ) AS n
  FROM "ingredients" AS ing
  JOIN "recipes" AS r ON r."id" = ing."recipe_id"
  WHERE r."kind" = 'recipe'
) AS d
WHERE i."id" = d."id" AND d.n > 1;
