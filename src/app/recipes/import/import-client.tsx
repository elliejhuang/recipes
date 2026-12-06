"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2 } from "lucide-react";
import { RecipeEditor, type EditorDraft } from "@/components/recipe-editor";
import type { ImportedRecipe } from "@/lib/import-recipe";
import type { LearnedFoods } from "@/lib/nutrition";
import { slotsFromLines } from "@/lib/slots";
import { parseIngredientLine } from "@/lib/parse-ingredient";

export function ImportClient({
  initialUrl,
  initialText,
  uploadsEnabled,
  learnedFoods,
}: {
  initialUrl: string;
  initialText: string;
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
  // Which kind of input the most recent attempt used, so a failure offers the
  // right box back rather than guessing.
  const [lastAttempt, setLastAttempt] = useState<"url" | "text" | null>(null);
  const autoRan = useRef(false);

  const run = useCallback(
    async (payload: { url?: string; text?: string }) => {
      setLoading(true);
      setError(null);
      setLastAttempt(payload.text ? "text" : "url");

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
        }}
        onSaved={(id) => router.push(`/recipes/${id}`)}
      />
    );
  }

  // Arrived with the input already given (share sheet or a homepage modal)
  // and still working on it — no form to show, the input was already handed
  // over. Only shown while there's no error to recover from yet.
  if (loading && !error && (initialUrl || initialText)) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 pt-16 text-center">
        <Loader2 size={22} className="animate-spin text-muted" />
        <p className="text-sm text-muted">Reading that now…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl pt-6">
      <h1 className="font-serif text-2xl font-semibold">
        {error ? "Couldn't read that" : "Add a recipe"}
      </h1>
      {!error && (
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Paste a link and it&rsquo;ll pull the ingredients, steps and any
          nutrition the site published. Pinterest pins get followed through to
          the blog behind them.
        </p>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-rule bg-card p-3.5">
          <p className="text-sm text-accent">{error}</p>
        </div>
      )}

      {/* A failed text attempt gets its box back rather than a link field it
          never used. Everything else — a fresh visit, a failed link attempt,
          the share-sheet default — gets the link form. */}
      {lastAttempt === "text" ? (
        <div className="mt-4">
          <p className="mb-1.5 text-xs leading-relaxed text-faint">
            {needsCaption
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
            className="field resize-y font-mono !text-[13px] leading-relaxed"
          />
          <button
            onClick={() => void run({ text })}
            disabled={loading || !text.trim()}
            className="btn btn-primary mt-2 w-full"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            Try again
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
            disabled={loading || !url.trim()}
            className="btn btn-primary"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {loading ? "Reading…" : "Import"}
          </button>
        </form>
      )}
    </div>
  );
}

function toDraft(recipe: ImportedRecipe): EditorDraft {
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
    // A site publishes a plain list, so it arrives as a recipe; switch it to
    // a formula in the editor if it's really one.
    kind: "recipe",
    // One slot per line, named for what's in it — regroup them in the editor.
    slots: slotsFromLines(recipe.ingredientLines, (line) => parseIngredientLine(line).name || line),
  };
}
