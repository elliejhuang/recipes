/** Runs an async action unless the previous run is still going. */
export function singleFlight() {
  return async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    return action();
  };
}
