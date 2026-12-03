import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_GROUP_LABEL,
  groupByDay,
  mergeIncoming,
  notificationGroup,
  unreadCount,
  type NotificationGroup,
  type NotificationRow,
} from "@/lib/notifications";
import { EvaluationDigestLinks } from "./EvaluationDigestLinks";
import { FeedbackDigestLinks } from "./FeedbackDigestLinks";
import { typedRpc } from "@/lib/typed-rpc";

const COLS =
  "id,kind,item_id,title_en,delivery,email_status,read_at,created_at,evaluation_items,feedback_items,request_id";

/** Persistent in-app notifications for the signed-in user (live unread count). */
export function NotificationBell() {
  const { user } = useAuth();
  const { tx, fmtDate } = useI18n();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [group, setGroup] = useState<NotificationGroup | "all">("all");

  useEffect(() => {
    if (!user) {
      setRows([]);
      return;
    }
    let alive = true;
    void supabase
      .from("notifications")
      .select(COLS)
      .order("created_at", { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (alive) setRows((data ?? []) as unknown as NotificationRow[]);
      });
    const ch = supabase
      .channel(`notifications-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (p) => {
          const r = p.new as NotificationRow;
          setRows((prev) => mergeIncoming(prev, r));
          if (r.delivery === "instant") toast(r.title_en ?? "");
        },
      )
      .subscribe();
    return () => {
      alive = false;
      void supabase.removeChannel(ch);
    };
  }, [user]);

  if (!user) return null;
  const unread = unreadCount(rows);
  const recent = rows.slice(0, 20);
  // Filters only for kinds that are present; one kind needs no filter.
  const present = NOTIFICATION_GROUPS.filter((g) => recent.some((r) => notificationGroup(r) === g));
  const active = group !== "all" && present.includes(group) ? group : "all";
  const dayLabel = (d: { day: string; when: string }) =>
    d.when === "today"
      ? tx("Today")
      : d.when === "yesterday"
        ? tx("Yesterday")
        : d.day === "unknown"
          ? tx("Earlier")
          : fmtDate(`${d.day}T12:00:00`, { dateStyle: "medium" });
  const days = groupByDay(
    active === "all" ? recent : recent.filter((r) => notificationGroup(r) === active),
  );
  const markAll = async () => {
    const { error } = await typedRpc(supabase, "notifications_mark_read", { _ids: null });
    if (!error)
      setRows((p) => p.map((r) => ({ ...r, read_at: r.read_at ?? new Date().toISOString() })));
  };
  const markOne = (id: number) => {
    void supabase.rpc("notifications_mark_read", { _ids: [id] });
    setRows((p) =>
      p.map((r) => (r.id === id ? { ...r, read_at: r.read_at ?? new Date().toISOString() } : r)),
    );
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="relative size-8 text-foreground"
          aria-label={tx("Notifications, {n} unread", { n: unread })}
        >
          <Bell className="size-3.5" />
          {unread > 0 && (
            <span className="absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-xs leading-4 text-primary-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0" dir={"ltr"}>
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-semibold">{tx("Notifications")}</span>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="h-auto px-2 py-1 text-xs text-primary hover:underline"
              onClick={() => void markAll()}
            >
              {tx("Mark all read")}
            </Button>
          )}
        </div>
        {present.length > 1 && (
          <div
            role="group"
            aria-label={tx("Show notifications")}
            className="flex flex-wrap gap-1 border-b border-border px-3 py-2"
          >
            {(["all", ...present] as const).map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={active === g}
                onClick={() => setGroup(g)}
                className={`min-h-8 rounded-full border px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active === g ? "border-primary bg-accent text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {g === "all" ? tx("All") : tx(NOTIFICATION_GROUP_LABEL[g])}
              </button>
            ))}
          </div>
        )}
        <div className="max-h-80 overflow-y-auto">
          {rows.length === 0 && (
            <p className="p-4 text-center text-sm text-muted-foreground">
              {tx("No notifications.")}
            </p>
          )}
          {days.map((d) => (
            <section key={d.day} aria-label={dayLabel(d)}>
              <div
                aria-hidden="true"
                className="sticky top-0 bg-muted px-3 py-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
              >
                {dayLabel(d)}
              </div>
              <ul>
                {d.rows.map((r) => (
                  <li
                    key={r.id}
                    className={`border-b border-border px-3 py-2 text-sm ${r.read_at ? "text-muted-foreground" : "font-medium"}`}
                  >
                    {r.item_id ? (
                      <Link
                        to="/tech/$itemId"
                        params={{ itemId: r.item_id }}
                        onClick={() => markOne(r.id)}
                        className="hover:underline"
                      >
                        {r.title_en ?? ""}
                      </Link>
                    ) : r.request_id ? (
                      <Link
                        to="/requests/$requestId"
                        params={{ requestId: r.request_id }}
                        onClick={() => markOne(r.id)}
                        className="hover:underline"
                      >
                        {r.title_en ?? ""}
                      </Link>
                    ) : r.kind === "architecture" ? (
                      <Link
                        to="/manage"
                        search={{ section: "health", tab: "architecture" }}
                        onClick={() => markOne(r.id)}
                        className="hover:underline"
                      >
                        {r.title_en ?? ""}
                      </Link>
                    ) : r.kind === "committee" ? (
                      <Link
                        to="/manage/committee"
                        search={{ tab: "pipeline" }}
                        onClick={() => markOne(r.id)}
                        className="hover:underline"
                      >
                        {r.title_en ?? ""}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="block w-full rounded-sm text-start leading-snug break-words hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => markOne(r.id)}
                      >
                        {r.title_en ?? ""}
                      </button>
                    )}
                    <div className="text-xs text-muted-foreground">
                      <EvaluationDigestLinks row={r} />
                      <FeedbackDigestLinks row={r} />
                      {fmtDate(r.created_at, { timeStyle: "short" })}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <Link
          to="/notifications"
          className="block px-3 py-2 text-center text-xs text-primary hover:underline"
        >
          {tx("All notifications & preferences")}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
