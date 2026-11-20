import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";

interface Notice {
  id: number;
  kind: "added" | "removed";
  names: string[];
}

/** Shows a live bar on the radar whenever a technology is added or removed. */
export function RadarChangeBanner() {
  const { items } = useRadarStore();
  const { tx } = useI18n();
  const prev = useRef<Map<string, { name: string }> | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);

  useEffect(() => {
    const cur = new Map(items.map((i) => [i.id, { name: i.name }]));
    const before = prev.current;
    prev.current = cur;
    // Skip the first load (and the empty state before data arrives).
    if (!before || before.size === 0) return;
    const label = (v: { name: string }) => v.name;
    const added = [...cur].filter(([id]) => !before.has(id)).map(([, v]) => label(v));
    const removed = [...before].filter(([id]) => !cur.has(id)).map(([, v]) => label(v));
    const next: Notice[] = [];
    if (added.length) next.push({ id: Date.now(), kind: "added", names: added });
    if (removed.length) next.push({ id: Date.now() + 1, kind: "removed", names: removed });
    if (!next.length) return;
    setNotices((n) => [...next, ...n].slice(0, 4));
    const ids = next.map((x) => x.id);
    const t = setTimeout(() => setNotices((n) => n.filter((x) => !ids.includes(x.id))), 10000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  if (!notices.length) return null;
  return (
    <div className="mb-4 space-y-2" role="status" aria-live="polite">
      {notices.map((n) => (
        <div
          key={n.id}
          className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm text-foreground ${
            n.kind === "added"
              ? "border-primary/50 bg-primary/10"
              : "border-destructive/50 bg-destructive/10"
          }`}
        >
          <Bell
            className={`size-4 shrink-0 ${n.kind === "added" ? "text-primary" : "text-destructive"}`}
          />
          <span className="flex-1">
            {n.kind === "added" ? tx("Added to the radar:") : tx("Removed from the radar:")}{" "}
            <strong>{n.names.join(", ")}</strong>
          </span>
          <button
            onClick={() => setNotices((all) => all.filter((x) => x.id !== n.id))}
            aria-label={tx("Dismiss")}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
