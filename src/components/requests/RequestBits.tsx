import { useQuery } from "@tanstack/react-query";
import { Download, Paperclip } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { STATUS_LABEL, displayStatus, type DisplayStatus } from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { useI18n } from "@/lib/i18n";
import { STATUS_ICON, STATUS_TONE } from "./request-ui";

/** One badge style per unified status, used on every requests screen. */
export function StatusBadge({
  status,
  size = "sm",
}: {
  status: DisplayStatus;
  size?: "sm" | "lg";
}) {
  const { tl } = useI18n();
  const Icon = STATUS_ICON[status];
  return (
    <span
      data-rq={STATUS_TONE[status]}
      data-status={status}
      data-solid={status === "applied" ? "" : undefined}
      className={`rq-badge inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium whitespace-nowrap ${
        size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"
      } ${status === "withdrawn" ? "line-through decoration-1" : ""}`}
    >
      <Icon className={size === "lg" ? "size-4" : "size-3.5"} aria-hidden="true" />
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
    <ul className="grid gap-2 @md:grid-cols-2">
      {files.data.map((f) => (
        <li key={f.name}>
          <button
            type="button"
            onClick={() => void open(f.name)}
            className="rq-lift group flex min-h-11 w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-start text-sm hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="rq-chip grid size-8 shrink-0 place-items-center rounded-md">
              <Paperclip className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 break-all font-medium">
              {f.name.replace(/^[0-9a-f-]{36}-/, "")}
            </span>
            <Download
              className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
              aria-hidden="true"
            />
            <span className="sr-only">{tx("Download")}</span>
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
