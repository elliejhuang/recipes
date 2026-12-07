import type { ClipboardEvent as ReactClipboardEvent } from "react";
import { shrinkPhoto } from "./shrink-photo";

/**
 * Reads the text in a photo or screenshot, on the device: Tesseract (open
 * source OCR) runs in the browser, so no photo leaves the phone and nothing is
 * paid for. The first scan fetches the engine and its English data (a few MB,
 * from jsDelivr); the browser caches them after that.
 *
 * Clean screenshots read almost perfectly. A photo of a page reads well when
 * it's flat, lit and square-on; curved cookbook pages and glare cost
 * accuracy, which is why whatever comes back is shown before it's used.
 */
export async function scanText(
  image: File,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  // A 12-megapixel phone photo is slow to read and no more legible than a
  // smaller one; the long edge at 2400 px keeps small print readable.
  const small = await shrinkPhoto(image, 2400);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m) => {
      if (m.status === "recognizing text") onProgress?.(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(small);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

/** The first image on the clipboard, from a paste event — a screenshot, say. */
export function pastedImage(event: ClipboardEvent | ReactClipboardEvent): File | null {
  for (const item of Array.from(event.clipboardData?.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}
