"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Image as ImageIcon, Link2, Type } from "lucide-react";
import { COVER_PHOTO_INPUT_ID, EMPTY_DRAFT, RecipeEditor } from "@/components/recipe-editor";
import { ImportClient } from "../import/import-client";
import type { LearnedFoods } from "@/lib/nutrition";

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

  const scanInput = (
    <input
      type="file"
      accept="image/*"
      className="sr-only"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) setScan(file);
        e.target.value = "";
      }}
    />
  );

  return (
    <RecipeEditor
      mode="new"
      initial={EMPTY_DRAFT}
      uploadsEnabled={uploadsEnabled}
      learnedFoods={learnedFoods}
      // On a wide screen, a row above the (empty) photo box.
      header={
        <div className="mb-3.5 hidden grid-cols-3 gap-1.5 sm:grid">
          <label className="chip cursor-pointer justify-center gap-1.5 !px-2 !text-[13px]">
            <Camera size={14} strokeWidth={2.2} />
            Scan photo
            {scanInput}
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
      // On a phone, the box itself is "Add photo" — tap anywhere in it. The
      // other three ways in are one tap further, through "Import recipe" in
      // the corner, which is just the import screen she already knows.
      photoMenu={
        <>
          <label
            htmlFor={COVER_PHOTO_INPUT_ID}
            className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-2 sm:hidden"
          >
            <ImageIcon size={26} strokeWidth={1.75} className="text-faint" />
            <span className="text-[14px] leading-[18px] font-medium text-faint">Add photo</span>
          </label>
          <Link
            href="/recipes/import"
            className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-white/92 px-3 py-[7px] text-[13px] leading-4 font-semibold sm:hidden"
          >
            Import recipe
          </Link>
        </>
      }
      onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      onSaved={(id) => router.push(`/recipes/${id}`)}
    />
  );
}
