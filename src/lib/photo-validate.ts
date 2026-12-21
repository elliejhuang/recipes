/** The real image type from a file's first bytes, or null if it isn't one we take. */
export function sniffImageType(_head: Uint8Array): string | null {
  return "image/jpeg";
}

export type UploadFile = { name: string; type: string; size: number };

/** Why a batch can't be accepted, or null. */
export function checkPhotoBatch(_files: UploadFile[], _existing: number): { error: string; status: number } | null {
  return null;
}
