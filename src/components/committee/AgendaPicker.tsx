import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { getCommitteeAgendaSources } from "@/lib/committee-agenda.functions";
import { ringName } from "@/lib/committee";

export interface AgendaPick {
  key: string;
  kind: "radar" | "request" | "ai" | "new";
  ref: string | null;
  entry: number | null;
  title: string;
  hint: string;
}

/** Multi-select of agenda sources: radar technologies, open requests, AI review drafts, or a new name. */
export function AgendaPicker({
  picked,
  onChange,
  exclude = [],
}: {
  picked: AgendaPick[];
  onChange: (p: AgendaPick[]) => void;
  exclude?: string[];
}) {
  const { tl, tx } = useI18n();
  const load = useServerFn(getCommitteeAgendaSources);
  const q = useQuery({
    queryKey: ["committee", "sources"],
    queryFn: () => load(),
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
  });
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"radar" | "request" | "ai">("radar");
  const [newName, setNewName] = useState("");
  const options = useMemo<AgendaPick[]>(() => {
    const s = q.data;
    if (!s) return [];
    if (tab === "radar")
      return s.items.map((i) => ({
        key: `radar:${i.id}`,
        kind: "radar",
        ref: i.id,
        entry: null,
        title: i.name,
        hint: `${ringName(i.ring)} · ${i.quadrant}`,
      }));
    if (tab === "request")
      return s.requests.map((r) => ({
        key: `request:${r.id}`,
        kind: "request",
        ref: r.id,
        entry: null,
        title: r.title,
        hint: tx("Request · {kind} · {status}", { kind: tl(r.kind), status: tl(r.status) }),
      }));
    return s.ai.flatMap((a) =>
      a.entries.map((e, i) => ({
        key: `ai:${a.id}:${i}`,
        kind: "ai" as const,
        ref: a.id,
        entry: i,
        title: e.name,
        hint: `${a.kind === "monthly_candidates" ? tx("AI candidate {period}", { period: a.period }) : tx("AI ring review {period}", { period: a.period })}${e.suggested ? ` → ${ringName(e.suggested)}` : ""}`,
      })),
    );
  }, [q.data, tab, tx, tl]);
  const shown = options.filter(
    (o) => !exclude.includes(o.key) && o.title.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const has = (k: string) => picked.some((p) => p.key === k);
  const toggle = (o: AgendaPick) =>
    onChange(has(o.key) ? picked.filter((p) => p.key !== o.key) : [...picked, o]);
  const tabs = [
    { id: "radar" as const, label: "Radar technologies", show: true },
    { id: "request" as const, label: "Requests", show: !!q.data?.requestsEnabled },
    { id: "ai" as const, label: "AI review drafts", show: !!q.data?.aiEnabled },
  ].filter((t) => t.show);

  return (
    <div className="space-y-3">
      <div role="group" aria-label={tx("Agenda source")} className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-foreground"
          >
            {tl(t.label)}
          </button>
        ))}
      </div>
      <label className="relative block">
        <span className="sr-only">{tx("Search sources")}</span>
        <Search
          aria-hidden="true"
          className="absolute start-2.5 top-2.5 size-4 text-muted-foreground"
        />
        <Input
          className="ps-8"
          placeholder={tx("Search…")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="max-h-64 overflow-y-auto rounded-md border border-border">
        {q.isLoading ? (
          <p className="p-3 text-sm text-muted-foreground">{tx("Loading sources…")}</p>
        ) : q.isError ? (
          <p className="p-3 text-sm text-destructive">{tx("Sources couldn't be loaded.")}</p>
        ) : shown.length ? (
          <ul className="divide-y divide-border">
            {shown.map((o) => (
              <li key={o.key}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent/50">
                  <Checkbox checked={has(o.key)} onCheckedChange={() => toggle(o)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">{tl(o.title)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {tl(o.hint)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-3 text-sm text-muted-foreground">{tx("Nothing matches.")}</p>
        )}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = newName.trim();
          if (!n) return;
          onChange([
            ...picked,
            {
              key: `new:${n}:${Date.now()}`,
              kind: "new",
              ref: null,
              entry: null,
              title: n,
              hint: tx("New technology"),
            },
          ]);
          setNewName("");
        }}
      >
        <label className="flex-1">
          <span className="sr-only">{tx("New technology name")}</span>
          <Input
            placeholder={tx("Or type a technology not on the radar yet")}
            maxLength={160}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </label>
        <button
          type="submit"
          disabled={!newName.trim()}
          className="rounded-md border border-border px-3 text-sm text-foreground hover:bg-accent disabled:opacity-50"
        >
          {tx("Add")}
        </button>
      </form>
      {picked.length > 0 && (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {tx("Selected:")} {picked.map((p) => p.title).join(", ")}
        </p>
      )}
    </div>
  );
}
