/**
 * Copies a message together with its photos, to paste into Claude.
 *
 * Each photo goes on the clipboard as an item of its own after the words, the way copying several photos in iOS does.
 * One item holding both would make the app being pasted into pick only one of them. Safari and the iPhone app can write
 * several items; browsers that can't (Chrome) get the words alone.
 */

/** Claude scales anything larger down to about this, so a bigger copy only takes longer. */
const MAX_EDGE = 1568;

/** The clipboard takes PNG only, whatever the photo was. */
async function toPng(url: string): Promise<Blob> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
}

/** Resolves to whether the photos went too. Rejects when nothing was copied. */
export async function copyMessage(text: string, photoUrls: string[]): Promise<boolean> {
  if (photoUrls.length > 0 && typeof ClipboardItem === "function" && typeof navigator.clipboard.write === "function") {
    try {
      // Safari only allows this inside the tap itself, so the photos go in as promises: nothing is awaited before write().
      const items = [
        new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }) }),
        ...photoUrls.map((url) => {
          const png = toPng(url);
          png.catch(() => {}); // write() reports it; this keeps it from also being an unhandled rejection
          return new ClipboardItem({ "image/png": png });
        }),
      ];
      await navigator.clipboard.write(items);
      return true;
    } catch {
      // The words matter most: copy those.
    }
  }
  await navigator.clipboard.writeText(text);
  return false;
}
