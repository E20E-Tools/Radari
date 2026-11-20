/** Shared callback boundary, injectable only for local acceptance tests. */
export async function handleTrendsJob(
  request: Request,
  deps: {
    authenticate: (request: Request) => Promise<Response | null | undefined>;
    allowed: () => Promise<boolean>;
    refresh: () => Promise<unknown>;
  },
) {
  const denied = await deps.authenticate(request);
  if (denied) return denied;
  if (!(await deps.allowed())) return Response.json({ ok: true, skipped: "feature_disabled" });
  return Response.json(await deps.refresh());
}

/** Activation descriptor only. This constant never creates a hosted schedule. */
export const TRENDS_SCHEDULE = {
  name: "weekly-ai-technology-trends",
  targetPath: "/api/public/jobs/ai-trends",
  cron: "17 5 * * 1",
  body: {},
} as const;
