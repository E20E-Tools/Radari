import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Link2 } from "lucide-react";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { PageHeading } from "@/components/PageHeading";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import {
  compareRadars,
  COMPARISON_MAX_BYTES,
  parseRadarExport,
  type ComparisonItem,
  type ComparisonSource,
} from "@/lib/radar-comparison";
import { fetchComparisonRadar } from "@/lib/radar-comparison.functions";

export const Route = createFileRoute("/_authenticated/radar-comparison")({
  staticData: { sitemap: false, feature: "radar_comparison" },
  beforeLoad: () => guardFeatureRoute("radar_comparison"),
  head: () => ({
    meta: [
      { title: "Radar comparison — Tech Radar" },
      {
        name: "description",
        content: "Compare another radar export with this radar. Read-only; nothing is merged.",
      },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <ComparisonPage />
    </AdminMfaRequired>
  ),
});

const RING_LABEL: Record<RingId, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};

function ComparisonPage() {
  const { isAdmin } = useAuth();
  const { items } = useRadarStore();
  const fetchUrl = useServerFn(fetchComparisonRadar);
  const [source, setSource] = useState<{ label: string; data: ComparisonSource } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const ours = useMemo<ComparisonItem[]>(
    () => items.map((i) => ({ id: i.id, name: i.name, ring: i.ring, quadrant: i.quadrant })),
    [items],
  );
  const result = useMemo(
    () => (source ? compareRadars(ours, source.data.items) : null),
    [ours, source],
  );

  if (!isAdmin)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <PageHeading>Radar comparison</PageHeading>
        <p className="mt-2 text-sm text-muted-foreground">Only admins can compare radars.</p>
      </div>
    );

  const accept = (label: string, r: Awaited<ReturnType<typeof parseRadarExport>>) => {
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(null);
    setWarnings(r.warnings);
    setSource({ label, data: r.source });
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > COMPARISON_MAX_BYTES) {
      setError("The file is larger than 5 MB.");
      return;
    }
    setBusy(true);
    try {
      accept(file.name, await parseRadarExport(await file.text()));
    } finally {
      setBusy(false);
    }
  };
  const onUrl = async () => {
    setBusy(true);
    try {
      accept(new URL(url).hostname, await fetchUrl({ data: { url } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The export could not be fetched.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="space-y-1">
        <PageHeading>Radar comparison</PageHeading>
        <p className="text-sm text-muted-foreground">
          Load another branch's or organisation's radar export to see where you agree, where rings
          differ and what only one side has. Read-only: nothing is imported or merged.
        </p>
      </div>

      <section
        aria-label="Load an export"
        className="grid gap-4 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      >
        <label className="space-y-2 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <FileUp className="size-4" aria-hidden /> Upload an export file
          </span>
          <span className="block text-xs text-muted-foreground">
            JSON backup, public feed (/api/public/radar) or a list of technologies; up to 5 MB.
          </span>
          <Input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        <form
          className="space-y-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) void onUrl();
          }}
        >
          <label htmlFor="compare-url" className="flex items-center gap-2 font-medium">
            <Link2 className="size-4" aria-hidden /> Or import from an approved address
          </label>
          <span className="block text-xs text-muted-foreground">
            https only, from radar sites on the server's approved list.
          </span>
          <div className="flex gap-2">
            <Input
              id="compare-url"
              type="url"
              placeholder="https://radar.example.org/api/public/radar"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <Button type="submit" disabled={busy || !url.trim()}>
              Load
            </Button>
          </div>
        </form>
      </section>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {busy && <p className="text-sm text-muted-foreground">Reading the export…</p>}

      {source && result && (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Comparing this radar ({ours.length}) with <strong>{source.label}</strong> (
            {source.data.items.length}).
          </p>
          {warnings.map((w) => (
            <p key={w} className="text-xs text-muted-foreground">
              {w}
            </p>
          ))}
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Same ring" value={result.agreements.length} />
            <Stat label="Different ring" value={result.disagreements.length} />
            <Stat label="Only on this radar" value={result.onlyOurs.length} />
            <Stat label="Only on theirs" value={result.onlyTheirs.length} />
            <Stat
              label="Agreement"
              value={result.agreementRate === null ? "—" : `${result.agreementRate}%`}
            />
          </section>

          <section
            aria-labelledby="matrix-title"
            className="rounded-xl border border-border bg-card p-4"
          >
            <h2 id="matrix-title" className="text-base font-semibold">
              Shared technologies by ring
            </h2>
            <div className="mt-2 overflow-x-auto">
              <table className="text-sm">
                <caption className="sr-only">
                  Rows: this radar's ring. Columns: the other radar's ring.
                </caption>
                <thead>
                  <tr>
                    <td className="p-2 text-xs text-muted-foreground">Ours ↓ / theirs →</td>
                    {RINGS.map((r) => (
                      <th key={r} scope="col" className="p-2 text-center font-medium">
                        {RING_LABEL[r]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {RINGS.map((row) => (
                    <tr key={row}>
                      <th scope="row" className="p-2 text-start font-medium">
                        {RING_LABEL[row]}
                      </th>
                      {RINGS.map((col) => (
                        <td
                          key={col}
                          className={`p-2 text-center tabular-nums ${row === col ? "bg-primary/10 font-semibold" : ""}`}
                        >
                          {result.matrix[row][col]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ListCard title="Different ring" count={result.disagreements.length}>
              {result.disagreements.map((d) => (
                <li key={d.name} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 font-medium">{d.name}</span>
                  <span className="text-xs text-muted-foreground">ours</span>
                  <RingPill ring={d.ours.ring} />
                  <span className="text-xs text-muted-foreground">theirs</span>
                  <RingPill ring={d.theirs.ring} />
                </li>
              ))}
            </ListCard>
            <ListCard title="Same ring" count={result.agreements.length}>
              {result.agreements.map((a) => (
                <li key={a.name} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">{a.name}</span>
                  <RingPill ring={a.ours.ring} />
                </li>
              ))}
            </ListCard>
            <ListCard title="Only on this radar" count={result.onlyOurs.length}>
              {result.onlyOurs.map((o) => (
                <li key={o.id || o.name} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">{o.name}</span>
                  <RingPill ring={o.ring} />
                </li>
              ))}
            </ListCard>
            <ListCard title="Only on theirs" count={result.onlyTheirs.length}>
              {result.onlyTheirs.map((o) => (
                <li key={o.id || o.name} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1">{o.name}</span>
                  <RingPill ring={o.ring} />
                </li>
              ))}
            </ListCard>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function ListCard({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold">
        {title} <span className="text-sm font-normal text-muted-foreground">({count})</span>
      </h2>
      {count === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">None.</p>
      ) : (
        <ul className="mt-2 max-h-96 divide-y divide-border overflow-y-auto text-sm">{children}</ul>
      )}
    </section>
  );
}
