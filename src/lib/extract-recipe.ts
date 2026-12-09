import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { ImportedRecipe } from "./import-recipe";

const MODEL = "claude-opus-5-5";

const ExtractedRecipe = z.object({
  is_recipe: z.boolean(),
  title: z.string(),
  servings: z.number().int().nullable(),
  ingredients: z.array(z.string()),
  steps: z.array(z.string()),
});

export type ExtractResult =
  | { recipe: ImportedRecipe }
  | { recipe?: undefined; fallback: boolean; error: string };

const TEXT_PROMPT = `This is text that's supposed to hold a recipe: a pasted caption, a note, the
text pulled off a web page that didn't publish it in a structured way.

Read it the way a cook would and pull out the recipe:
- title: the recipe's name, not the site, the author or a headline around it.
- servings: how many it serves or makes, if it's stated; otherwise null.
- ingredients: one entry per ingredient, with its amount in front ("2 tbsp olive oil", "1 lemon, zested"). Leave out section headings like "For the sauce" and keep the ingredients under them.
- steps: one entry per step, in order, each a full instruction.

Leave out everything else: ads, comments, navigation text, unrelated links, hashtags. Copy what's there; don't add ingredients or steps that aren't in the text.

If there's no recipe in the text, set is_recipe to false and leave the lists empty.`;

/**
 * Reads a recipe out of plain text with Claude — the same model and shape as
 * the photo scanner, so a pasted caption or a page with no schema.org markup
 * gets the same quality of read as a photo does.
 *
 * Without ANTHROPIC_API_KEY, or if the request fails, this answers with
 * `fallback: true` so the caller can fall back to a plainer parse.
 */
export async function extractRecipeFromText(text: string): Promise<ExtractResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { fallback: true, error: "Recipe reading isn't set up." };
  }
  if (!text.trim()) {
    return { fallback: false, error: "There's no text to read." };
  }

  const client = new Anthropic();

  let response;
  try {
    response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // Reading a recipe out of text is easy work; low effort keeps it quick.
      output_config: { effort: "low", format: betaZodOutputFormat(ExtractedRecipe) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [
        { role: "user", content: `${TEXT_PROMPT}\n\n---\n\n${text.slice(0, 12000)}` },
      ],
    });
  } catch (error) {
    console.error("extract-recipe: Claude request failed", error);
    return { fallback: true, error: "Couldn't read that." };
  }

  const scanned = response.stop_reason === "refusal" ? null : response.parsed_output;
  if (!scanned) return { fallback: true, error: "Couldn't read that." };
  if (!scanned.is_recipe || (!scanned.ingredients.length && !scanned.steps.length)) {
    return {
      fallback: false,
      error:
        "Couldn't find ingredients or steps in that. Ingredients usually sit one per line with an amount in front.",
    };
  }

  const recipe: ImportedRecipe = {
    title: scanned.title.trim() || "Untitled recipe",
    description: null,
    imageUrl: null,
    sourceUrl: "",
    sourceName: null,
    servings: scanned.servings && scanned.servings > 0 ? scanned.servings : 4,
    prepMinutes: null,
    cookMinutes: null,
    tags: [],
    ingredientLines: scanned.ingredients.map((line) => line.trim()).filter(Boolean),
    stepLines: scanned.steps.map((line) => line.trim()).filter(Boolean),
    nutrition: null,
  };

  return { recipe };
}
