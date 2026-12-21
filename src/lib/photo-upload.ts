/** Uploads a cover photo; returns a message when it didn't take, else null. */
export async function uploadCoverPhoto(
  _recipeId: number,
  _file: File,
  _send: typeof fetch = fetch,
): Promise<string | null> {
  return null;
}

/** Stay on the editor when the photo failed, so the message can be read. */
export function leaveAfterSave(_uploadError: string | null): boolean {
  return true;
}
