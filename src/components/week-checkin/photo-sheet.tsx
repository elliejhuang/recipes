"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { useFocusTrap } from "@/components/deck/use-focus-trap";
import { CENTRED, MAX_ZOOM, drawn, keepFull, zoomAt, type RoundCrop, type Size } from "@/lib/photo-crop";

const SIDE = 256; // px of the stored square photo
const SOURCE = 800; // px: the long edge of the uncropped copy kept for adjusting later
const CIRCLE = 0.88; // of the stage's width

export type PhotoSource = { src: string; crop: RoundCrop };

async function load(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  if (!img.naturalWidth) throw new Error("No image");
  return img;
}

function canvas(width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(width);
  c.height = Math.round(height);
  const cx = c.getContext("2d");
  if (!cx) throw new Error("No canvas");
  cx.fillStyle = "#fff"; // JPEG has no transparency: without this it turns black
  cx.fillRect(0, 0, c.width, c.height);
  cx.imageSmoothingQuality = "high";
  return { c, cx };
}

/** The picked file as a JPEG data URL small enough to keep. It never leaves the device. */
export async function readPhoto(file: File): Promise<PhotoSource> {
  const url = URL.createObjectURL(file);
  try {
    const img = await load(url);
    const scale = Math.min(1, SOURCE / Math.max(img.naturalWidth, img.naturalHeight));
    const { c, cx } = canvas(img.naturalWidth * scale, img.naturalHeight * scale);
    cx.drawImage(img, 0, 0, c.width, c.height);
    return { src: c.toDataURL("image/jpeg", 0.8), crop: CENTRED };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function cropped({ src, crop }: PhotoSource): Promise<string> {
  const img = await load(src);
  const d = drawn({ width: img.naturalWidth, height: img.naturalHeight }, crop.zoom);
  const { c, cx } = canvas(SIDE, SIDE);
  cx.drawImage(img, (0.5 + crop.x - d.width / 2) * SIDE, (0.5 + crop.y - d.height / 2) * SIDE, d.width * SIDE, d.height * SIDE);
  return c.toDataURL("image/jpeg", 0.85);
}

/** The profile photo in a bottom sheet: drag to move it, pinch or slide to zoom, then save. */
export function PhotoSheet({ source, onPickAnother, onSave, onClose }: { source: PhotoSource; onPickAnother(): void; onSave(photo: string, source: PhotoSource): void; onClose(): void }) {
  const [crop, setCrop] = useState(source.crop);
  const [size, setSize] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  useFocusTrap(panel);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** The fingers' middle, in circle widths from the circle's middle, and how far apart they are. */
  const grip = () => {
    const box = stage.current!.getBoundingClientRect();
    const all = [...fingers.current.values()];
    const [a, b] = [all[0], all[1] ?? all[0]];
    const unit = box.width * CIRCLE;
    return {
      x: ((a.x + b.x) / 2 - box.left - box.width / 2) / unit,
      y: ((a.y + b.y) / 2 - box.top - box.height / 2) / unit,
      apart: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };

  const d = size && drawn(size, crop.zoom);
  const nudge = (x: number, y: number) => size && setCrop((c) => keepFull(size, { ...c, x: c.x + x, y: c.y + y }));

  return (
    <div className="fixed inset-0 z-40">
      <div aria-hidden onClick={onClose} className="fade-in absolute inset-0 bg-white/60 backdrop-blur-sm" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Edit photo"
        tabIndex={-1}
        className="sheet-up absolute inset-x-0 bottom-0 mx-auto max-h-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-6 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(0,0,0,0.12)] outline-none"
      >
        <div className="flex min-h-11 items-center justify-between">
          <h2 className="text-[20px] leading-7 font-medium text-ink">Edit photo</h2>
          <button type="button" onClick={onClose} aria-label="Close without saving" className="icon-btn -mr-2">
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div
          ref={stage}
          data-photo-stage
          role="group"
          aria-label="Photo. Drag to move it, pinch to zoom."
          tabIndex={0}
          onKeyDown={(e) => {
            const by = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key];
            if (!by) return;
            e.preventDefault();
            nudge(by[0], by[1]);
          }}
          onPointerDown={(e) => {
            if (fingers.current.size >= 2) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }}
          onPointerMove={(e) => {
            if (!size || !fingers.current.has(e.pointerId)) return;
            const was = grip();
            fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const now = grip();
            setCrop((c) => {
              const zoomed = was.apart ? zoomAt(size, c, (c.zoom * now.apart) / was.apart, was) : c;
              return keepFull(size, { ...zoomed, x: zoomed.x + now.x - was.x, y: zoomed.y + now.y - was.y });
            });
          }}
          onPointerUp={(e) => fingers.current.delete(e.pointerId)}
          onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
          onWheel={(e) => {
            const by = Math.exp(-e.deltaY / 300);
            if (size) setCrop((c) => zoomAt(size, c, c.zoom * by));
          }}
          onDragStart={(e) => e.preventDefault()}
          className="relative mx-auto mt-3 aspect-square w-full max-w-[min(20rem,45dvh)] cursor-grab touch-none overflow-hidden rounded-[28px] bg-card select-none focus-visible:outline-2 focus-visible:outline-ink active:cursor-grabbing"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL kept on this device */}
          <img
            src={source.src}
            alt=""
            draggable={false}
            onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
            className="pointer-events-none absolute max-w-none"
            style={d ? {
              width: `${d.width * CIRCLE * 100}%`,
              height: `${d.height * CIRCLE * 100}%`,
              left: `${(0.5 + (crop.x - d.width / 2) * CIRCLE) * 100}%`,
              top: `${(0.5 + (crop.y - d.height / 2) * CIRCLE) * 100}%`,
            } : { opacity: 0 }}
          />
          {/* What falls outside the circle is dimmed. */}
          <span aria-hidden className="pointer-events-none absolute rounded-full shadow-[0_0_0_999px_rgba(255,255,255,0.72)]" style={{ inset: `${((1 - CIRCLE) / 2) * 100}%` }} />
        </div>

        <label className="mx-auto mt-4 flex h-11 max-w-80 items-center gap-3 text-secondary">
          <Minus aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
          <input
            type="range"
            aria-label="Zoom"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => size && setCrop(zoomAt(size, crop, Number(e.target.value)))}
            className="h-11 min-w-0 flex-1 accent-grape"
          />
          <Plus aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        </label>

        {failed && <p role="alert" className="mt-2 text-center text-[13px] leading-5 text-warn">Couldn’t save that photo. Try another one.</p>}

        <div className="mt-4 flex gap-3">
          <button type="button" onClick={onPickAnother} className="h-12 flex-1 rounded-full bg-stone text-[15px] font-medium text-ink hover:bg-pill">
            Choose another
          </button>
          <button
            type="button"
            disabled={!size}
            onClick={() => {
              const next = { src: source.src, crop };
              cropped(next).then((photo) => onSave(photo, next), () => setFailed(true));
            }}
            className="h-12 flex-1 rounded-full bg-ink text-[15px] font-medium text-white hover:bg-black/80 disabled:opacity-50"
          >
            Save photo
          </button>
        </div>
      </div>
    </div>
  );
}
