import { NextResponse } from "next/server";
import {
  NeedsCaptionError,
  NoStructuredDataError,
  detectSource,
  importFromPinterest,
  importRecipeFromUrl,
  type ImportedRecipe,
} from "@/lib/import-recipe";
import { parseFreeText } from "@/lib/parse-freetext";
import { extractRecipeFromText } from "@/lib/extract-recipe";

// cheerio and the outbound fetch both need the Node runtime.
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Takes either a link or a blob of text.
 *
 * A link is routed by where it points: a recipe site is read from its
 * schema.org markup first, since that's both accurate and free; Claude reads
 * the page's own text when there's no markup to scrape. A Pinterest pin is
 * resolved to the blog it links to, and Instagram is refused with an
 * explanation, because a logged-out request gets a login wall and nothing
 * else.
 *
 * Text goes straight to Claude, the same as a photo does; a plain
 * shape-based parse is the fallback when Claude isn't reachable.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const rawUrl = String(body.url ?? "").trim();
  const text = String(body.text ?? "").trim();

  if (text) return fromText(text, rawUrl);
  if (!rawUrl) return NextResponse.json({ error: "Paste a link first." }, { status: 400 });

  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

  let source: ReturnType<typeof detectSource>;
  try {
    source = detectSource(url);
  } catch {
    return NextResponse.json({ error: "That doesn't look like a link." }, { status: 400 });
  }

  try {
    if (source === "instagram") throw new NeedsCaptionError(url);

    const recipe =
      source === "pinterest"
        ? await importFromPinterest(url)
        : await importRecipeFromUrl(url);

    return NextResponse.json({ recipe, source });
  } catch (error) {
    if (error instanceof NeedsCaptionError) {
      return NextResponse.json(
        { error: error.message, needsCaption: true, sourceUrl: error.sourceUrl },
        { status: 422 },
      );
    }

    // No schema.org or microdata to scrape — give the page's own text to
    // Claude before giving up on the link entirely.
    if (error instanceof NoStructuredDataError) {
      const read = await extractRecipeFromText(error.pageText);
      if (read.recipe) {
        return NextResponse.json({
          recipe: withSource(read.recipe, url),
          source: "link",
        });
      }
    }

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Couldn't read that page.",
        // Pasting the text is always the way out.
        needsCaption: true,
        sourceUrl: url,
      },
      { status: 422 },
    );
  }
}

async function fromText(text: string, sourceUrl: string) {
  const read = await extractRecipeFromText(text);
  if (read.recipe) {
    return NextResponse.json({ recipe: withSource(read.recipe, sourceUrl), source: "text" });
  }

  // Claude isn't set up, or the request itself failed — fall back to a plain
  // shape-based parse rather than losing the paste entirely. When Claude did
  // run and simply found nothing, that's a more trustworthy "no" than the
  // heuristic can give, so its error is the one that's kept.
  const parsed = read.fallback ? parseFreeText(text) : { title: null, ingredientLines: [], methodLines: [] };

  if (!parsed.ingredientLines.length && !parsed.methodLines.length) {
    return NextResponse.json({ error: read.error }, { status: 422 });
  }

  const recipe: ImportedRecipe = withSource(
    {
      title: parsed.title ?? "Untitled recipe",
      description: null,
      imageUrl: null,
      sourceUrl: "",
      sourceName: null,
      servings: 4,
      prepMinutes: null,
      cookMinutes: null,
      tags: [],
      ingredientLines: parsed.ingredientLines,
      stepLines: parsed.methodLines,
      nutrition: null,
    },
    sourceUrl,
  );

  return NextResponse.json({ recipe, source: "text" });
}

/** Claude never sees the link a paste came from, so it's filled in after. */
function withSource(recipe: ImportedRecipe, sourceUrl: string): ImportedRecipe {
  if (!sourceUrl) return recipe;
  let sourceName: string | null = null;
  try {
    sourceName = new URL(sourceUrl).hostname.replace(/^www\./, "");
  } catch {
    sourceName = null;
  }
  return { ...recipe, sourceUrl, sourceName };
}
