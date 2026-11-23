import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { SettingsCard } from "@/components/manage/settings-ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { getJobStatus } from "@/lib/monitoring.functions";

/** Admin view: each scheduled job, how it is scheduled, and its last recorded run. */
export function Jobs() {
  const { tx } = useI18n();
  const load = useServerFn(getJobStatus);
  const q = useQuery({ queryKey: ["job-status"], queryFn: () => load(), staleTime: 30_000 });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">{tx("Loading jobs…")}</p>;
  if (q.error || !q.data)
    return <p className="text-sm text-destructive">{tx("Couldn't load the scheduled jobs.")}</p>;
  const { cronSecret, jobs } = q.data;
  type Job = (typeof jobs)[number];
  const schedule = (j: Job) =>
    j.cron
      ? j.scheduled
        ? tx("{when} (Vercel Cron)", { when: j.when ?? j.cron })
        : tx("{when}, waiting for CRON_SECRET", { when: j.when ?? j.cron })
      : tx("Not scheduled");
  const result = (j: Job) =>
    j.last ? (
      <span className="inline-flex items-start gap-1.5">
        {j.last.ok ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
        ) : (
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        )}
        <span>
          <span className="sr-only">{j.last.ok ? tx("Succeeded:") : tx("Failed:")} </span>
          {j.last.summary || `HTTP ${j.last.status}`}
        </span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <CircleDashed className="size-4" aria-hidden="true" />
        {tx("No run recorded")}
      </span>
    );
  return (
    <SettingsCard
      id="scheduled-jobs"
      title={tx("Scheduled jobs")}
      description={tx(
        "Every authenticated call to a job is recorded here. Jobs marked Not scheduled run only if an external scheduler calls them.",
      )}
    >
      {!cronSecret && (
        <p
          role="status"
          className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
        >
          {tx(
            "CRON_SECRET is not set in Vercel, so no job runs on a schedule. Add it under Project › Settings › Environment Variables (Production), then redeploy.",
          )}
        </p>
      )}
      <ul className="divide-y divide-border rounded-md border border-border sm:hidden">
        {jobs.map((j) => (
          <li key={j.id} className="space-y-1 px-3 py-2 text-sm">
            <p className="font-medium text-foreground">{tx(j.label)}</p>
            <p className="text-muted-foreground">{schedule(j)}</p>
            <p className="text-muted-foreground">
              {tx("Last run")}: {j.last ? formatDateTime(j.last.at) : tx("Never")}
            </p>
            <div>{result(j)}</div>
          </li>
        ))}
      </ul>
      <div className="hidden rounded-md border border-border sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tx("Job")}</TableHead>
              <TableHead>{tx("Schedule")}</TableHead>
              <TableHead>{tx("Last run")}</TableHead>
              <TableHead>{tx("Result")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {jobs.map((j) => (
              <TableRow key={j.id}>
                <TableCell>
                  <span className="font-medium text-foreground">{tx(j.label)}</span>
                  <span className="block font-mono text-xs text-muted-foreground">{j.id}</span>
                </TableCell>
                <TableCell className="text-sm">{schedule(j)}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {j.last ? formatDateTime(j.last.at) : tx("Never")}
                </TableCell>
                <TableCell className="text-sm">{result(j)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </SettingsCard>
  );
}
