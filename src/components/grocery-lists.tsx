"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, Plus, Search, X } from "lucide-react";
import { clsx } from "clsx";
import {
  addGroceryItem,
  clearCheckedItems,
  createGroceryList,
  deleteGroceryItem,
  deleteGroceryList,
  renameGroceryItem,
  renameGroceryList,
  toggleGroceryItem,
} from "@/lib/actions";
import { restoreGroceryItem, type RestoredItem } from "@/lib/grocery-actions";
import { humanListName } from "@/components/deck/format";
import type { GroceryListWithItems } from "@/lib/queries";
import { TOAST_MS } from "@/lib/toast";
import { formatMeasure } from "@/lib/units";

type Item = GroceryListWithItems["items"][number];

export type GroceryActions = {
  add(listId: number, text: string): Promise<void>;
  toggle(id: number, checked: boolean): Promise<void>;
  rename(id: number, name: string): Promise<void>;
  remove(id: number): Promise<void>;
  restore(listId: number, item: RestoredItem): Promise<void>;
  clearChecked(listId: number): Promise<void>;
  renameList(id: number, name: string): Promise<void>;
  deleteList(id: number): Promise<void>;
  createList(name: string): Promise<number>;
};

const REAL: GroceryActions = {
  add: addGroceryItem,
  toggle: toggleGroceryItem,
  rename: renameGroceryItem,
  remove: deleteGroceryItem,
  restore: restoreGroceryItem,
  clearChecked: clearCheckedItems,
  renameList: renameGroceryList,
  deleteList: deleteGroceryList,
  createList: createGroceryList,
};

const SWIPE_PX = 88;

