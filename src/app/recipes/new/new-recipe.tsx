"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Image as ImageIcon, Link2, Type } from "lucide-react";
import { COVER_PHOTO_INPUT_ID, EMPTY_DRAFT, RecipeEditor } from "@/components/recipe-editor";
import { ImportClient } from "../import/import-client";
import type { LearnedFoods } from "@/lib/nutrition";

// A photo-of-a-recipe input, shared by the desktop "Scan photo" chip and the
// phone popup's matching option — one input, two labels pointing at it.
const SCAN_INPUT_ID = "recipe-scan-photo";

export function NewRecipe({
  uploadsEnabled,
  learnedFoods,
}: {
  uploadsEnabled: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  // A photo of a recipe picked from the menu: read it here rather than send
  // her to another screen to pick it again.
  const [scan, setScan] = useState<File | null>(null);
  // The phone-only "Import recipe" popup — screenshot, link or text, all
  // weighted the same rather than one of them living in the box itself.
  const [importOpen, setImportOpen] = useState(false);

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
          if (file) setScan(file);
          e.target.value = "";
        }}
      />
      <RecipeEditor
        mode="new"
        initial={EMPTY_DRAFT}
        uploadsEnabled={uploadsEnabled}
        learnedFoods={learnedFoods}
        // On a wide screen, a row above the (empty) photo box.
        header={
          <div className="mb-3.5 hidden grid-cols-3 gap-1.5 sm:grid">
            <label htmlFor={SCAN_INPUT_ID} className="chip cursor-pointer justify-center gap-1.5 !px-2 !text-[13px]">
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
        // "Import recipe" in the corner opens the other three, equally
        // weighted, instead of being one of them itself.
        photoMenu={
          <>
            <label
              htmlFor={COVER_PHOTO_INPUT_ID}
              className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-2 sm:hidden"
            >
              <ImageIcon size={26} strokeWidth={1.75} className="text-faint" />
              <span className="text-[14px] leading-[18px] font-medium text-faint">Add photo</span>
            </label>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="absolute right-3 bottom-3 text-[13px] leading-4 font-medium text-muted underline decoration-1 [text-underline-position:from-font] sm:hidden"
            >
              Import recipe
            </button>
          </>
        }
        onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
        onSaved={(id) => router.push(`/recipes/${id}`)}
      />
      {importOpen && (
        <div
          role="presentation"
          onClick={() => setImportOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full flex-col gap-2 rounded-t-[22px] bg-white px-3 pt-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[0_-20px_60px_rgba(0,0,0,0.25)]"
          >
            <h2 className="mb-1 px-1 font-serif text-xl font-semibold">Import recipe</h2>
            <label
              htmlFor={SCAN_INPUT_ID}
              onClick={() => setImportOpen(false)}
              className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
            >
              <Camera size={16} strokeWidth={2.2} />
              Scan a photo
            </label>
            <Link
              href="/recipes/import"
              className="flex items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
            >
              <Link2 size={16} strokeWidth={2.2} />
              Paste a link
            </Link>
            <Link
              href="/recipes/import?mode=text"
              className="flex items-center justify-center gap-2 rounded-2xl bg-card px-4 py-3.5 text-[15px] font-semibold"
            >
              <Type size={16} strokeWidth={2.2} />
              Paste text
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
