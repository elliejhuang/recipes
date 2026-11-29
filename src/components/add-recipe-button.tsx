import Link from "next/link";
import { Plus } from "lucide-react";

/** The round + in the top-right corner of Today and Library — straight to Add. */
export function AddRecipeButton() {
  return (
    <Link href="/recipes/new" aria-label="Add a recipe" className="icon-btn icon-btn-dark">
      <Plus size={18} strokeWidth={2.6} />
    </Link>
  );
}
