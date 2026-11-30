import Link from "next/link";
import { ArrowLeft, Flower2 } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto my-20 max-w-md space-y-5 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--peony-accent)] text-rose-200">
        <Flower2 className="h-6 w-6" />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold text-[var(--peony-ink)]">Page not found</h1>
        <p className="text-sm text-[var(--peony-muted)]">
          The page you requested does not exist in Peonies.
        </p>
      </div>
      <Link
        href="/"
        className="inline-flex items-center gap-2 rounded-xl bg-[var(--peony-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#095754]"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to Peonies</span>
      </Link>
    </div>
  );
}
