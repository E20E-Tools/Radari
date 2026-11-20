import { useEffect, useId, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { supabase } from "@/integrations/supabase/client";
import {
  browserToken,
  cleanFeedbackComment,
  FEEDBACK_COMMENT_MAX,
  FEEDBACK_REASONS,
  recentlyVoted,
  rememberVote,
  type FeedbackReason,
} from "@/lib/tech-feedback";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

type Phase = "ask" | "sending" | "thanks" | "already" | "error";

/** Compact "Was this page helpful?" control for technology pages and the quick panel. */
export function TechFeedback({ itemId, className = "" }: { itemId: string; className?: string }) {
  const { tx } = useI18n();
  const { user } = useAuth();
  const features = useFeatures();
  const id = useId();
  const [phase, setPhase] = useState<Phase>("ask");
  const [open, setOpen] = useState(false);
  const [reasons, setReasons] = useState<FeedbackReason[]>([]);
  const [comment, setComment] = useState("");
  useEffect(() => {
    setOpen(false);
    setReasons([]);
    setComment("");
    // Browser memory is a display hint read after hydration; the server decides duplicates.
    try {
      setPhase(!user && recentlyVoted(itemId) ? "already" : "ask");
    } catch {
      setPhase("ask");
    }
  }, [itemId, user]);
  if (!features.allowed("tech_feedback")) return null;

  async function send(helpful: boolean, details = true) {
    setPhase("sending");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (user) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token)
          headers["Authorization"] = `Bearer ${data.session.access_token}`;
      }
      const text = comment.trim();
      const res = await fetch("/api/public/feedback", {
        method: "POST",
        headers,
        body: JSON.stringify({
          itemId,
          helpful,
          browser: browserToken(),
          ...(helpful || !details ? {} : { reasons, ...(text ? { comment: text } : {}) }),
        }),
      });
      const { status } = (await res.json().catch(() => ({}))) as { status?: string };
      if (status === "accepted" || status === "duplicate") rememberVote(itemId);
      setPhase(status === "accepted" ? "thanks" : status === "duplicate" ? "already" : "error");
    } catch {
      setPhase("error");
    }
  }

  const box = `rounded-xl border border-border bg-card p-4 text-sm print:hidden ${className}`;
  if (phase === "thanks" || phase === "already" || phase === "error")
    return (
      <div className={box} role="status" aria-live="polite">
        <p className={phase === "error" ? "text-destructive" : "text-muted-foreground"}>
          {phase === "thanks"
            ? tx("Thanks for your feedback.")
            : phase === "already"
              ? tx("You already rated this page recently. Thank you.")
              : tx("Couldn't send your feedback. Please try again later.")}
        </p>
      </div>
    );

  return (
    <section aria-labelledby={`${id}-q`} className={box}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`${id}-q`} className="me-auto text-sm font-medium text-foreground">
          {tx("Was this page helpful?")}
        </h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={phase === "sending"}
          onClick={() => void send(true)}
        >
          <ThumbsUp className="size-4" aria-hidden="true" /> {tx("Yes")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={open ? "default" : "outline"}
          aria-expanded={open}
          aria-controls={`${id}-why`}
          disabled={phase === "sending"}
          onClick={() => setOpen(true)}
        >
          <ThumbsDown className="size-4" aria-hidden="true" /> {tx("No")}
        </Button>
      </div>
      {open ? (
        <form
          id={`${id}-why`}
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false);
          }}
        >
          <fieldset>
            <legend className="text-xs text-muted-foreground">
              {tx("What was wrong? (optional)")}
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {FEEDBACK_REASONS.map((r) => {
                const on = reasons.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setReasons((cur) => (on ? cur.filter((x) => x !== r.id) : [...cur, r.id]))
                    }
                    className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-accent"
                    }`}
                  >
                    {tx(r.label)}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${id}-c`} className="text-xs text-muted-foreground">
              {tx("Comment (optional)")}
            </label>
            <Textarea
              id={`${id}-c`}
              className="mt-1"
              rows={2}
              maxLength={FEEDBACK_COMMENT_MAX}
              value={comment}
              onChange={(e) => setComment(cleanFeedbackComment(e.target.value))}
              aria-describedby={`${id}-n`}
            />
            <p id={`${id}-n`} className="mt-1 text-end text-xs text-muted-foreground">
              {tx("{n} of {max} characters", { n: comment.length, max: FEEDBACK_COMMENT_MAX })}
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => void send(false, false)}>
              {tx("Send without details")}
            </Button>
            <Button type="submit" size="sm" disabled={phase === "sending"}>
              {tx("Send feedback")}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
