"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardPaste, Link2, Loader2, PencilLine, Plus, X } from "lucide-react";

/**
 * The round + in the top-right corner of Today and Library. Three ways in —
 * paste a link, paste the recipe as text, or write it yourself.
 */
export function AddRecipeButton() {
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<"link" | "text" | null>(null);
  const router = useRouter();

  const item =
    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] font-medium hover:bg-stone";

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Add a recipe"
        className="icon-btn icon-btn-dark"
      >
        <Plus size={20} strokeWidth={2.6} />
      </button>

      {open && (
        <>
          <button
            className="fixed inset-0 z-30 cursor-default"
            aria-label="Close"
            onClick={() => setOpen(false)}
          />
          <div className="absolute top-full right-0 z-40 mt-2 w-52 rounded-2xl border-[1.5px] border-rule bg-white p-1.5 shadow-[0_12px_32px_rgba(28,27,25,0.12)]">
            <button
              onClick={() => {
                setOpen(false);
                setModal("link");
              }}
              className={item}
            >
              <Link2 size={16} className="shrink-0 text-muted" />
              Paste a link
            </button>
            <button
              onClick={() => {
                setOpen(false);
                setModal("text");
              }}
              className={item}
            >
              <ClipboardPaste size={16} className="shrink-0 text-muted" />
              Paste recipe
            </button>
            <Link href="/recipes/new" className={item}>
              <PencilLine size={16} className="shrink-0 text-muted" />
              Write from scratch
            </Link>
          </div>
        </>
      )}

      {modal && (
        <PasteModal
          mode={modal}
          onClose={() => setModal(null)}
          onSubmit={(value) => {
            const param = modal === "link" ? "url" : "text";
            router.push(`/recipes/import?${param}=${encodeURIComponent(value)}`);
          }}
        />
      )}
    </div>
  );
}

/**
 * One field, one button. The import page does the actual reading — this just
 * collects what it needs without making you sit on the full import screen
 * (link input, paste box, help text) to hand over one thing.
 */
function PasteModal({
  mode,
  onClose,
  onSubmit,
}: {
  mode: "link" | "text";
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setSubmitting(true);
    onSubmit(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-white p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-tight">
            {mode === "link" ? "Paste link" : "Paste recipe"}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-faint hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        {mode === "link" ? (
          <input
            autoFocus
            type="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="https://…"
            className="field"
          />
        ) : (
          <textarea
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={8}
            placeholder="A caption, a screenshot's text, anything with the ingredients one per line."
            className="field resize-y font-mono !text-[13px] leading-relaxed"
          />
        )}

        <button
          onClick={submit}
          disabled={!value.trim() || submitting}
          className="btn btn-primary mt-3 w-full"
        >
          {submitting && <Loader2 size={14} className="animate-spin" />}
          Next
        </button>
      </div>
    </div>
  );
}
