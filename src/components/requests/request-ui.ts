import {
  ArrowRightLeft,
  CheckCircle2,
  FilePen,
  Gavel,
  HelpCircle,
  PauseCircle,
  Plus,
  Rocket,
  ScanSearch,
  Send,
  Trash2,
  Undo2,
  Users,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { DisplayStatus, RequestKind } from "@/lib/requests";
import {
  attachmentContentType,
  attachmentPath,
  validateAttachment,
  ATTACHMENT_ERROR,
} from "@/lib/governance";

export const KIND_ICON: Record<RequestKind, typeof Plus> = {
  add: Plus,
  move: ArrowRightLeft,
  edit: FilePen,
  remove: Trash2,
};

/** Upload through the existing private bucket, then record the attachment via request_act "attach". */
export async function uploadAttachment(
  requestId: string,
  file: File,
  record: (name: string) => Promise<unknown>,
) {
  if (validateAttachment(file)) throw new Error(ATTACHMENT_ERROR);
  const { error } = await supabase.storage
    .from("request-attachments")
    .upload(attachmentPath(requestId, file.name, crypto.randomUUID()), file, {
      contentType: attachmentContentType(file.name),
      upsert: false,
    });
  if (error) throw error;
  await record(file.name.slice(0, 200));
}

export const fieldClass =
  "mt-1 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground aria-[invalid=true]:border-destructive";

/** Status family → hue token in styles/requests.css (`data-rq`). Stable across site palettes. */
export type RqTone =
  | "neutral"
  | "submitted"
  | "review"
  | "info"
  | "committee"
  | "decided"
  | "deferred"
  | "approved"
  | "applied"
  | "rejected";

export const STATUS_TONE: Record<DisplayStatus, RqTone> = {
  draft: "neutral",
  submitted: "submitted",
  in_review: "review",
  needs_info: "info",
  with_committee: "committee",
  committee_decided: "decided",
  deferred: "deferred",
  approved: "approved",
  applied: "applied",
  rejected: "rejected",
  withdrawn: "neutral",
};

/** Every status has its own icon too, so meaning never rests on colour. */
export const STATUS_ICON: Record<DisplayStatus, LucideIcon> = {
  draft: FilePen,
  submitted: Send,
  in_review: ScanSearch,
  needs_info: HelpCircle,
  with_committee: Users,
  committee_decided: Gavel,
  deferred: PauseCircle,
  approved: CheckCircle2,
  applied: Rocket,
  rejected: XCircle,
  withdrawn: Undo2,
};
