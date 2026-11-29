"use client";

import { useRouter } from "next/navigation";
import { EMPTY_DRAFT, RecipeEditor } from "@/components/recipe-editor";
import type { LearnedFoods } from "@/lib/nutrition";

export function NewRecipe({
  uploadsEnabled,
  learnedFoods,
}: {
  uploadsEnabled: boolean;
  learnedFoods: LearnedFoods;
}) {
  const router = useRouter();
  return (
    <RecipeEditor
      mode="new"
      initial={EMPTY_DRAFT}
      uploadsEnabled={uploadsEnabled}
      learnedFoods={learnedFoods}
      onClose={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      onSaved={(id) => router.push(`/recipes/${id}`)}
    />
  );
}
