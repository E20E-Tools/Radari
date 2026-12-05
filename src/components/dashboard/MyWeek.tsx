import { riyadhToday } from "@/lib/riyadh-date";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Inbox, MessageCircleQuestion, Radar } from "lucide-react";
import type { ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useProposals } from "@/hooks/useProposalCounts";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { addDays, reviewsDue } from "@/lib/my-week";

/**
 * In-app weekly summary (stands in for the email digest until email is switched on).
 * Every read uses the signed-in client, so row-level security decides what each person sees.
 */
export function MyWeek() {
  const { user } = useAuth();
  const features = useFeatures();
  const { items } = useRadarStore();
  const today = riyadhToday();
  const weekAgo = `${addDays(today, -7)}T00:00:00Z`;
  const names = new Map(items.map((i) => [i.id, i.name]));

  const owned = useQuery({
    queryKey: ["my-week-reviews", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("technology_stewardship")
        .select("item_id,next_review")
        .eq("owner_user_id", user!.id);
      if (error) throw error;
      return data ?? [];
    },
  });
  const needInfo = useQuery({
    queryKey: ["my-week-needs-info", user?.id],
    enabled: Boolean(user) && features.allowed("requests"),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("technology_requests")
        .select("id,payload")
        .eq("user_id", user!.id)
        .eq("status", "needs_info");
      if (error) throw error;
      return data ?? [];
    },
  });
  const changes = useQuery({
    queryKey: ["my-week-radar-changes", weekAgo],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("radar_change_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", weekAgo);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const proposals = useProposals();

  const due = reviewsDue(owned.data ?? [], today).filter((r) => names.has(r.itemId));
  const toReview = proposals.data?.mine.length ?? 0;
  const asked = needInfo.data ?? [];

  return (
    <section
      aria-labelledby="my-week-title"
      className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
    >
      <h2 id="my-week-title" className="text-base font-semibold">
        {"Your week"}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Line
          icon={<CalendarClock className="size-4 text-primary" aria-hidden />}
          title="Your reviews due in 14 days"
          value={owned.isPending ? "…" : owned.isError ? "—" : due.length}
        >
          {due.slice(0, 3).map((r) => (
            <Link
              key={r.itemId}
              to="/tech/$itemId"
              params={{ itemId: r.itemId }}
              className="flex items-center gap-1 truncate text-primary underline-offset-4 hover:underline"
            >
              {r.overdue && (
                <AlertTriangle
                  className="size-3.5 shrink-0 text-destructive"
                  aria-label="Overdue"
                />
              )}
              <span className="truncate">{names.get(r.itemId)}</span>
              <span className="ms-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                {r.date}
              </span>
            </Link>
          ))}
          {!owned.isPending && due.length === 0 && (
            <span className="text-muted-foreground">{"Nothing due."}</span>
          )}
        </Line>
        {features.allowed("requests") && (
          <Line
            icon={<Inbox className="size-4 text-primary" aria-hidden />}
            title="Requests waiting for your review"
            value={proposals.isPending ? "…" : toReview}
          >
            <Link
              to="/requests"
              search={{ tab: "review" }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {toReview ? "Open the review queue" : "Open requests"}
            </Link>
          </Line>
        )}
        {features.allowed("requests") && (
          <Line
            icon={<MessageCircleQuestion className="size-4 text-primary" aria-hidden />}
            title="Your requests needing information"
            value={needInfo.isPending ? "…" : needInfo.isError ? "—" : asked.length}
          >
            {asked.length ? (
              <Link
                to="/requests"
                search={{ tab: "mine" }}
                className="text-primary underline-offset-4 hover:underline"
              >
                {"Answer the questions"}
              </Link>
            ) : (
              <span className="text-muted-foreground">{"No questions for you."}</span>
            )}
          </Line>
        )}
        <Line
          icon={<Radar className="size-4 text-primary" aria-hidden />}
          title="Radar changes in the last 7 days"
          value={changes.isPending ? "…" : changes.isError ? "—" : (changes.data ?? 0)}
        >
          <Link to="/history" className="text-primary underline-offset-4 hover:underline">
            {"See what changed"}
          </Link>
        </Line>
      </ul>
    </section>
  );
}

function Line({
  icon,
  title,
  value,
  children,
}: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="min-w-0 space-y-1 rounded-lg border border-border bg-card p-3 text-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {icon}
        {title}
      </div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="min-w-0 space-y-0.5">{children}</div>
    </li>
  );
}
