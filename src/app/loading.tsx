/** Shown the moment a screen is opened, while its recipes are on their way. Laid out like Plan, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <div role="status" className="mx-auto max-w-md motion-safe:animate-pulse">
      <span className="sr-only">Loading</span>
      <div className="flex h-11 items-center">
        <div className="h-9 w-32 rounded-full bg-card" />
      </div>
      <div className="mt-6 ml-1 h-5 w-28 rounded-full bg-card" />
      <div className="mt-3 h-44 rounded-[24px] bg-card" />
      <div className="mt-3 h-44 rounded-[24px] bg-card" />
      <div className="mt-3 h-44 rounded-[24px] bg-card" />
    </div>
  );
}
