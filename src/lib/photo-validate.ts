/**
 * What an upload really is, judged from its first bytes. The browser's
 * `file.type` is whatever the client said, and a script uploaded as
 * "image/jpeg" would be stored and served from our own bucket.
 */
export function sniffImageType(head: Uint8Array): string | null {
  const at = (i: number, s: string) =>
    [...s].every((ch, k) => head[i + k] === ch.charCodeAt(0));

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && at(1, "PNG\r\n\x1a\n")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(4, "ftyp")) {
    const brand = String.fromCharCode(...head.slice(8, 12));
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (/^(heic|heix|hevc|hevx|heim|heis)$/.test(brand)) return "image/heic";
    if (/^(mif1|msf1|heif)$/.test(brand)) return "image/heif";
  }
  return null;
}

export type UploadFile = { name: string; type: string; size: number };

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_BATCH_FILES = 10;
export const MAX_BATCH_BYTES = 40 * 1024 * 1024;
export const MAX_PHOTOS_PER_RECIPE = 50;

/** Why a batch can't be accepted (with an HTTP status), or null if it can. */
export function checkPhotoBatch(
  files: UploadFile[],
  existing: number,
): { error: string; status: number } | null {
  if (files.length > MAX_BATCH_FILES) {
    return { error: `Upload up to ${MAX_BATCH_FILES} photos at a time.`, status: 413 };
  }
  for (const file of files) {
    if (file.size > MAX_PHOTO_BYTES) {
      return { error: `${file.name} is over the 10 MB limit.`, status: 413 };
    }
  }
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_BATCH_BYTES) {
    return { error: "That's too much to upload at once.", status: 413 };
  }
  if (existing + files.length > MAX_PHOTOS_PER_RECIPE) {
    return { error: `A recipe can hold ${MAX_PHOTOS_PER_RECIPE} photos.`, status: 413 };
  }
  return null;
}
