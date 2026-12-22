"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Camera, ChevronLeft, Link2, Loader2, Type } from "lucide-react";
import { RecipeEditor, type EditorDraft } from "@/components/recipe-editor";
import type { ImportedRecipe } from "@/lib/import-recipe";
import type { LearnedFoods } from "@/lib/nutrition";
import { slotsFromLines } from "@/lib/slots";
import { parseIngredientLine } from "@/lib/parse-ingredient";
import { pastedImage, scanText } from "@/lib/scan-text";
import { shrinkPhoto } from "@/lib/shrink-photo";

export function ImportClient({
  initialUrl,
  initialText,
  initialMode = "url",
  initialImage = null,
  uploadsEnabled,
  learnedFoods,
}: {
  initialUrl: string;
  initialText: string;
  /** Which box to open on: the New screen's "Paste text" asks for the text one. */
  initialMode?: "url" | "text";
  /** A photo already picked on the New screen, scanned on arrival. */
  initialImage?: File | null;
  uploadsEnabled: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsCaption, setNeedsCaption] = useState(false);
  const [draft, setDraft] = useState<EditorDraft | null>(null);
  // Which box is showing: the link field, or the text one — which is also
  // where a scanned photo's words land, and where a failed text attempt comes
  // back to rather than a link field it never used.
  const [mode, setMode] = useState<"url" | "text">(initialMode);
  // How far through reading a photo, 0–1; null when not scanning.
  const [scanning, setScanning] = useState<number | null>(initialImage ? 0 : null);
  const [fromScan, setFromScan] = useState(false);
  const autoRan = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useCallback(
    async (payload: { url?: string; text?: string }) => {
      setLoading(true);
      setError(null);
      setMode(payload.text ? "text" : "url");

      try {
        const response = await fetch("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await response.json();

        if (!response.ok) {
          setError(data.error ?? "Couldn't read that.");
          setNeedsCaption(Boolean(data.needsCaption));
          return;
        }

        setNeedsCaption(false);
        setDraft(toDraft(data.recipe as ImportedRecipe));
      } catch {
        setError("Network error — check the link and try again.");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Arriving with the input already given — the share sheet's ?url=, or the
  // "Paste a link"/"Paste recipe" modals on the homepage — so don't make her
  // press a button to do the obvious thing.
  useEffect(() => {
    if (initialUrl && !autoRan.current) {
      autoRan.current = true;
      void run({ url: initialUrl });
    }
  }, [initialUrl, run]);

  useEffect(() => {
    if (initialText && !autoRan.current) {
      autoRan.current = true;
      void run({ text: initialText });
    }
  }, [initialText, run]);

  const scan = useCallback(
    async (image: File) => {
      setError(null);
      setScanning(0);
      try {
        // Claude first: it reads the page's layout, so columns and wrapped
        // steps come out right. If it isn't set up or can't be reached, read
        // the text on the device and sort it by shape, as before.
        const read = await readPhoto(image);
        if (read.recipe) {
          setFromScan(true);
          setDraft(toDraft(read.recipe));
          return;
        }
        if (!read.fallback) {
          setMode("text");
          setError(read.error);
          return;
        }

        const words = tidyScan(await scanText(image, setScanning));
        setText(words);
        setFromScan(true);
        setMode("text");
        if (words.length < 12) {
          setError(
            "Couldn't make out any text in that photo. Try one that's flat, well lit and taken straight on.",
          );
          return;
        }
        // Straight on to the review screen; if the words don't parse, the
        // text box comes back holding them, ready to fix.
        await run({ text: words });
      } catch {
        setMode("text");
        setError("Couldn't read that photo. Check your connection and try again.");
      } finally {
        setScanning(null);
      }
    },
    [run],
  );

  useEffect(() => {
    if (initialImage && !autoRan.current) {
      autoRan.current = true;
      void scan(initialImage);
    }
  }, [initialImage, scan]);

  // A screenshot pasted anywhere on the page gets scanned, the way a link or
  // text pasted into its box gets read.
  useEffect(() => {
    if (draft) return;
    const onPaste = (event: ClipboardEvent) => {
      const image = pastedImage(event);
      if (!image) return;
      event.preventDefault();
      void scan(image);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [draft, scan]);

  if (draft) {
    return (
      <RecipeEditor
        mode="import"
        initial={draft}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
        onClose={() => {
          setDraft(null);
          setText("");
          setFromScan(false);
        }}
        onSaved={(id) => router.push(`/recipes/${id}`)}
      />
    );
  }

  // Arrived with the input already given (share sheet or a homepage modal)
  // and still working on it — no form to show, the input was already handed
  // over. Only shown while there's no error to recover from yet.
  if ((loading || scanning !== null) && !error && (initialUrl || initialText || initialImage)) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 pt-16 text-center">
        <Loader2 size={22} className="animate-spin text-muted" />
        <p className="text-sm text-secondary">
          {scanning !== null
            ? readingLabel(scanning)
            : "Reading that now…"}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <Link href="/?view=recipes" aria-label="Back to recipes" className="icon-btn">
        <ChevronLeft size={20} strokeWidth={1.75} />
      </Link>
      <h1 className="mt-4 text-[28px] leading-9 font-medium tracking-[-0.02em]">
        {error ? "Couldn't read that" : "Add a recipe"}
      </h1>
      {!error && (
        <p className="mt-2 text-[15px] leading-6 text-secondary">
          Paste a link and it&rsquo;ll pull the ingredients, steps and any
          nutrition the site published — Pinterest pins get followed through to
          the blog behind them. Or paste the recipe&rsquo;s text, or scan a
          photo of it: a cookbook page, a card, a screenshot.
        </p>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-rule bg-card p-3.5">
          <p className="text-sm text-accent">{error}</p>
        </div>
      )}

      {mode === "text" ? (
        <div className="mt-4">
          <p className="mb-1.5 text-xs leading-relaxed text-secondary">
            {fromScan
              ? "Here's what the photo says. Fix anything it misread — an l for a 1, a stray symbol — then read it again."
              : needsCaption
                ? "Copy the caption from the post and drop it here."
                : "A caption, a screenshot's text, anything with the ingredients one per line."}
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            autoFocus
            placeholder={
              "Creamy Tuscan Chicken\n\nIngredients:\n4 chicken breasts\n1 cup heavy cream\n\nMethod:\nSear the chicken 5 min a side.\nSimmer in the cream 8 min."
            }
            className="field resize-y leading-relaxed"
          />
          <button
            onClick={() => void run({ text })}
            disabled={loading || scanning !== null || !text.trim()}
            className="btn btn-primary mt-2 w-full"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {error ? "Try again" : "Read it"}
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void run({ url });
          }}
          className="mt-5 flex gap-2"
        >
          <div className="relative flex-1">
            <Link2
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
            />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste a link…"
              autoFocus
              className="field !pl-9"
            />
          </div>
          <button
            type="submit"
            disabled={loading || scanning !== null || !url.trim()}
            className="btn btn-primary"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {loading ? "Reading…" : "Import"}
          </button>
        </form>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {mode === "text" ? (
          <button
            onClick={() => {
              setMode("url");
              setError(null);
            }}
            className="chip gap-1.5"
          >
            <Link2 size={14} strokeWidth={2.2} />
            Paste a link
          </button>
        ) : (
          <button
            onClick={() => {
              setMode("text");
              setFromScan(false);
              setError(null);
            }}
            className="chip gap-1.5"
          >
            <Type size={14} strokeWidth={2.2} />
            Paste text
          </button>
        )}
        <button
          onClick={() => fileRef.current?.click()}
          disabled={scanning !== null || loading}
          className="chip gap-1.5 disabled:opacity-60"
        >
          {scanning !== null ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Camera size={14} strokeWidth={2.2} />
          )}
          {scanning !== null
            ? readingLabel(scanning)
            : "Scan a photo"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void scan(file);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}

/** Claude reads the photo in one go, so there's a percentage only on the device. */
function readingLabel(fraction: number) {
  return fraction > 0 ? `Reading the photo… ${Math.round(fraction * 100)}%` : "Reading the photo…";
}

/**
 * Asks the server to read the photo with Claude. `fallback` means it couldn't
 * (not set up, unreachable, an image type it won't take), so the device
 * should read it instead; otherwise the error is the answer.
 */
export async function readPhoto(
  image: File,
): Promise<{ recipe: ImportedRecipe } | { recipe?: undefined; fallback: boolean; error: string }> {
  const form = new FormData();
  // About 1,600 px on the long side is as much as the model looks at.
  form.set("image", await shrinkPhoto(image, 1600));
  try {
    const response = await fetch("/api/scan", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.recipe) return { recipe: data.recipe as ImportedRecipe };
    return { fallback: data.fallback ?? response.status >= 500, error: data.error ?? "Couldn't read that photo." };
  } catch {
    return { fallback: true, error: "Couldn't read that photo." };
  }
}

export function toDraft(recipe: ImportedRecipe): EditorDraft {
  return {
    title: recipe.title,
    imageUrl: recipe.imageUrl ?? null,
    sourceUrl: recipe.sourceUrl,
    sourceName: recipe.sourceName ?? null,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    cookMinutes: recipe.cookMinutes,
    tags: recipe.tags,
    notes: "",
    method: recipe.stepLines.join("\n"),
    nutrition: recipe.nutrition,
    nutritionSource: recipe.nutrition ? "imported" : null,
    mealPeriods: [],
    // One ingredient per line, no swaps yet — add them in the editor.
    slots: slotsFromLines(recipe.ingredientLines, (line) => parseIngredientLine(line).name || line),
  };
}

/**
 * OCR often drops the space after a leading amount ("1lemon"). Put it back —
 * "200 g" parses the same as "200g", so nothing that was right goes wrong.
 */
function tidyScan(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^(\s*[\d½¼¾⅓⅔⅛]+(?:[./]\d+)?)(?=[A-Za-z])/, "$1 "))
    .join("\n")
    .trim();
}
