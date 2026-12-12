"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ChevronLeft, Image as ImageIcon, Link2, Loader2, Type } from "lucide-react";
import { COVER_PHOTO_INPUT_ID, EMPTY_DRAFT, RecipeEditor, type EditorDraft } from "@/components/recipe-editor";
import { ImportClient, readPhoto, toDraft } from "../import/import-client";
import type { LearnedFoods } from "@/lib/nutrition";

// The phone sheet's own "Scan a photo" input — separate from the desktop
// header's, so picking a photo there can read it inline instead of handing
// off to ImportClient's own page.
const SCAN_INPUT_ID = "recipe-scan-photo";
// The desktop header's "Scan photo" input: unchanged from before this
// screen's phone redesign — straight to ImportClient's own page, which reads
// it with Claude and falls back to on-device OCR on its own.
const DESKTOP_SCAN_INPUT_ID = "recipe-scan-photo-desktop";

type SheetStep = "closed" | "menu" | "photo" | "link" | "text";

// The sheet's own title says what it wants once you're past the menu, so the
// field underneath doesn't need to say it again in faint placeholder text.
const SHEET_TITLE: Record<SheetStep, string> = {
  closed: "",
  menu: "Import recipe",
  photo: "Import recipe",
  link: "Paste a link",
  text: "Paste text",
};

