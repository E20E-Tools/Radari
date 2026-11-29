import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageSquare, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import {
  buildThreads,
  commentsNotInstalled,
  type CommentThread,
  type RequestComment,
} from "@/lib/request-comments";
import { fieldClass } from "./request-ui";

// The table and functions are staged (supabase/pending/request_comments.sql), so they are not in
// the generated types yet; calls go through these untyped handles.
const table = () => supabase.from("request_comments" as never);
const rpc = (fn: string, args: Record<string, unknown>) =>
  (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => ReturnType<typeof supabase.rpc>
  )(fn, args);

/**
 * Threaded comments on a request: start a thread, reply, mention people who can read the request,
 * resolve or reopen. Renders nothing until the comments table is installed.
 */
export function RequestComments({ requestId }: { requestId: string }) {
  const { user, isAdmin } = useAuth();
  const { tx, fmtDate } = useI18n();
  const qc = useQueryClient();
  const key = ["request-comments", requestId];
  // Off (or not installed yet): no query at all, so pages never request a missing table.
  const on = useFeature("request_comments").allowed;
  const q = useQuery({
    queryKey: key,
    enabled: on,
    queryFn: async () => {
      const { data, error } = await table()
        .select("*")
        .eq("request_id", requestId)
        .order("created_at");
      if (commentsNotInstalled(error)) return null;
      if (error) throw error;
      return data as unknown as RequestComment[];
    },
    retry: false,
  });
  const people = useQuery({
    queryKey: ["request-comment-people", requestId],
    enabled: q.data != null,
    queryFn: async () => {
      const { data, error } = await rpc("request_comment_people", { _request: requestId });
      if (error) throw error;
      return (data ?? []) as unknown as { user_id: string; display_name: string }[];
    },
  });
  if (!on || q.data == null) return null;
  const names = new Map((people.data ?? []).map((p) => [p.user_id, p.display_name]));
  const name = (id: string) => (id === user?.id ? tx("You") : (names.get(id) ?? tx("Reviewer")));
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const threads = buildThreads(q.data);

  return (
    <section
      aria-labelledby={`cm-${requestId}`}
      className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
    >
      <h3 id={`cm-${requestId}`} className="flex items-center gap-2 font-display font-semibold">
        <MessageSquare className="size-4 text-primary" aria-hidden="true" />
        {tx("Comments")}
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
          {tx("{n} threads", { n: threads.length })}
        </span>
      </h3>
      <Composer
        requestId={requestId}
        parentId={null}
        people={people.data ?? []}
        selfId={user?.id ?? ""}
        onDone={refresh}
        label={tx("New comment")}
      />
      {threads.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tx("No comments yet.")}</p>
      ) : (
        <ul className="space-y-3">
          {threads.map((t) => (
            <Thread
              key={t.root.id}
              thread={t}
              name={name}
              fmt={(d) => fmtDate(d, { dateStyle: "medium", timeStyle: "short" })}
              canResolve={t.root.author_id === user?.id || isAdmin}
              requestId={requestId}
              people={people.data ?? []}
              selfId={user?.id ?? ""}
              onChange={refresh}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Thread({
  thread: t,
  name,
  fmt,
  canResolve,
  requestId,
  people,
  selfId,
  onChange,
}: {
  thread: CommentThread;
  name: (id: string) => string;
  fmt: (d: string) => string;
  canResolve: boolean;
  requestId: string;
  people: { user_id: string; display_name: string }[];
  selfId: string;
  onChange: () => void;
}) {
  const { tx } = useI18n();
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const resolved = !!t.root.resolved_at;
  const toggle = async () => {
    setBusy(true);
    const { error } = await rpc("request_comment_resolve", {
      _comment: t.root.id,
      _resolved: !resolved,
    });
    setBusy(false);
    if (error) toast.error(error.message);
    else onChange();
  };
  const one = (c: RequestComment) => {
    const who = name(c.author_id);
    return (
      <div className="flex gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary/25 to-primary/5 text-xs font-semibold text-foreground uppercase"
        >
          {who.trim().slice(0, 1) || "?"}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{who}</span> · {fmt(c.created_at)}
          </p>
          <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{c.body}</p>
          {c.mentions.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tx("Mentioned: {names}", { names: c.mentions.map(name).join(", ") })}
            </p>
          )}
        </div>
      </div>
    );
  };
  return (
    <li
      data-rq={resolved ? "approved" : "neutral"}
      className={`rq-edge rounded-xl border p-3 ps-4 ${resolved ? "border-border bg-muted/40" : "border-border bg-background"}`}
    >
      {one(t.root)}
      {t.replies.length > 0 && (
        <ul className="mt-3 ms-4 space-y-3 border-s-2 border-border ps-3">
          {t.replies.map((r) => (
            <li key={r.id}>{one(r)}</li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {resolved && (
          <span
            data-rq="approved"
            className="rq-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
          >
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            {tx("Resolved by {who}", { who: name(t.root.resolved_by ?? "") })}
          </span>
        )}
        {!resolved && (
          <Button size="sm" variant="ghost" type="button" onClick={() => setReplying((v) => !v)}>
            {tx("Reply")}
          </Button>
        )}
        {canResolve && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => void toggle()}
          >
            {resolved ? (
              <>
                <RotateCcw className="size-3.5" aria-hidden="true" /> {tx("Reopen")}
              </>
            ) : (
              <>
                <CheckCircle2 className="size-3.5" aria-hidden="true" /> {tx("Resolve")}
              </>
            )}
          </Button>
        )}
      </div>
      {replying && (
        <div className="mt-2">
          <Composer
            requestId={requestId}
            parentId={t.root.id}
            people={people}
            selfId={selfId}
            label={tx("Reply")}
            onDone={() => {
              setReplying(false);
              onChange();
            }}
          />
        </div>
      )}
    </li>
  );
}

function Composer({
  requestId,
  parentId,
  people,
  selfId,
  label,
  onDone,
}: {
  requestId: string;
  parentId: string | null;
  people: { user_id: string; display_name: string }[];
  selfId: string;
  label: string;
  onDone: () => void;
}) {
  const { tx } = useI18n();
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const others = people.filter((p) => p.user_id !== selfId);
  const id = `cmt-${requestId}-${parentId ?? "new"}`;
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const { error } = await rpc("request_comment_add", {
      _request: requestId,
      _parent: parentId,
      _body: text,
      _mentions: mentions,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setText("");
    setMentions([]);
    onDone();
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        className={fieldClass}
        rows={parentId ? 2 : 3}
        maxLength={4000}
        placeholder={parentId ? tx("Write a reply…") : tx("Start a thread…")}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        {others.length > 0 && (
          <fieldset className="flex flex-wrap items-center gap-2 text-xs">
            <legend className="sr-only">{tx("Mention")}</legend>
            <span className="text-muted-foreground">{tx("Mention:")}</span>
            {others.map((p) => {
              const on = mentions.includes(p.user_id);
              return (
                <label
                  key={p.user_id}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 ${on ? "border-primary bg-accent" : "border-border"}`}
                >
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    checked={on}
                    onChange={() =>
                      setMentions((m) =>
                        on ? m.filter((x) => x !== p.user_id) : [...m, p.user_id].slice(0, 10),
                      )
                    }
                  />
                  @{p.display_name}
                </label>
              );
            })}
          </fieldset>
        )}
        <Button
          size="sm"
          type="button"
          className="ms-auto"
          disabled={busy || !text.trim()}
          onClick={() => void send()}
        >
          {busy ? tx("Sending…") : parentId ? tx("Reply") : tx("Comment")}
        </Button>
      </div>
    </div>
  );
}
