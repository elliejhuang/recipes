"use client";

import { checkGroceries } from "@/lib/cook/actions";
import type { CookActions, CookData } from "@/lib/cook/types";
import { deckDone } from "@/lib/plan/actions";
import { CookScreen } from "./cook-screen";

const actions: CookActions = { checkGroceries, finish: deckDone };

export function CookLive({ data, closeHref }: { data: CookData; closeHref: string }) {
  return <CookScreen data={data} actions={actions} closeHref={closeHref} />;
}
