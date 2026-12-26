"use client";

import { useRef } from "react";
import { RotateCw } from "lucide-react";
import type { PhotoCrop } from "@/lib/actions";
import type { PlateName } from "@/lib/plates";
import { Rim } from "./plate";
import { RecipeImage } from "./recipe-image";

export const CENTRE: PhotoCrop = { x: 50, y: 50, zoom: 1 };
const MAX_ZOOM = 3;
const between = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * A meal photo in the circle it's shown in everywhere. Drag to place it, pinch or slide to zoom.
 * Nothing is cut from the photo itself: only the focus point and the zoom are kept.
 */
export function PhotoCropper({ src, crop, onChange, size = 208, plate, onTurn, turning = false }: {
  src: string;
  crop: PhotoCrop;
  onChange(crop: PhotoCrop): void;
  size?: number;
  /** Shows the photo on its plate, as the wheel does. */
  plate?: PlateName;
  /** A quarter turn clockwise. No button without it. */
  onTurn?(): void;
  turning?: boolean;
}) {
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  // Where the gesture began. Taken again whenever a finger lands or lifts, so nothing jumps.
  const from = useRef<{ x: number; y: number; apart: number; crop: PhotoCrop } | null>(null);

  const middle = () => {
    const all = [...fingers.current.values()];
    const x = all.reduce((sum, p) => sum + p.x, 0) / all.length;
    const y = all.reduce((sum, p) => sum + p.y, 0) / all.length;
    return { x, y, apart: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0 };
  };
  const restart = () => {
    from.current = fingers.current.size ? { ...middle(), crop } : null;
  };
  const lift = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    restart();
  };

  const photo = (
    <div
      role="img"
      aria-label="Photo in its circle. Drag to move it."
      onPointerDown={(e) => {
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.currentTarget.setPointerCapture(e.pointerId);
        restart();
      }}
      onPointerMove={(e) => {
        const start = from.current;
        if (!start || !fingers.current.has(e.pointerId)) return;
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const at = middle();
        const zoom = start.apart ? between((start.crop.zoom * at.apart) / start.apart, 1, MAX_ZOOM) : start.crop.zoom;
        // Dragging right brings in more of the photo's left side, so the focus moves the opposite way to the finger.
        const per = 100 / (size * zoom);
        onChange({ x: between(start.crop.x - (at.x - start.x) * per, 0, 100), y: between(start.crop.y - (at.y - start.y) * per, 0, 100), zoom });
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onDragStart={(e) => e.preventDefault()}
      className="meal-photo relative isolate cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
      style={{ width: size, height: size }}
    >
      <RecipeImage src={src} sizes={`${size * 2}px`} eager draggable={false} crop={crop} />
    </div>
  );

  return (
    <div className="flex w-full flex-col items-center gap-5">
      {plate ? (
        // The photo is three quarters of the plate it's on (PLATE_INSET).
        <div className="relative flex items-center justify-center overflow-hidden rounded-full" style={{ width: size / 0.75, height: size / 0.75 }}>
          <Rim name={plate} />
          {photo}
        </div>
      ) : (
        photo
      )}
      <div className="flex w-full items-center justify-center gap-3">
        <label className="flex h-11 w-full max-w-64 items-center gap-3 text-secondary">
          <span className="sr-only">Zoom</span>
          <span aria-hidden className="text-[17px] leading-5">−</span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => onChange({ ...crop, zoom: Number(e.target.value) })}
            className="h-1 min-w-0 flex-1 accent-ink"
          />
          <span aria-hidden className="text-[17px] leading-5">+</span>
        </label>
        {onTurn && (
          <button type="button" onClick={onTurn} disabled={turning} aria-label="Turn photo" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-stone text-ink hover:bg-pill disabled:opacity-40">
            <RotateCw aria-hidden size={18} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}
