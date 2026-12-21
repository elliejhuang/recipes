import { shrinkPhoto } from "./shrink-photo";

/**
 * Uploads a recipe's cover photo. Returns what to tell the user when it
 * didn't take, or null on success. (The recipe itself is already saved by
 * then, so a failure here must be seen, not navigated away from.)
 */
export async function uploadCoverPhoto(
  recipeId: number,
  file: File,
  send: typeof fetch = fetch,
): Promise<string | null> {
  const failed = "The recipe saved, but the photo didn't upload. Save again to retry.";
  try {
    const form = new FormData();
    form.set("recipeId", String(recipeId));
    form.set("cover", "1");
    form.append("files", await shrinkPhoto(file));
    const response = await send("/api/photos", { method: "POST", body: form });
    if (response.ok) return null;
    const data = await response.json().catch(() => ({}));
    return data.error ?? failed;
  } catch {
    return failed;
  }
}

/** Stay on the editor when the photo failed, so the message can be read. */
export function leaveAfterSave(uploadError: string | null): boolean {
  return uploadError === null;
}
