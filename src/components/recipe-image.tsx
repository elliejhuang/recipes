import Image from "next/image";

const SUPABASE_HOST = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : null;

function isOwnPhoto(src: string) {
  try {
    return SUPABASE_HOST !== null && new URL(src).hostname === SUPABASE_HOST;
  } catch {
    return false;
  }
}

/** Where to crop: a focus point in percent of the image, and a zoom (1 = fill). */
export type Crop = { x: number; y: number; zoom?: number };

/** The crop as styles: the focus point stays put as the photo zooms around it. */
export function cropStyle(crop?: Crop): React.CSSProperties | undefined {
  if (!crop) return undefined;
  const at = `${crop.x}% ${crop.y}%`;
  const zoom = crop.zoom ?? 1;
  return {
    objectPosition: at,
    ...(zoom !== 1 ? { transform: `scale(${zoom})`, transformOrigin: at } : {}),
  };
}

/**
 * A recipe photo that fills its (positioned) box. Your own uploads are resized
 * by the image optimizer to fit `sizes`; a site's image, or a local preview
 * blob, is shown as-is.
 */
export function RecipeImage({
  src,
  sizes,
  eager = false,
  className = "",
  draggable,
  crop,
}: {
  src: string;
  sizes: string;
  eager?: boolean;
  className?: string;
  draggable?: boolean;
  crop?: Crop;
}) {
  const style = cropStyle(crop);
  const cls = `object-cover ${className}`;
  if (isOwnPhoto(src)) {
    return (
      <Image
        src={src}
        alt=""
        fill
        sizes={sizes}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        draggable={draggable}
        className={cls}
        style={style}
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      draggable={draggable}
      style={style}
      className={`absolute inset-0 h-full w-full ${cls}`}
    />
  );
}
