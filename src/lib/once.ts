/**
 * Runs an async action unless the previous run is still going. Pressing Enter
 * in a field that then disables itself also blurs it, which fires a second
 * submit — this makes that second one a no-op.
 */
export function singleFlight() {
  let running = false;
  return async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (running) return undefined;
    running = true;
    try {
      return await action();
    } finally {
      running = false;
    }
  };
}
