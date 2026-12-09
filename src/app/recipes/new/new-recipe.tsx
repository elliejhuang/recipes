"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Link2, Type } from "lucide-react";
import { EMPTY_DRAFT, RecipeEditor } from "@/components/recipe-editor";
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
  // A photo of a recipe picked from the row up top: read it here rather than
  // send her to another screen to pick it again.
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

  return (
    <RecipeEditor
      mode="new"
      initial={EMPTY_DRAFT}
      uploadsEnabled={uploadsEnabled}
      learnedFoods={learnedFoods}
      header={
        <div className="mb-3.5 grid grid-cols-3 gap-1.5">
          <label className="chip cursor-pointer justify-center gap-1.5 !px-2 !text-[13px]">
            <Camera size={14} strokeWidth={2.2} />
            Scan photo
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
      onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      onSaved={(id) => router.push(`/recipes/${id}`)}
    />
  );
}