export function GroceryLists({
  lists,
  initialOpenId = null,
  weekListId = null,
  actions = REAL,
}: {
  lists: GroceryListWithItems[];
  initialOpenId?: number | null;
  /** This week's list, the one Claude filled: it shows her own items apart. */
  weekListId?: number | null;
  actions?: GroceryActions;
}) {
  const [openId, setOpenId] = useState<number | null>(initialOpenId);
  const [query, setQuery] = useState("");
  const [, startTransition] = useTransition();

  const matching = query.trim()
    ? lists.filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase()))
    : lists;
  // Lists with something left to buy first; finished or empty ones after. Stable otherwise.
  const toBuy = (l: (typeof lists)[number]) => l.items.some((i) => !i.checked);
  const visible = [...matching.filter(toBuy), ...matching.filter((l) => !toBuy(l))];
  const open = lists.find((l) => l.id === openId);

  if (open) {
    return (
      <SingleList
        key={open.id}
        list={open}
        planned={open.id === weekListId}
        actions={actions}
        // Feedback r1: no back arrow on the list you land on from the tab; only a list opened from the index gets a way back to it.
        onBack={open.id === initialOpenId ? undefined : () => setOpenId(null)}
      />
    );
  }

  return (
    <div>
      <Link href="/" aria-label="Back to meal plan" className="icon-btn">
        <ChevronLeft size={20} strokeWidth={1.75} />
      </Link>
      <h1 className="mt-4 mb-4 text-[28px] leading-9 font-medium tracking-[-0.02em]">Groceries</h1>

      <div className="relative mb-5">
        <Search
          size={20}
          strokeWidth={1.75}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search grocery lists…"
          className="field !pl-11"
        />
        {query && (
          <button
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-1 inline-flex size-11 -translate-y-1/2 items-center justify-center text-faint hover:text-ink"
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        )}
      </div>

      <ul className="overflow-hidden rounded-[20px] border border-black/[0.06]">
        {visible.map((list) => {
          const outstanding = list.items.filter((i) => !i.checked).length;
          return (
            <li key={list.id} className="flex items-center border-b border-black/[0.06] last:border-b-0">
              <button
                onClick={() => setOpenId(list.id)}
                className="h-12 min-w-0 flex-1 truncate px-4 text-left text-[15px] font-medium text-ink hover:bg-card"
              >
                {humanListName(list.name)}
              </button>
              <span className="shrink-0 pr-4 text-[13px] text-secondary tabular-nums">{outstanding} to buy</span>
            </li>
          );
        })}
        {!query && (
          <li>
            <button
              onClick={() =>
                startTransition(async () => {
                  const id = await actions.createList("New list");
                  setOpenId(id);
                })
              }
              className="flex h-12 w-full items-center gap-2 px-4 text-left text-[15px] font-medium text-secondary hover:bg-card"
            >
              <Plus size={20} strokeWidth={1.75} />
              New list
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Without an aisle first, then by aisle (the item's `detail`) in the order the aisles first appear. No headings. */
function inOrder(items: Item[]) {
  const aisle = (i: Item) => i.detail?.trim() || "";
  const seen = ["", ...new Set(items.map(aisle).filter(Boolean))];
  return [...items].sort((a, b) => seen.indexOf(aisle(a)) - seen.indexOf(aisle(b)));
}

/** Everything Claude lists has an aisle (importWeek); what she types never does. */
const isOwn = (i: Item) => !i.detail;

function SingleList({
  list,
  planned,
  actions,
  onBack,
}: {
  list: GroceryListWithItems;
  planned: boolean;
  actions: GroceryActions;
  onBack?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const shownName = humanListName(list.name);
  const [name, setName] = useState(shownName);
  const [gone, setGone] = useState<Set<number>>(new Set());
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const toastSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((c) => (c?.id === toast.id ? null : c)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const items = list.items.filter((i) => !gone.has(i.id));
  const isChecked = (i: Item) => ticks[i.id] ?? i.checked;
  // Feedback r8: "separate the grocery list into 2 sections": Claude's for this week, then her own.
  const claudes = planned ? items.filter((i) => !isOwn(i)) : [];
  const own = planned ? items.filter(isOwn) : items;
  const clearable = planned ? claudes : items;

  /** `keepTyping` only from return: after a tap elsewhere, pulling focus back would raise the keyboard again. */
  const add = (keepTyping: boolean) => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setAdded((a) => [...a, text]);
    startTransition(async () => {
      await actions.add(list.id, text);
      setAdded((a) => a.filter((x) => x !== text));
      if (keepTyping) inputRef.current?.focus();
    });
  };

  const toggle = (item: Item) => {
    const next = !isChecked(item);
    setTicks((t) => ({ ...t, [item.id]: next }));
    startTransition(() => void actions.toggle(item.id, next));
  };

  const asRestored = (item: Item): RestoredItem => ({
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    checked: isChecked(item),
    position: item.position,
    detail: item.detail,
    isManual: item.isManual,
  });
  const unhide = (ids: number[]) =>
    setGone((g) => {
      const n = new Set(g);
      ids.forEach((id) => n.delete(id));
      return n;
    });

  const remove = (item: Item) => {
    setGone((g) => new Set(g).add(item.id));
    startTransition(() => void actions.remove(item.id));
    setToast({
      id: ++toastSeq.current,
      text: `Removed ${item.name}`,
      undo: () => {
        setToast(null);
        unhide([item.id]);
        // Back in the database as a new row; the old one is gone for good.
        startTransition(() => void actions.restore(list.id, asRestored(item)));
      },
    });
  };

  // Feedback r1: Clear empties the list (replaces the More menu); Undo in the toast puts everything back.
  // Feedback r8: on this week's list that means Claude's items; hers stay.
  const clearAll = () => {
    if (!clearable.length) return;
    const gone1 = clearable;
    setGone((g) => new Set([...g, ...gone1.map((i) => i.id)]));
    startTransition(() => void Promise.all(gone1.map((i) => actions.remove(i.id))));
    setToast({
      id: ++toastSeq.current,
      text: `Cleared ${gone1.length} item${gone1.length === 1 ? "" : "s"}`,
      undo: () => {
        setToast(null);
        unhide(gone1.map((i) => i.id));
        startTransition(() => void (async () => { for (const i of gone1) await actions.restore(list.id, asRestored(i)); })());
      },
    });
  };

  const rowProps = { isChecked, onToggle: toggle, onRemove: remove, onRename: (i: Item, n: string) => startTransition(() => void actions.rename(i.id, n)) };

  return (
    // Feedback r1: a blue page (bleeding to the screen edges) with the list on a white rounded sheet.
    // Feedback r5: less space on top, more at the sides (16px both, beyond the safe area).
    <section data-ground="sky" className="relative -mx-5 -mt-[calc(1.25rem+env(safe-area-inset-top))] -mb-(--page-bottom) min-h-dvh bg-sky-soft px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-(--page-bottom) before:absolute before:inset-y-0 before:left-1/2 before:-z-10 before:w-screen before:-translate-x-1/2 before:bg-sky-soft sm:-mt-8 sm:pt-4">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Back to lists" className="icon-btn mb-2">
          <ChevronLeft size={20} strokeWidth={1.75} />
        </button>
      )}
      <div className="rounded-[28px] bg-white px-5 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {list.isAuto ? (
              <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em]">{shownName}</h1>
            ) : (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  // A blank name isn't saved, so don't leave a blank title on screen either.
                  if (!name.trim()) setName(shownName);
                  else if (name !== shownName) startTransition(() => void actions.renameList(list.id, name));
                }}
                aria-label="List name"
                className="h-9 w-full rounded-sm border-none bg-transparent p-0 text-[28px] leading-9 font-medium tracking-[-0.02em] outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
              />
            )}
          </div>
          {/* Feedback r5: a quiet text button; the pill made the header heavy. Still 44px. */}
          <button
            type="button"
            onClick={clearAll}
            disabled={!clearable.length}
            className="-mr-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-btn px-2 text-[15px] leading-5 font-medium text-secondary hover:text-ink disabled:opacity-40"
          >
            Clear
          </button>
        </div>

        {claudes.length > 0 && <Rows items={claudes} {...rowProps} />}
        {planned && <h2 className="mt-6 text-[17px] leading-6 font-medium">My items</h2>}
        {own.length > 0 && <Rows items={own} {...rowProps} />}
        {added.map((a) => (
          <p key={a} className="flex h-11 items-center pl-[38px] text-[15px] leading-6 text-secondary">
            {a}
          </p>
        ))}

        {/* Feedback r8: "I would do C": the blank line sits at the end, like the next line of a list. */}
        <div className="flex items-center gap-3.5">
          <span
            aria-hidden
            data-add-bullet
            onClick={() => inputRef.current?.focus()}
            className="size-6 shrink-0 rounded-full border border-strong"
          />
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add(true);
            }}
            onBlur={() => add(false)}
            // Feedback r1: kept distinct from the row fields, which are all named "Item".
            aria-label="Add to list"
            className="h-11 min-w-0 flex-1 rounded-sm border-none bg-transparent p-0 text-[15px] outline-none placeholder:text-secondary focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
          />
        </div>

        {!planned && items.length === 0 && added.length === 0 && (
          <p className="mt-4 text-[13px] leading-5 text-secondary">Nothing here yet. Tap the circle to add something.</p>
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(7.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-5"
      >
        {toast && (
          <div
            key={toast.id}
            className="wheel-fade pointer-events-auto flex max-w-full items-center gap-3 rounded-toast bg-ink py-1 pr-1 pl-5 text-white shadow-[0_8px_32px_rgba(0,0,0,0.16)]"
          >
            <span className="truncate text-[15px] leading-5">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                data-undo
                onClick={toast.undo}
                className="h-11 shrink-0 rounded-btn px-4 text-[15px] font-medium text-white hover:bg-white/15"
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * One plain list. What you're buying in the same aisle sits together, checked items go last.
 * Feedback r5: the 24px dot lines up with the title; its 44px target hangs into the padding.
 */
function Rows({ items, isChecked, onToggle, onRemove, onRename }: { items: Item[]; isChecked(i: Item): boolean; onToggle(i: Item): void; onRemove(i: Item): void; onRename(i: Item, name: string): void }) {
  return (
    <ul className="-mx-2.5">
      {inOrder(items)
        .sort((a, b) => Number(isChecked(a)) - Number(isChecked(b)))
        .map((item) => (
          <Row key={`${item.id}:${item.name}`} item={item} checked={isChecked(item)} onToggle={() => onToggle(item)} onRemove={() => onRemove(item)} onRename={(n) => onRename(item, n)} />
        ))}
    </ul>
  );
}

/**
 * Feedback r1: the round dot is the checkbox, the name is a text field you edit in place, and a left swipe deletes
 * (a "Delete" reveal sits behind the row).
 */
function Row({
  item,
  checked,
  onToggle,
  onRemove,
  onRename,
}: {
  item: Item;
  checked: boolean;
  onToggle(): void;
  onRemove(): void;
  onRename(name: string): void;
}) {
  const [name, setName] = useState(item.name);
  const [dx, setDx] = useState(0);
  const swipe = useRef<{ id: number; x: number; y: number; live: boolean } | null>(null);
  const swiped = useRef(false);

  // "butter (¾ cup)": the thing you're looking for on the shelf leads, the amount follows.
  const amount = formatMeasure(item.quantity, item.unit);

  return (
    <li
      className="relative overflow-hidden"
      onPointerDown={(e) => {
        swiped.current = false;
        swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, live: false };
      }}
      onPointerMove={(e) => {
        const s = swipe.current;
        if (!s || s.id !== e.pointerId) return;
        const mx = e.clientX - s.x;
        const my = e.clientY - s.y;
        if (!s.live) {
          if (Math.abs(mx) < 10 || Math.abs(mx) < Math.abs(my) * 1.5) return;
          s.live = true;
          // A press on the name puts the cursor in it; once it's a swipe, its outline would trail beside Delete.
          if (e.currentTarget.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        setDx(Math.min(0, mx));
      }}
      onPointerUp={() => {
        const s = swipe.current;
        swipe.current = null;
        if (s?.live) {
          swiped.current = true;
          if (dx < -SWIPE_PX) onRemove();
          setDx(0);
        }
      }}
      onPointerCancel={() => {
        swipe.current = null;
        setDx(0);
      }}
    >
      {dx < 0 && (
        // Feedback r9: a pill with a gap before the row, like every other shape here; it was a square black block.
        // Feedback r1: the Delete reveal fills the gap the row leaves as it slides (the row itself stays transparent, so the sheet reads as one white surface).
        <div aria-hidden className="absolute inset-y-0.5 right-2.5 flex items-center justify-center overflow-hidden rounded-btn-sm bg-ink text-[15px] font-medium text-white" style={{ width: Math.max(0, -dx - 18) }}>
          Delete
        </div>
      )}
      <div
        // Feedback r5: 44px rows, down from 64.
        className="relative flex h-11 touch-pan-y items-center gap-1"
        style={{ transform: `translateX(${dx}px)`, transition: dx === 0 ? "transform 200ms ease-out" : "none" }}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={item.name}
          onClick={() => {
            if (swiped.current) return;
            onToggle();
          }}
          className="flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-ink"
        >
          <span
            aria-hidden
            className={clsx(
              "flex size-6 items-center justify-center rounded-full border transition-colors",
              checked ? "border-ink bg-ink text-white" : "border-strong",
            )}
          >
            {checked && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m5 12.5 4.5 4.5L19 7.5" />
              </svg>
            )}
          </span>
        </button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (!name.trim()) setName(item.name);
            else if (name !== item.name) onRename(name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            // Keyboard path to delete: Backspace in an empty field.
            else if (e.key === "Backspace" && name === "") onRemove();
          }}
          aria-label="Item"
          className={clsx(
            "h-11 min-w-0 flex-1 rounded-sm border-none bg-transparent p-0 text-[15px] leading-6 text-ellipsis outline-none focus-visible:ring-2 focus-visible:ring-ink",
            checked ? "text-secondary line-through" : "text-ink",
          )}
        />
        {amount && (
          <span className={clsx("shrink-0 pr-2.5 pl-2 text-[15px] tabular-nums", checked ? "text-secondary line-through" : "text-secondary")}>
            {amount}
          </span>
        )}
      </div>
    </li>
  );
}
