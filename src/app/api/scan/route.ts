import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { ImportedRecipe } from "@/lib/import-recipe";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "claude-opus-5-5";

/** The media types the API takes for an image. */
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

const ScannedRecipe = z.object({
  is_recipe: z.boolean(),
  title: z.string(),
  servings: z.number().int().nullable(),
  ingredients: z.array(z.string()),
  steps: z.array(z.string()),
});

const PROMPT = `This is a photo or screenshot of a recipe: a cookbook page, a recipe card, a handwritten note, a social post.

Read it the way a cook would and pull out the recipe:
- title: the recipe's name, not the book, the chapter or the blog.
- servings: how many it serves or makes, if the page says; otherwise null.
- ingredients: one entry per ingredient, as written on the page with its amount in front ("2 tbsp olive oil", "1 lemon, zested"). Leave out section headings like "For the sauce" and keep the ingredients under them.
- steps: one entry per step, in order. Join a step that wraps across lines or columns back into one sentence. Drop the step numbers.

Leave out everything else: the intro story, tips, page numbers, nutrition panels, other recipes that are only partly in the frame. If the page has two columns, read each column on its own; don't mix lines across them. Copy what's there and fix obvious misprints; don't add ingredients or steps that aren't on the page.

If there's no recipe in the image, set is_recipe to false and leave the lists empty.`;

/**
 * Reads a photo of a recipe with Claude, which sees the layout — columns,
 * wrapped lines, headings — the way on-device OCR plus line rules can't.
 *
 * Without ANTHROPIC_API_KEY this answers 503 with `fallback: true`, and the
 * client reads the photo on the device instead, as it did before.
 */
export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "Photo reading isn't set up.", fallback: true }, { status: 503 });
  }

  const form = await request.formData().catch(() => null);
  const image = form?.get("image");
  if (!(image instanceof File)) {
    return NextResponse.json({ error: "Send a photo." }, { status: 400 });
  }
  if (!IMAGE_TYPES.includes(image.type as ImageType)) {
    return NextResponse.json(
      { error: "That kind of image can't be read here.", fallback: true },
      { status: 415 },
    );
  }
  if (image.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "That photo is too large.", fallback: true }, { status: 413 });
  }

  const data = Buffer.from(await image.arrayBuffer()).toString("base64");
  const client = new Anthropic();

  let response;
  try {
    response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      // Reading a recipe off a page is easy work; low effort keeps it quick.
      output_config: { effort: "low", format: betaZodOutputFormat(ScannedRecipe) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.type as ImageType, data } },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    });
  } catch (error) {
    console.error("scan: Claude request failed", error);
    return NextResponse.json({ error: "Couldn't read that photo.", fallback: true }, { status: 502 });
  }

  const scanned = response.stop_reason === "refusal" ? null : response.parsed_output;
  if (!scanned) {
    return NextResponse.json({ error: "Couldn't read that photo.", fallback: true }, { status: 502 });
  }
  if (!scanned.is_recipe || (!scanned.ingredients.length && !scanned.steps.length)) {
    return NextResponse.json(
      { error: "Couldn't find a recipe in that photo. Try one with the ingredients in frame." },
      { status: 422 },
    );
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

  return NextResponse.json({ recipe, source: "photo" });
}
