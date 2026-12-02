import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { clearFollows, followsUserId, pull, useFollows } from "@/lib/follows";

/** Syncs follows with the signed-in account. Alerts come from persistent server notifications (NotificationBell). */
export function FollowWatcher() {
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) void pull(data.user.id);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session?.user && session.user.id !== followsUserId())
        void pull(session.user.id);
      if (event === "SIGNED_OUT") {
        clearFollows();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return null;
}

/** Report window listing followed technologies with section, ring, status and security approval. */
export function FollowReport() {
  const { items } = useRadarStore();
  const label = useCategoryLabel();
  const { ids } = useFollows();
  const { t, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const rows = items.filter((i) => ids.includes(i.id));
  const cat = (id: string) => label(id);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-border bg-card px-3 py-1.5 text-xs font-medium pointer-coarse:min-h-11 text-foreground hover:bg-accent">
          <ClipboardList className="size-3.5" />
          {tx("Following report")}
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tx("Technologies you follow")}</DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          {tx("You get an alert when the ring, status or security approval changes.")}
        </p>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {tx("You are not following any technology yet.")}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {rows.map((i) => (
              <li
                key={i.id}
                className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: i.id }}
                    onClick={() => setOpen(false)}
                    className="font-medium text-foreground hover:underline"
                  >
                    {i.name ?? ""}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {cat(i.quadrant)} · {t(`ring.${i.ring}` as never)} ·{" "}
                    {t(`status.${i.status}` as never)}
                  </div>
                </div>
                <span className="w-fit rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                  {i.securityStatus || tx("No approval")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
