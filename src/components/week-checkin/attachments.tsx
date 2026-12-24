"use client";

/**
 * Add photos. Feedback r6: "one of those dotted squares with like the camera button inside. And then as you add, the
 * photo should line up there", sideways like Vinted. On a computer, images can be dropped here too.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Camera, X } from "lucide-react";
import { clsx } from "clsx";

export type Attachment = { url: string; name: string };

export function Attachments({ photos, onChange }: { photos: Attachment[]; onChange: Dispatch<SetStateAction<Attachment[]>> }) {
  const input = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);

  // The previews live in memory until she leaves the page.
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const add = (files: Iterable<File>) => {
    const next = [...files].map((f) => {
      const url = URL.createObjectURL(f);
      urls.current.add(url);
      return { url, name: f.name };
    });
    if (next.length) onChange((all) => [...all, ...next]);
  };

  const remove = (url: string) => {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
    onChange((all) => all.filter((p) => p.url !== url));
    addButton.current?.focus({ preventScroll: true });
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")));
      }}
    >
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          add(e.target.files ?? []);
          e.target.value = "";
        }}
      />
      {/* Bleeds to the screen edge, so a long row reads as something to scroll. */}
      <div data-media className="-mx-5 flex gap-2.5 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          ref={addButton}
          type="button"
          aria-label="Add photos"
          onClick={() => input.current?.click()}
          className={clsx("flex size-20 shrink-0 items-center justify-center rounded-2xl border-[1.5px] border-dashed border-[#8e8e93] text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink", over ? "bg-sky-soft" : "hover:bg-card")}
        >
          <Camera aria-hidden size={20} strokeWidth={1.75} />
        </button>
        {photos.map((p) => (
          <div key={p.url} className="relative size-20 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a file she just picked */}
            <img src={p.url} alt={p.name} className="size-full rounded-2xl bg-placeholder object-cover" />
            {/* The visible x is 22px; its tap area is the photo's whole top-right corner. */}
            <button type="button" aria-label={`Remove ${p.name}`} onClick={() => remove(p.url)} className="absolute top-0 right-0 flex size-11 items-start justify-end rounded-2xl p-1.5 focus-visible:outline-2 focus-visible:outline-ink">
              <span aria-hidden className="flex size-[22px] items-center justify-center rounded-full bg-ink text-white">
                <X size={16} strokeWidth={2.5} />
              </span>
            </button>
          </div>
        ))}
      </div>
      {photos.length > 0 && <p className="mt-2 text-[13px] leading-5 text-secondary">Add these to your Claude chat too. They can&apos;t be copied with the text.</p>}
    </div>
  );
}
