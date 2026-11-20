import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { mergeIncoming, unreadCount, type NotificationRow } from "@/lib/notifications";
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
            <span className="absolute -end-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground">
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
        <ul className="max-h-80 overflow-y-auto">
          {rows.length === 0 && (
            <li className="p-4 text-center text-sm text-muted-foreground">
              {tx("No notifications.")}
            </li>
          )}
          {rows.slice(0, 20).map((r) => (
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
                {fmtDate(r.created_at, { dateStyle: "medium", timeStyle: "short" })}
              </div>
            </li>
          ))}
        </ul>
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
