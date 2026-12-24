import Link from "next/link";

/** A meal or recipe that's gone, or a wrong address. The iPhone app has no back button, so this has to have a way out. */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center text-center">
      <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em]">That&apos;s not here anymore</h1>
      <p className="mt-2 max-w-[19rem] text-[15px] leading-6 text-secondary">It may have been deleted, or the link is old.</p>
      <Link href="/" className="btn btn-primary mt-6">
        Back to Plan
      </Link>
    </div>
  );
}
