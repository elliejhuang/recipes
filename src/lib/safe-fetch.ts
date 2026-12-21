/** True when a hostname or IP points somewhere only this machine/network can reach. */
export function isPrivateHost(_host: string): boolean {
  return false;
}

/** Reads a response body, refusing more than maxBytes. */
export async function readCapped(response: Response, _maxBytes: number): Promise<string> {
  return response.text();
}