export function NewRecipe({
  uploadsEnabled,
  learnedFoods,
}: {
  uploadsEnabled: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  // A photo handed straight to ImportClient's own page: every desktop scan,
  // and the phone sheet's fallback when Claude can't read the photo itself.
  const [scan, setScan] = useState<File | null>(null);
  // A recipe read from a link, pasted text or a scanned photo, ready to show
  // in the editor the moment it comes back — no separate page in between.
  const [imported, setImported] = useState<EditorDraft | null>(null);

  // The phone-only "Import recipe" sheet: screenshot, link or text, each
  // read right there rather than handed off to another screen.
  const [step, setStep] = useState<SheetStep>("closed");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closeSheet = () => {
    setStep("closed");
    setUrl("");
    setText("");
    setError(null);
  };

  const runImport = async (payload: { url?: string } | { text?: string }) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Couldn't read that.");
        return;
      }
      setImported(toDraft(data.recipe));
      closeSheet();
    } catch {
      setError("Network error — try again.");
    } finally {
      setLoading(false);
    }
  };

  const runScan = async (file: File) => {
    setStep("photo");
    setError(null);
    try {
      const read = await readPhoto(file);
      if (read.recipe) {
        setImported(toDraft(read.recipe));
        closeSheet();
        return;
      }
      if (read.fallback) {
        // Claude isn't reachable — fall back to reading the photo on-device,
        // the way this worked before Claude did the reading.
        setScan(file);
        closeSheet();
        return;
      }
      setError(read.error);
      setStep("menu");
    } catch {
      setError("Couldn't read that photo. Check your connection and try again.");
      setStep("menu");
    }
  };

  if (imported) {
    return (
      <RecipeEditor
        mode="import"
        initial={imported}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
        onClose={() => setImported(null)}
        onSaved={(id) => router.push(`/recipes/${id}`)}
      />
    );
  }

  if (scan) {
    return (
      <ImportClient
        initialUrl=""
        initialText=""
        initialImage={scan}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
      />
    );
  }

  return (
    <>
      <input
        id={SCAN_INPUT_ID}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void runScan(file);
          e.target.value = "";
        }}
      />
      <input
        id={DESKTOP_SCAN_INPUT_ID}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) setScan(file);
          e.target.value = "";
        }}
      />
      <RecipeEditor
        mode="new"
        initial={EMPTY_DRAFT}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
        // On a wide screen only — a phone gets "Import recipe" right under
        // the (empty) photo box instead (see belowPhoto below).
        header={
          <div className="mb-3.5 hidden grid-cols-3 gap-1.5 sm:grid">
            <label
              htmlFor={DESKTOP_SCAN_INPUT_ID}
              className="chip cursor-pointer justify-center gap-1.5 !px-2 !text-[13px]"
            >
              <Camera size={14} strokeWidth={2.2} />
              Scan photo
            </label>
            <Link href="/recipes/import?mode=text" className="chip justify-center gap-1.5 !px-2 !text-[13px]">
              <Type size={14} strokeWidth={2.2} />
              Paste text
            </Link>
            <Link href="/recipes/import" className="chip justify-center gap-1.5 !px-2 !text-[13px]">
              <Link2 size={14} strokeWidth={2.2} />
              Paste link
            </Link>
          </div>
        }
        // On a phone, the box itself is "Add photo" — tap anywhere in it.
        // "Import recipe" lives right under it now, not inside it.
        photoMenu={
          <label
            htmlFor={COVER_PHOTO_INPUT_ID}
            className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-2 sm:hidden"
          >
            <ImageIcon size={26} strokeWidth={0.75} className="text-faint" />
            <span className="flex flex-col items-center text-[14px] leading-[18px] font-medium text-faint">
              <span>Add photo</span>
              <span>
                or{" "}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setStep("menu");
                  }}
                  className="underline decoration-1 [text-underline-position:from-font]"
                >
                  Import recipe
                </button>
              </span>
            </span>
          </label>
        }
        onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
        onSaved={(id) => router.push(`/recipes/${id}`)}
      />
      {step !== "closed" && (
        <div
          role="presentation"
          onClick={closeSheet}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full flex-col gap-2 rounded-t-[22px] bg-white px-4 pt-7 pb-[calc(2rem+env(safe-area-inset-bottom))] shadow-[0_-20px_60px_rgba(0,0,0,0.25)]"
          >
            <div className="mb-4 flex items-center gap-2 px-1">
              {(step === "link" || step === "text") && (
                <button
                  type="button"
                  onClick={() => {
                    setStep("menu");
                    setError(null);
                  }}
                  aria-label="Back"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone"
                >
                  <ChevronLeft size={16} strokeWidth={2.4} />
                </button>
              )}
              <h2 className="font-serif text-[32px] leading-[38px] font-semibold">{SHEET_TITLE[step]}</h2>
            </div>

            {step === "menu" && (
              <>
                <label
                  htmlFor={SCAN_INPUT_ID}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
                >
                  <Camera size={16} strokeWidth={2.2} />
                  Scan a photo
                </label>
                <button
                  type="button"
                  onClick={() => setStep("link")}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
                >
                  <Link2 size={16} strokeWidth={2.2} />
                  Paste a link
                </button>
                <button
                  type="button"
                  onClick={() => setStep("text")}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
                >
                  <Type size={16} strokeWidth={2.2} />
                  Paste text
                </button>
              </>
            )}

            {step === "photo" && (
              <div className="flex items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold text-muted">
                <Loader2 size={16} className="animate-spin" />
                Reading the photo…
              </div>
            )}

            {step === "link" && (
              <div className="flex flex-col gap-2">
                <div className="relative">
                  <Link2
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
                  />
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    autoFocus
                    className="field !pl-9"
                  />
                </div>
                {error && <p className="px-1 text-sm text-accent">{error}</p>}
                <button
                  type="button"
                  onClick={() => url.trim() && void runImport({ url })}
                  disabled={loading || !url.trim()}
                  className="btn btn-primary w-full"
                >
                  {loading && <Loader2 size={14} className="animate-spin" />}
                  {loading ? "Reading…" : "Import"}
                </button>
              </div>
            )}

            {step === "text" && (
              <div className="flex flex-col gap-2">
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={6}
                  autoFocus
                  className="field resize-y font-mono !text-[13px] leading-relaxed"
                />
                {error && <p className="px-1 text-sm text-accent">{error}</p>}
                <button
                  type="button"
                  onClick={() => text.trim() && void runImport({ text })}
                  disabled={loading || !text.trim()}
                  className="btn btn-primary w-full"
                >
                  {loading && <Loader2 size={14} className="animate-spin" />}
                  {loading ? "Reading…" : "Read it"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
