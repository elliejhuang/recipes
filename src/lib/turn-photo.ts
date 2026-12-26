import type { PhotoCrop } from "./actions";

/** The same spot of the photo, once the photo has had a quarter turn clockwise. */
export const turnCrop = ({ x, y, zoom }: PhotoCrop): PhotoCrop => ({ x: 100 - y, y: x, zoom });

/**
 * A photo turned clockwise by `quarters`, as a new file. The picture itself is turned, not just how it's drawn, so it's
 * upright everywhere it's shown, Copy for Claude included. Throws when the browser can't read the photo.
 */
export async function turnPhoto(photo: Blob, quarters: number): Promise<File> {
  const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" });
  const onItsSide = quarters % 2 === 1;
  const canvas = document.createElement("canvas");
  canvas.width = onItsSide ? bitmap.height : bitmap.width;
  canvas.height = onItsSide ? bitmap.width : bitmap.height;
  const pen = canvas.getContext("2d")!;
  pen.translate(canvas.width / 2, canvas.height / 2);
  pen.rotate((quarters * Math.PI) / 2);
  pen.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
  if (!blob) throw new Error("The photo couldn't be turned.");
  return new File([blob], "turned.jpg", { type: "image/jpeg" });
}
