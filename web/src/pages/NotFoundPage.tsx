import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-8 text-center shadow-xs">
      <p className="font-mono text-xs font-semibold uppercase tracking-wide text-teal">
        404 &middot; Page Not Found
      </p>
      <h1 className="mt-2 text-2xl font-bold text-ink">
        This route does not exist
      </h1>
      <p className="mt-2 text-sm text-ink-muted">
        Return to the Smart Home Security Camera catalog to discover products,
        compare total ownership costs, or explore the Relate graph.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white hover:bg-teal-hover"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Discover
        </Link>
        <Link
          to="/compare"
          className="inline-flex items-center rounded-lg border border-border bg-canvas px-4 py-2 text-sm font-semibold text-ink hover:bg-border/30"
        >
          Compare Products
        </Link>
      </div>
    </div>
  );
}
