import { JOB_RUN_ACTION, jobIdFromPath, summarizeJobBody } from "./job-runs";

/**
 * Records an authenticated scheduled-job call in the audit log (action "job.run"), so Monitoring
 * can show the last run of each job, and alerts admins in-app about failures and a late weekly
 * trends report. Unauthenticated calls (401/403) are not recorded. Never throws.
 */
export async function recordJobRun(pathname: string, request: Request, response: Response) {
  const job = jobIdFromPath(pathname);
  if (!job || request.method !== "POST" || !request.headers.has("authorization")) return;
  if (response.status === 401 || response.status === 403) return;
  try {
    const text = (await response.clone().text()).slice(0, 2000);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("audit_record", {
      _actor: null as unknown as string,
      _action: JOB_RUN_ACTION,
      _target: job,
      _outcome: response.ok ? "success" : "failed",
      _details: `${response.status} ${summarizeJobBody(response.status, text)}`.slice(0, 480),
    });
    // In-app alerts for admins: a failed run (once per job per day) and a late weekly trends report.
    if (!response.ok)
      await supabaseAdmin.rpc("ops_job_failed", {
        _job: job,
        _detail: summarizeJobBody(response.status, text),
      });
    await supabaseAdmin.rpc("ops_trends_late_check");
  } catch (error) {
    console.warn("job run not recorded", job, error instanceof Error ? error.message : "");
  }
}
