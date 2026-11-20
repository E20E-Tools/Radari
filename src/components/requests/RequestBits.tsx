import { useQuery } from "@tanstack/react-query";
import { Download, Paperclip } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_LABEL, displayStatus, type DisplayStatus } from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { useI18n } from "@/lib/i18n";

const TONE: Record<DisplayStatus, string> = {
  draft: "border-border bg-muted text-muted-foreground",
  submitted: "border-primary/40 bg-primary/10 text-foreground",
  in_review: "border-ring-trial/50 bg-ring-trial/10 text-foreground",
  needs_info: "border-warning/60 bg-warning/15 text-foreground",
  with_committee: "border-ring-assess/50 bg-ring-assess/10 text-foreground",
  committee_decided: "border-ring-adopt/50 bg-ring-adopt/10 text-foreground",
  deferred: "border-warning/50 bg-warning/10 text-foreground",
  approved: "border-success/50 bg-success/10 text-foreground",
  applied: "border-success bg-success text-success-foreground",
  rejected: "border-destructive/50 bg-destructive/10 text-foreground",
  withdrawn: "border-border bg-muted text-muted-foreground line-through decoration-1",
};

/** One badge style per unified status, used on every requests screen. */
export function StatusBadge({ status }: { status: DisplayStatus }) {
  const { tl } = useI18n();
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[status]}`}
    >
      {tl(STATUS_LABEL[status])}
    </span>
  );
}
export const RowStatus = ({ r }: { r: TechnologyRequest }) => (
  <StatusBadge status={displayStatus(r)} />
);

export function AttachmentList({ id }: { id: string }) {
  const files = useQuery({
    queryKey: ["request-files", id],
    queryFn: async () =>
      (await supabase.storage.from("request-attachments").list(id, { limit: 100 })).data ?? [],
  });
  const open = async (name: string) => {
    const { data } = await supabase.storage
      .from("request-attachments")
      // Always download so files never render on our origin.
      .createSignedUrl(`${id}/${name}`, 120, { download: name });
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const { tx } = useI18n();
  if (files.isPending)
    return <p className="text-sm text-muted-foreground">{tx("Loading files…")}</p>;
  if (!files.data?.length)
    return <p className="text-sm text-muted-foreground">{tx("No files attached.")}</p>;
  return (
    <ul className="space-y-1">
      {files.data.map((f) => (
        <li key={f.name}>
          <button
            type="button"
            onClick={() => void open(f.name)}
            className="inline-flex min-h-9 items-center gap-1.5 break-all text-start text-sm text-primary underline-offset-2 hover:underline"
          >
            <Paperclip className="size-3.5 shrink-0" aria-hidden="true" />
            {f.name.replace(/^[0-9a-f-]{36}-/, "")}
            <Download className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function FieldError({ id, msg }: { id: string; msg?: string | undefined }) {
  const { tl } = useI18n();
  return msg ? (
    <p id={id} className="mt-1 text-xs text-destructive">
      {tl(msg)}
    </p>
  ) : null;
}
