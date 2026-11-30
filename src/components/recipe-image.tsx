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
}: {
  src: string;
  sizes: string;
  eager?: boolean;
  className?: string;
  draggable?: boolean;
}) {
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
      className={`absolute inset-0 h-full w-full ${cls}`}
    />
  );
}
