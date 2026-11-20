import { ArrowRightLeft, FilePen, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { RequestKind } from "@/lib/requests";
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
