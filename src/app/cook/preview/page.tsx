"use client";

import { CookScreen } from "@/components/voice/cook-screen";
import { fixtureCook } from "@/lib/cook/fixtures";
import type { CookActions } from "@/lib/cook/types";

// Nothing here writes anywhere: the preview is for looking and talking.
const actions: CookActions = {
  checkGroceries: async () => {},
  finish: async () => {},
};

export default function CookPreview() {
  return <CookScreen data={fixtureCook} actions={actions} preview />;
}
