import { useRouter } from "@tanstack/react-router";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

// Loading and error states for the committee route (small; the full screen loads on demand).
export function GovLoading() {
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6" aria-busy="true">
      {/* Screen readers know which page this is before it loads (UI gate: one h1 per page). */}
      <h1 className="sr-only">Governance committee</h1>
      <p className="sr-only" role="status">
        Loading the governance committee…
      </p>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-10 w-full" />
      <div className="grid gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function GovError({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8" role="alert">
      <PageHeading>Governance committee</PageHeading>
      <p className="mt-3 text-sm text-muted-foreground">
        The committee could not be loaded. {error instanceof Error ? error.message : ""}
      </p>
      <Button className="mt-3" onClick={() => void router.invalidate()}>
        Try again
      </Button>
    </div>
  );
}
