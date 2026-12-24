/** Shown the moment a screen is opened, while its recipes are on their way. */
export default function Loading() {
  return (
    <div role="status" className="mx-auto max-w-md motion-safe:animate-pulse">
      <span className="sr-only">Loading</span>
      <div className="h-9 w-32 rounded-full bg-card" />
      <div className="mt-6 h-44 rounded-[24px] bg-card" />
      <div className="mt-3 h-44 rounded-[24px] bg-card" />
      <div className="mt-3 h-44 rounded-[24px] bg-card" />
    </div>
  );
}
