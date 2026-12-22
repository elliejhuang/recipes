"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, MoreHorizontal, Plus, Search, X } from "lucide-react";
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

const TOAST_MS = 8000;
const SWIPE_PX = 88;

export function GroceryLists({
  lists,
  initialOpenId = null,
  actions = REAL,
}: {
  lists: GroceryListWithItems[];
  initialOpenId?: number | null;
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
        actions={actions}
        // Straight in from the basket: back goes home. From the index: back to the index.
        backHref={open.id === initialOpenId ? "/" : undefined}
        onBack={() => setOpenId(null)}
      />
    );
  }

  return (
    <div className="pb-28">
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

/** Rows grouped under their aisle (the item's `detail`), in the order they first appear. */
function groupByAisle(items: Item[]) {
  const groups: { aisle: string | null; items: Item[] }[] = [];
  for (const item of items) {
    const aisle = item.detail?.trim() || null;
    let g = groups.find((x) => x.aisle === aisle);
    if (!g) {
      g = { aisle, items: [] };
      groups.push(g);
    }
    g.items.push(item);
  }
  // Items with no aisle (typed by hand) first, without a header.
  return groups.sort((a, b) => Number(b.aisle === null) - Number(a.aisle === null));
}

function SingleList({
  list,
  actions,
  backHref,
  onBack,
}: {
  list: GroceryListWithItems;
  actions: GroceryActions;
  backHref?: string;
  onBack(): void;
}) {
  const [draft, setDraft] = useState("");
  const shownName = humanListName(list.name);
  const [name, setName] = useState(shownName);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState<Set<number>>(new Set());
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const toastSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Where focus should land once a removal / undo has re-rendered: a Remove button by id (or name, after a restore) or the toast's Undo.
  const refocus = useRef<{ id?: number; name?: string; undo?: boolean } | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (menu) menuRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [menu]);

  useEffect(() => {
    const r = refocus.current;
    if (!r || !rootRef.current) return;
    const root = rootRef.current;
    const btns = [...root.querySelectorAll<HTMLElement>("[data-remove-id]")];
    const el = r.undo
      ? toast?.undo
        ? root.querySelector<HTMLElement>("[data-undo]")
        : null
      : (btns.find((b) => b.dataset.removeId === String(r.id)) ?? btns.find((b) => b.dataset.removeName === r.name));
    if (el) {
      el.focus();
      refocus.current = null;
    }
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((c) => (c?.id === toast.id ? null : c)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const items = list.items.filter((i) => !gone.has(i.id));
  const isChecked = (i: Item) => ticks[i.id] ?? i.checked;
  const checked = items.filter(isChecked).length;
  const left = items.length - checked;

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

  const remove = (item: Item) => {
    // Keyboard removal from Edit mode: keep focus on something real instead of dropping to <body>.
    const active = document.activeElement as HTMLElement | null;
    const wasEditing = !!active?.dataset.removeId;
    if (wasEditing) {
      const btns = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-remove-id]") ?? [])];
      const i = btns.findIndex((b) => b.dataset.removeId === String(item.id));
      const to = btns[i + 1] ?? btns[i - 1];
      refocus.current = to ? { id: Number(to.dataset.removeId) } : { undo: true };
    }
    setGone((g) => new Set(g).add(item.id));
    startTransition(() => void actions.remove(item.id));
    setToast({
      id: ++toastSeq.current,
      text: `Removed ${item.name}`,
      undo: () => {
        setToast(null);
        if (wasEditing) refocus.current = { id: item.id, name: item.name };
        setGone((g) => {
          const n = new Set(g);
          n.delete(item.id);
          return n;
        });
        // Back in the database as a new row; the old one is gone for good.
        startTransition(
          () =>
            void actions.restore(list.id, {
              name: item.name,
              quantity: item.quantity,
              unit: item.unit,
              checked: isChecked(item),
              position: item.position,
              detail: item.detail,
              isManual: item.isManual,
            }),
        );
      },
    });
  };

  return (
    <section ref={rootRef} className="pb-28">
      <div className="flex items-center justify-between">
        {backHref ? (
          <Link href={backHref} aria-label="Back to meal plan" className="icon-btn">
            <ChevronLeft size={20} strokeWidth={1.75} />
          </Link>
        ) : (
          <button type="button" onClick={onBack} aria-label="Back to lists" className="icon-btn">
            <ChevronLeft size={20} strokeWidth={1.75} />
          </button>
        )}
        <div
          className="relative flex items-center gap-1"
          onKeyDown={(e) => {
            if (e.key === "Escape" && menu) {
              setMenu(false);
              moreRef.current?.focus();
            }
          }}
          onBlur={(e) => {
            if (menu && !e.currentTarget.contains(e.relatedTarget as Node | null)) setMenu(false);
          }}
        >
          {editing && (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="fade-in h-11 rounded-full bg-ink px-4 text-[15px] leading-5 font-medium text-white hover:bg-black/80"
            >
              Done
            </button>
          )}
          <button
            ref={moreRef}
            type="button"
            onClick={() => setMenu(!menu)}
            aria-label="More"
            aria-expanded={menu}
            className="inline-flex size-11 items-center justify-center rounded-full hover:bg-stone"
          >
            <MoreHorizontal size={20} strokeWidth={1.75} />
          </button>
          {menu && (
            <>
              <div aria-hidden className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div ref={menuRef} className="fade-in absolute top-12 right-0 z-20 w-48 overflow-hidden rounded-[20px] border border-black/[0.06] bg-white shadow-[0_8px_32px_rgba(0,0,0,0.08)]">
                <MenuItem
                  onClick={() => {
                    setEditing(true);
                    setMenu(false);
                  }}
                >
                  Edit
                </MenuItem>
                {checked > 0 && (
                  <MenuItem
                    onClick={() => {
                      setMenu(false);
                      startTransition(() => void actions.clearChecked(list.id));
                    }}
                  >
                    Clear {checked} done
                  </MenuItem>
                )}
                {!list.isAuto && (
                  <MenuItem
                    onClick={() => {
                      setMenu(false);
                      if (confirm(`Delete the "${shownName}" list?`)) {
                        startTransition(async () => {
                          await actions.deleteList(list.id);
                          onBack();
                        });
                      }
                    }}
                  >
                    Delete list
                  </MenuItem>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {list.isAuto ? (
        <h1 className="mt-4 text-[28px] leading-9 font-medium tracking-[-0.02em]">{shownName}</h1>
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
          className="mt-4 h-11 w-full border-none bg-transparent p-0 text-[28px] leading-9 font-medium tracking-[-0.02em] outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 rounded-sm"
        />
      )}
      <p className="mb-4 text-[13px] leading-5 text-secondary tabular-nums">{left} to buy</p>

      {groupByAisle(items).map((group) => (
        <div key={group.aisle ?? "other"} className="mb-4">
          {group.aisle && <h2 className="px-1 pb-1 text-[13px] leading-5 font-medium text-secondary">{group.aisle}</h2>}
          <ul>
            {group.items.map((item) => (
              <Row
                key={`${item.id}:${item.name}`}
                item={item}
                checked={isChecked(item)}
                editing={editing}
                onToggle={() => toggle(item)}
                onRemove={() => remove(item)}
                onRename={(n) => startTransition(() => void actions.rename(item.id, n))}
              />
            ))}
          </ul>
        </div>
      ))}

      {added.map((a) => (
        <p key={a} className="px-1 py-3 text-[15px] leading-6 text-secondary">
          {a}
        </p>
      ))}

      {/* Always-present final row, the way a checklist works. */}
      <div className="flex min-h-12 items-center gap-3 px-1">
        <Plus size={20} strokeWidth={1.75} className="shrink-0 text-faint" />
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add(true);
          }}
          onBlur={() => add(false)}
          placeholder="Add an item"
          className="h-12 min-w-0 flex-1 border-none bg-transparent p-0 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 rounded-sm"
        />
      </div>

      {items.length === 0 && !list.isAuto && (
        <p className="mt-4 text-[13px] leading-5 text-secondary">Empty. Type above and press return.</p>
      )}

      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(1.75rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-5"
      >
        {toast && (
          <div
            key={toast.id}
            className="wheel-fade pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-ink py-1 pr-1 pl-5 text-white shadow-[0_8px_32px_rgba(0,0,0,0.16)]"
          >
            <span className="truncate text-[15px] leading-5">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                data-undo
                onClick={toast.undo}
                className="h-11 shrink-0 rounded-full px-4 text-[15px] font-medium text-white hover:bg-white/15"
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

function MenuItem({ onClick, children }: { onClick(): void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12 w-full items-center px-4 text-left text-[15px] font-medium text-ink hover:bg-card"
    >
      {children}
    </button>
  );
}

function Row({
  item,
  checked,
  editing,
  onToggle,
  onRemove,
  onRename,
}: {
  item: Item;
  checked: boolean;
  editing: boolean;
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
  const line = clsx("min-w-0 flex-1 truncate text-[15px] leading-6", checked ? "text-secondary line-through" : "text-ink");

  if (editing) {
    return (
      <li className="flex min-h-12 items-center gap-2 border-b border-black/[0.06] px-1 last:border-b-0">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (!name.trim()) setName(item.name);
            else if (name !== item.name) onRename(name);
          }}
          aria-label="Item"
          className="h-12 min-w-0 flex-1 border-none bg-transparent p-0 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 rounded-sm"
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name}`}
          data-remove-id={item.id}
          data-remove-name={item.name}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-secondary hover:bg-stone"
        >
          <X size={20} strokeWidth={1.75} />
        </button>
      </li>
    );
  }

  return (
    <li
      className="border-b border-black/[0.06] last:border-b-0"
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
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={() => {
          if (swiped.current) return;
          onToggle();
        }}
        className="flex min-h-12 w-full touch-pan-y items-center gap-3 px-1 text-left hover:bg-card"
        style={{ transform: `translateX(${dx}px)`, transition: dx === 0 ? "transform 200ms ease-out" : "none" }}
      >
        <span
          aria-hidden
          className={clsx(
            "flex size-6 shrink-0 items-center justify-center rounded-full border",
            checked ? "border-ink bg-ink text-white" : "border-strong",
          )}
        >
          {checked && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          )}
        </span>
        <span className={line}>{item.name}</span>
        {amount && (
          <span className={clsx("shrink-0 text-[15px] tabular-nums", checked ? "text-secondary line-through" : "text-secondary")}>
            {amount}
          </span>
        )}
      </button>
    </li>
  );
}
