import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MessageSquare, Send, EyeOff, Eye, Pencil } from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  addItemComment,
  editItemComment,
  hideItemComment,
  listItemComments,
  unhideItemComment,
  type ItemComment,
} from "@/lib/comments.functions";
import { canEditComment, COMMENT_MAX, linkifyComment } from "@/lib/comments";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";

function CommentBody({ body }: { body: string }) {
  return (
    <p className="whitespace-pre-line text-sm leading-relaxed text-card-foreground">
      {linkifyComment(body).map((s, i) =>
        s.kind === "link" ? (
          <a
            key={i}
            href={s.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

export function ItemDiscussion({ itemId }: { itemId: string }) {
  const { user, isAdmin } = useAuth();
  const { tx, tl, fmtDate } = useI18n();
  const [comments, setComments] = useState<ItemComment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [hiding, setHiding] = useState<ItemComment | null>(null);
  const [hideReason, setHideReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useServerFn(listItemComments);
  const add = useServerFn(addItemComment);
  const edit = useServerFn(editItemComment);
  const hide = useServerFn(hideItemComment);
  const unhide = useServerFn(unhideItemComment);

  const refresh = useCallback(async () => {
    try {
      setComments(await load({ data: { itemId } }));
    } catch {
      setComments([]);
    }
  }, [itemId, load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!user) return null;

  async function submit() {
    setBusy(true);
    try {
      await add({ data: { itemId, body: draft, parentId: replyTo } });
      setDraft("");
      setReplyTo(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? tl(e.message) : tx("Failed to post"));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: string) {
    setBusy(true);
    try {
      await edit({ data: { id, body: editDraft } });
      setEditing(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? tl(e.message) : tx("Failed to edit"));
    } finally {
      setBusy(false);
    }
  }

  const top = (comments ?? []).filter((c) => !c.parentId);
  const replies = (id: string) => (comments ?? []).filter((c) => c.parentId === id);

  function renderComment(c: ItemComment, isReply: boolean) {
    const hidden = !!c.hiddenBy;
    return (
      <li key={c.id} className={isReply ? "ms-6 border-s border-border ps-4" : ""}>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-card-foreground">{c.author}</span>
            <span>{fmtDate(c.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            {c.editedAt && <span>{tx("(edited)")}</span>}
            {hidden && (
              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-destructive">
                {tx("Hidden:")} {c.hiddenReason}
              </span>
            )}
          </div>
          {hidden && !isAdmin && c.userId !== user!.id ? null : (
            <div className="mt-1.5">
              {editing === c.id ? (
                <div className="space-y-2">
                  <Textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    maxLength={COMMENT_MAX}
                    rows={3}
                    aria-label={tx("Edit comment")}
                  />
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy} onClick={() => saveEdit(c.id)}>
                      {tx("Save")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                      {tx("Cancel")}
                    </Button>
                  </div>
                </div>
              ) : (
                <CommentBody body={c.body} />
              )}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            {!hidden && !isReply && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => {
                  setReplyTo(c.id);
                  setEditing(null);
                }}
              >
                <MessageSquare className="size-3.5" /> {tx("Reply")}
              </Button>
            )}
            {canEditComment(
              { userId: c.userId, createdAt: c.createdAt, hiddenBy: c.hiddenBy },
              user!.id,
            ) &&
              editing !== c.id && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => {
                    setEditing(c.id);
                    setEditDraft(c.body);
                    setReplyTo(null);
                  }}
                >
                  <Pencil className="size-3.5" /> {tx("Edit")}
                </Button>
              )}
            {isAdmin && !hidden && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-destructive"
                onClick={() => setHiding(c)}
              >
                <EyeOff className="size-3.5" /> {tx("Hide")}
              </Button>
            )}
            {isAdmin && hidden && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await unhide({ data: { id: c.id } });
                    await refresh();
                  } catch (e) {
                    toast.error(e instanceof Error ? tl(e.message) : tx("Failed to unhide"));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Eye className="size-3.5" /> {tx("Unhide")}
              </Button>
            )}
          </div>
        </div>
        {replyTo === c.id && (
          <div className="ms-6 mt-2 space-y-2 border-s border-border ps-4">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={COMMENT_MAX}
              rows={3}
              placeholder={tx("Write a reply…")}
              aria-label={tx("Reply")}
            />
            <div className="flex gap-2">
              <Button size="sm" disabled={busy || !draft.trim()} onClick={submit}>
                <Send className="size-3.5" /> {tx("Reply")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setReplyTo(null)}>
                {tx("Cancel")}
              </Button>
            </div>
          </div>
        )}
        {replies(c.id).length > 0 && (
          <ol className="mt-2 space-y-2">{replies(c.id).map((r) => renderComment(r, true))}</ol>
        )}
      </li>
    );
  }

  return (
    <section
      className="rounded-xl border border-border bg-card p-4"
      aria-label={tx("Questions and discussion")}
    >
      <h2 className="font-semibold text-card-foreground">{tx("Questions & discussion")}</h2>
      {comments === null ? (
        <p className="mt-3 text-sm text-muted-foreground">{tx("Loading…")}</p>
      ) : top.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {tx("No questions yet — be the first to ask.")}
        </p>
      ) : (
        <ol className="mt-3 space-y-3">{top.map((c) => renderComment(c, false))}</ol>
      )}
      {!replyTo && (
        <div className="mt-4 space-y-2 print:hidden">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={COMMENT_MAX}
            rows={3}
            placeholder={tx("Ask a question or share experience… Type @name to notify someone.")}
            aria-label={tx("New question")}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {draft.length}/{COMMENT_MAX}
            </span>
            <Button size="sm" disabled={busy || !draft.trim()} onClick={submit}>
              <Send className="size-3.5" /> {tx("Post")}
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={!!hiding}
        onOpenChange={(open) => {
          if (!open) {
            setHiding(null);
            setHideReason("");
          }
        }}
        title={tx("Hide this comment?")}
        description={tx(
          "Hidden comments stay visible to their author and admins only. This is audited.",
        )}
        confirmLabel={tx("Hide")}
        cancelLabel={tx("Cancel")}
        disabled={hideReason.trim().length < 3}
        onConfirm={async () => {
          if (!hiding) return;
          try {
            await hide({ data: { id: hiding.id, reason: hideReason.trim() } });
            await refresh();
          } catch (e) {
            toast.error(e instanceof Error ? tl(e.message) : tx("Failed to hide"));
          }
        }}
      >
        <Textarea
          value={hideReason}
          onChange={(e) => setHideReason(e.target.value)}
          maxLength={200}
          rows={2}
          placeholder={tx("Reason (at least 3 characters)")}
          aria-label={tx("Hide reason")}
        />
      </ConfirmDialog>
    </section>
  );
}
