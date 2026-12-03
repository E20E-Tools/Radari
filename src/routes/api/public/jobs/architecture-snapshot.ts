import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Monthly architecture snapshot (Settings -> System health -> Architecture & diagrams): tables, row
 * estimates, foreign keys and configured services as true/false. Names and counts only.
 * Also makes this deployment's first-run snapshot when it has none. Needs the cron secret.
 */
async function run(request: Request) {
  const failure = await authenticateCronRequest(request);
  if (failure) return failure;
  const { withJobMonitoring } = await import("@/lib/error-monitoring.server");
  return withJobMonitoring("architecture-snapshot", async () => {
    const { takeSnapshot, ensureFirstRun } = await import("@/lib/architecture.server");
    await ensureFirstRun();
    const made = await takeSnapshot("monthly", null);
    if (!made.ok && made.error === "not_installed")
      return Response.json({ success: true, skipped: "not_installed" });
    if (!made.ok)
      return Response.json({ success: false, error: "snapshot_failed" }, { status: 500 });
    return Response.json({ success: true, at: made.snapshot.created_at });
  });
}

export const Route = createFileRoute("/api/public/jobs/architecture-snapshot")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      // POST only, like every job: src/server.ts turns Vercel Cron's authenticated GET into POST.
      POST: async ({ request }) => run(request),
    },
  },
});
