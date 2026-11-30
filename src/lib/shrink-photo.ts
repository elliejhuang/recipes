/**
 * Scales a phone photo down to at most `maxEdge` pixels on its long side and
 * re-encodes it as JPEG before upload — a 4 MB original becomes a few hundred
 * KB, which uploads faster and loads faster everywhere it's shown. Anything
 * the browser can't decode (e.g. HEIC outside Safari) is sent untouched.
 */
export async function shrinkPhoto(file: File, maxEdge = 2000): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
