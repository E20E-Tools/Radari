import { lazy, Suspense, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  Boxes,
  Database,
  FileText,
  GitBranch,
  History,
  Network,
  RefreshCw,
  Table2,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import {
  getArchitecture,
  rebuildDiagrams,
  refreshArchitecture,
  type ArchitectureView,
} from "@/lib/architecture.functions";
import { compareForeignKeys, type ArchitectureSnapshot } from "@/lib/architecture.shared";
// Pre-drawn by scripts/diagrams/generate.py; served as files, so no diagram engine is bundled.
import systemArchitectureSvg from "../../../../diagrams/system-architecture.svg?url";
import systemArchitecturePng from "../../../../diagrams/system-architecture.png?url";
import requestFlowSvg from "../../../../diagrams/request-flow.svg?url";
import requestFlowPng from "../../../../diagrams/request-flow.png?url";
import databaseSchemaSvg from "../../../../diagrams/database-schema.svg?url";
import databaseSchemaPng from "../../../../diagrams/database-schema.png?url";
import complexitySvg from "../../../../diagrams/complexity-hotspots.svg?url";
import complexityPng from "../../../../diagrams/complexity-hotspots.png?url";
import graphStats from "../../../../diagrams/code-graph-stats.json";
import schemaStats from "../../../../diagrams/database-schema-stats.json";
import drawnForeignKeys from "../../../../diagrams/database-schema-fks.json";
import diagramsMeta from "../../../../diagrams/diagrams-meta.json";
import { SettingsCard } from "../settings-ui";
import { DiagramViewer } from "./DiagramViewer";
import { DomainMapCard, SystemMapCard } from "./EditorialDiagramCards";
import { save } from "./diagram-render";

const AdrMarkdown = lazy(() =>
  import("@/components/AdrMarkdown").then((m) => ({ default: m.AdrMarkdown })),
);

/** The day the hand-drawn diagrams and the overview below were last checked against the code. */
const REPO_DIAGRAMS = "https://github.com/E20E-Tools/tech-radar-v2/blob/main/diagrams";
const touchBtn = "pointer-coarse:min-h-11";

interface DiagramDef {
  id: string;
  title: string;
  caption: string;
  alt: string;
  svg: string;
  png: string;
  /** Very tall or very wide diagrams preview their top or start edge instead of shrinking. */
  preview: "fit" | "top" | "start";
  icon: typeof Boxes;
}

const DIAGRAMS: DiagramDef[] = [
  {
    id: "system-architecture",
    title: "System architecture",
    caption:
      "Who uses the app, the browser app and web server on Vercel, Supabase (Postgres, Auth, Storage, Realtime) and the optional outside services.",
    alt: "Flowchart: visitors and members use the browser app; it and the web server on Vercel talk to Supabase Postgres, Auth, Storage and Realtime; a scheduler calls the jobs; the server calls AI, email, chat, developer tools and lifecycle data services.",
    svg: systemArchitectureSvg,
    png: systemArchitecturePng,
    preview: "fit",
    icon: Boxes,
  },
  {
    id: "request-flow",
    title: "Request flow: saving a technology",
    caption:
      "One signed-in change from the editor to Postgres: permission and revision checks, the change log, and live updates in other tabs.",
    alt: "Sequence diagram: the editor saves, the browser calls radar_mutate_item as the user, Postgres checks permission and revision, writes the item and change log, and Realtime updates other tabs; a refusal keeps the draft.",
    svg: requestFlowSvg,
    png: requestFlowPng,
    preview: "fit",
    icon: Workflow,
  },
  {
    id: "database-schema",
    title: "Database relations",
    caption: `The ${schemaStats.linked_tables} tables that have or are the target of a real foreign key (${schemaStats.foreign_keys} keys, ${schemaStats.tables} tables in all). Key columns only.`,
    alt: "Entity relationship diagram of the tables linked by foreign keys, centred on radar_items, the committee tables, technology requests, permissions and monitoring.",
    svg: databaseSchemaSvg,
    png: databaseSchemaPng,
    preview: "top",
    icon: Database,
  },
  {
    id: "complexity-hotspots",
    title: "Complexity hotspots",
    caption:
      "Functions with a cyclomatic complexity of 20 or more (trailmark). Good candidates to split before changing them.",
    alt: "Chart of the functions with the highest cyclomatic complexity, such as runAssistant, runProviderBatch and run in the committee functions.",
    svg: complexitySvg,
    png: complexityPng,
    preview: "start",
    icon: GitBranch,
  },
];

const SKILLS: [string, string][] = [
  [
    "Mermaid (diagrams skill)",
    "System architecture and request flow, written by hand from the code; every diagram is drawn to SVG and PNG in a local browser",
  ],
  [
    "graphify",
    "Code graph of src/ (tests excluded): files, functions, imports, communities, import cycles",
  ],
  ["trailmark", "Complexity hotspots (cyclomatic complexity of 20 or more)"],
  [
    "Schema snapshot",
    "Database relations from supabase/tests/schema-current.sql (every applied migration)",
  ],
  ["Live catalog", "Tables, row estimates and foreign keys read from the running database"],
  [
    "diagram-design",
    "System map and database domains: hand-placed layouts in the site's colours, with counts and links read from the schema files",
  ],
];

const PREVIEW = {
  fit: "h-full w-full object-contain",
  top: "w-full object-cover object-top",
  start: "h-full max-w-none object-cover object-left",
};

function DiagramCard({ def }: { def: DiagramDef }) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const Icon = def.icon;
  return (
    <section
      aria-labelledby={`arch-${def.id}`}
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-ss-card"
    >
      <h4 id={`arch-${def.id}`} className="flex items-center gap-2 font-medium text-foreground">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        {tx(def.title)}
      </h4>
      <p className="mt-1 text-sm text-muted-foreground">{tx(def.caption)}</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tx("Open {title} full size", { title: tx(def.title) })}
        className="group relative mt-3 h-56 overflow-hidden rounded-lg border border-border bg-white text-start focus-visible:outline-2 focus-visible:outline-ring"
      >
        <img
          src={def.svg}
          alt={tx(def.alt)}
          loading="lazy"
          decoding="async"
          className={`pointer-events-none p-2 ${PREVIEW[def.preview]}`}
        />
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-white via-white/90 to-transparent px-3 pb-2 pt-6 text-xs text-neutral-700 group-hover:text-neutral-950">
          {tx("Click to view full size")}
        </span>
      </button>
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Button size="sm" variant="outline" className={touchBtn} onClick={() => setOpen(true)}>
          {tx("Open full size")}
        </Button>
      </div>
      <DiagramViewer
        open={open}
        onOpenChange={setOpen}
        title={tx(def.title)}
        description={tx(def.caption)}
        svgUrl={def.svg}
        pngUrl={def.png}
        alt={tx(def.alt)}
        fileName={`tech-radar-${def.id}`}
      />
    </section>
  );
}

function CodeGraphCard() {
  const { tx } = useI18n();
  const [report, setReport] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const openReport = async () => {
    const m = await import("../../../../diagrams/code-graph-report.md?raw");
    setReport(m.default);
  };
  // The interactive graph is saved to the computer and opened from there, so its page (which loads
  // vis-network from unpkg) never runs on this site's address.
  const download = async () => {
    setBusy(true);
    try {
      const m = await import("../../../../diagrams/code-graph.html?raw");
      save(new Blob([m.default], { type: "text/html" }), "tech-radar-code-graph.html");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsCard
      title={tx("Code graph")}
      icon={Network}
      layout="stack"
      description={tx(
        "graphify read {files} source files (tests excluded): {nodes} functions, types and files, {edges} links, {communities} groups of closely linked code. No import cycles.",
        graphStats,
      )}
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className={touchBtn} onClick={() => void openReport()}>
          <FileText aria-hidden="true" />
          {tx("Read the graph report")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={touchBtn}
          disabled={busy}
          onClick={() => void download()}
        >
          {tx("Download the interactive graph (HTML)")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tx(
          "The interactive graph opens from your computer in a browser. It shows one bubble per group; it needs the internet for its drawing library.",
        )}
      </p>
      <Dialog open={report !== null} onOpenChange={(o) => !o && setReport(null)}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tx("Code graph report")}</DialogTitle>
            <DialogDescription>
              {tx("Made by graphify from the code; group names come from their main files.")}
            </DialogDescription>
          </DialogHeader>
          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            {report !== null && <AdrMarkdown markdown={report} />}
          </Suspense>
        </DialogContent>
      </Dialog>
    </SettingsCard>
  );
}

type HistoryPoint = ArchitectureView["history"][number];

/** Estimated rows over the kept snapshots (oldest left), drawn as plain SVG, with a table. */
function SnapshotHistory({ history }: { history: HistoryPoint[] }) {
  const { tx, fmtDate } = useI18n();
  const points = [...history].reverse();
  const max = Math.max(1, ...points.map((p) => p.rows));
  const w = 320;
  const h = 64;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const path = points
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${(i * step).toFixed(1)},${(h - (p.rows / max) * (h - 4) - 2).toFixed(1)}`,
    )
    .join(" ");
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <div className="border-t border-border pt-3">
      <h4 className="flex items-center gap-2 text-sm font-medium text-foreground">
        <History className="size-4" aria-hidden="true" />
        {tx("History")}
      </h4>
      {first && last && (
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="mt-2 h-16 w-full max-w-md text-primary"
          role="img"
          aria-label={tx("Estimated rows went from {from} to {to} over {n} snapshots.", {
            from: first.rows.toLocaleString("en"),
            to: last.rows.toLocaleString("en"),
            n: points.length,
          })}
        >
          <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      )}
      <details className="mt-1 text-sm">
        <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
          {tx("All kept snapshots ({n})", { n: history.length })}
        </summary>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <caption className="sr-only">{tx("Kept snapshots, newest first")}</caption>
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-1 pe-3 text-start font-medium">
                  {tx("Taken")}
                </th>
                <th scope="col" className="py-1 pe-3 text-start font-medium">
                  {tx("Source")}
                </th>
                <th scope="col" className="py-1 pe-3 text-end font-medium">
                  {tx("Tables")}
                </th>
                <th scope="col" className="py-1 pe-3 text-end font-medium">
                  {tx("Foreign keys")}
                </th>
                <th scope="col" className="py-1 text-end font-medium">
                  {tx("Estimated rows")}
                </th>
              </tr>
            </thead>
            <tbody>
              {history.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <td className="py-1 pe-3">
                    {fmtDate(p.created_at, { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="py-1 pe-3">{tx(SOURCE_LABEL[p.source] ?? p.source)}</td>
                  <td className="py-1 pe-3 text-end tabular-nums">{p.tables}</td>
                  <td className="py-1 pe-3 text-end tabular-nums">{p.foreignKeys}</td>
                  <td className="py-1 text-end tabular-nums">{p.rows.toLocaleString("en")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Tables with no foreign key either way, so the relations diagram leaves them out. */
function UnlinkedTablesCard() {
  const { tx } = useI18n();
  const groups = Object.entries(schemaStats.unlinked as Record<string, string[]>);
  const total = groups.reduce((n, [, names]) => n + names.length, 0);
  return (
    <SettingsCard
      title={tx("Tables not in the relations diagram")}
      icon={Table2}
      layout="stack"
      description={tx(
        "{n} tables have no foreign key to or from another table (settings, logs, queues and caches), so the diagram leaves them out. Grouped by the first word of their name.",
        { n: total },
      )}
    >
      <div className="grid gap-x-6 sm:grid-cols-2">
        {groups.map(([area, names]) => (
          <details key={area} className="text-sm">
            <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
              {area === "other" ? tx("Other") : area} ({names.length})
            </summary>
            <ul className="mb-2 space-y-0.5 font-mono text-xs">
              {names.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </SettingsCard>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  first_run: "First run of this deployment",
  manual: "Manual update",
  monthly: "Monthly update",
};

function LiveSnapshot({ view }: { view: ArchitectureView }) {
  const { tx, fmtDate } = useI18n();
  const qc = useQueryClient();
  const refresh = useServerFn(refreshArchitecture);
  const rebuild = useServerFn(rebuildDiagrams);
  const update = useMutation({
    mutationFn: () => refresh(),
    onSuccess: (r) => {
      if (r.ok) toast.success(tx("Snapshot updated."));
      else if (r.error === "rate_limited")
        toast.error(tx("Too many updates. Try again within the hour."));
      else toast.error(tx("The snapshot could not be updated."));
      void qc.invalidateQueries({ queryKey: ["architecture"] });
    },
    onError: () => toast.error(tx("The snapshot could not be updated.")),
  });
  const startRebuild = useMutation({
    mutationFn: () => rebuild(),
    onSuccess: (r) => {
      if (r.ok)
        toast.success(
          tx("Rebuild started. A pull request with the new diagrams follows when they changed."),
        );
      else if (r.error === "rate_limited")
        toast.error(tx("Too many rebuilds. Try again within the hour."));
      else toast.error(tx("GitHub did not start the rebuild."));
    },
    onError: () => toast.error(tx("GitHub did not start the rebuild.")),
  });
  const latest = view.latest;

  return (
    <SettingsCard
      title={tx("Live snapshot of the running system")}
      icon={RefreshCw}
      layout="stack"
      description={tx(
        "Names and counts read from the running database and server: tables, row estimates, foreign keys, the deployment and which services are set up. Never row contents or secret values. Updated on the first visit after each deployment, monthly, and with Update now.",
      )}
      actions={
        view.installed ? (
          <Button
            size="sm"
            className={touchBtn}
            disabled={update.isPending}
            aria-busy={update.isPending}
            onClick={() => update.mutate()}
          >
            <RefreshCw className={update.isPending ? "animate-spin" : ""} aria-hidden="true" />
            {update.isPending ? tx("Updating…") : tx("Update now")}
          </Button>
        ) : undefined
      }
    >
      {!view.installed ? (
        <p role="status" className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
          {tx(
            "Live snapshots are not installed on this database: migration 0167_architecture_snapshots has not been applied. The diagrams above do not need it.",
          )}
        </p>
      ) : !latest ? (
        <p className="text-sm text-muted-foreground">{tx("No snapshot yet.")}</p>
      ) : (
        <>
          {latest.data.services?.["Scheduled jobs (CRON_SECRET)"] === false && (
            <p role="status" className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
              {tx(
                "The monthly snapshot and drift notice do not run: CRON_SECRET is not set, so no job runs on a schedule.",
              )}{" "}
              <Link
                to="/manage"
                search={{ section: "health", tab: "monitoring" }}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {tx("Open scheduled jobs")}
              </Link>
            </p>
          )}
          <SnapshotDetails snapshot={latest} formatDate={(d, o) => fmtDate(d, o)} />
          {view.history.length > 1 && <SnapshotHistory history={view.history} />}
        </>
      )}
      <div className="border-t border-border pt-3">
        <h4 className="text-sm font-medium text-foreground">{tx("Rebuild the code diagrams")}</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          {tx(
            "The code graph, complexity and database diagrams are rebuilt by GitHub Actions after each change to main and on the 1st of each month. The workflow opens a pull request; it never changes main itself.",
          )}
        </p>
        <Button
          size="sm"
          variant="outline"
          className={`mt-2 ${touchBtn}`}
          disabled={!view.rebuildAvailable || startRebuild.isPending}
          onClick={() => startRebuild.mutate()}
        >
          <GitBranch aria-hidden="true" />
          {tx("Rebuild code diagrams now")}
        </Button>
        {!view.rebuildAvailable && (
          <p className="mt-2 text-xs text-muted-foreground">
            {tx(
              "Needs the server setting GITHUB_DIAGRAMS_TOKEN (a fine-grained GitHub token with Actions: write on this repository only). In the repository, also allow GitHub Actions to create pull requests.",
            )}
          </p>
        )}
      </div>
    </SettingsCard>
  );
}

function SnapshotDetails({
  snapshot,
  formatDate,
}: {
  snapshot: ArchitectureSnapshot;
  formatDate: (d: string | Date, o?: Intl.DateTimeFormatOptions) => string;
}) {
  const { tx } = useI18n();
  const d = snapshot.data;
  const drift = compareForeignKeys(d.foreignKeys, drawnForeignKeys);
  const inSync = !drift.onlyLive.length && !drift.onlyDrawn.length;
  const byRows = [...d.tables].sort((a, b) => b.rows - a.rows);
  return (
    <div className="space-y-4">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{tx("Taken")}</dt>
          <dd>
            {formatDate(snapshot.created_at, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
            {tx(SOURCE_LABEL[snapshot.source] ?? snapshot.source)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{tx("Deployment")}</dt>
          <dd className="break-all">
            {d.deployment.platform === "vercel" ? "Vercel" : tx("Own server")} ·{" "}
            {d.deployment.environment}
            {d.deployment.region ? ` · ${d.deployment.region}` : ""}
            {d.deployment.commit ? ` · ${d.deployment.commit.slice(0, 7)}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{tx("Database")}</dt>
          <dd>
            PostgreSQL {d.postgres} ·{" "}
            {tx("{tables} tables, {keys} foreign keys", {
              tables: d.tables.length,
              keys: d.foreignKeys.length,
            })}
          </dd>
        </div>
      </dl>
      <div>
        <h4 className="text-sm font-medium text-foreground">{tx("Services set up")}</h4>
        <ul className="mt-1 grid gap-1 text-sm sm:grid-cols-2">
          {Object.entries(d.services).map(([name, on]) => (
            <li key={name} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${on ? "bg-primary" : "bg-muted-foreground/40"}`}
              />
              <span>
                {tx(name)}: {on ? tx("set up") : tx("not set up")}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h4 className="text-sm font-medium text-foreground">{tx("Database diagram check")}</h4>
        {inSync ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {tx(
              "The live foreign keys of the app's own tables (schema public) match the Database relations diagram.",
            )}
          </p>
        ) : (
          <div className="mt-1 space-y-2 text-sm">
            <p>
              {tx(
                "The Database relations diagram is out of date. Rebuild the code diagrams to redraw it.",
              )}
            </p>
            {drift.onlyLive.length > 0 && (
              <div>
                <p className="text-muted-foreground">{tx("Only in the live database:")}</p>
                <ul className="font-mono text-xs">
                  {drift.onlyLive.map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
            {drift.onlyDrawn.length > 0 && (
              <div>
                <p className="text-muted-foreground">{tx("Only in the diagram:")}</p>
                <ul className="font-mono text-xs">
                  {drift.onlyDrawn.map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
          {tx("Foreign keys ({n})", { n: d.foreignKeys.length })}
        </summary>
        <ul className="mt-1 space-y-1 font-mono text-xs">
          {d.foreignKeys.map((f) => (
            <li key={`${f.from}.${f.columns.join(",")}->${f.to}`}>
              {f.from}({f.columns.join(", ")}) → {f.to}
              {f.on_delete !== "no action" ? ` · ${f.on_delete}` : ""}
            </li>
          ))}
        </ul>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
          {tx("Tables and estimated rows ({n})", { n: d.tables.length })}
        </summary>
        <ul className="mt-1 grid gap-1 font-mono text-xs sm:grid-cols-2">
          {byRows.map((t) => (
            <li key={`${t.schema}.${t.name}`}>
              {t.schema}.{t.name}: {t.rows.toLocaleString("en")}
            </li>
          ))}
        </ul>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
          {tx("Scheduled jobs ({n})", { n: d.jobs.length })}
        </summary>
        <ul className="mt-1 space-y-1 font-mono text-xs">
          {d.jobs.map((j) => (
            <li key={j.path}>
              {j.path.replace("/api/public/jobs/", "")} · {j.feature}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export default function ArchitectureSection() {
  const { tx } = useI18n();
  const load = useServerFn(getArchitecture);
  const q = useQuery({ queryKey: ["architecture"], queryFn: () => load(), staleTime: 60_000 });
  return (
    <div className="space-y-5">
      <SettingsCard
        title={tx("Architecture overview")}
        icon={Boxes}
        layout="stack"
        description={tx("Diagrams checked against the code on {date}.", {
          date: diagramsMeta.as_of,
        })}
      >
        <p className="text-sm text-muted-foreground">
          {tx(
            "Tech Radar is a TanStack Start app (React 19) served by Vercel Node.js functions. The browser reads and writes Supabase Postgres directly as the signed-in person, so row-level security and definer functions are the real permission checks; the server adds admin checks, jobs, the public API and outside services. Supabase also provides sign-in, private file storage and live updates.",
          )}
        </p>
        <p className="text-sm">
          <a
            className="underline underline-offset-2"
            href={`${REPO_DIAGRAMS}/ARCHITECTURE.md`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {tx("ARCHITECTURE.md on GitHub")}
          </a>
        </p>
      </SettingsCard>
      <SystemMapCard />
      <DomainMapCard />
      <div className="grid gap-4 lg:grid-cols-2">
        {DIAGRAMS.map((def) => (
          <DiagramCard key={def.id} def={def} />
        ))}
      </div>
      <UnlinkedTablesCard />
      <CodeGraphCard />
      <SettingsCard title={tx("How these diagrams are made")} icon={FileText} layout="stack">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{tx("Diagram tools and what each one produced")}</caption>
            <thead>
              <tr className="border-b border-border text-start text-muted-foreground">
                <th scope="col" className="py-2 pe-4 text-start font-medium">
                  {tx("Tool")}
                </th>
                <th scope="col" className="py-2 text-start font-medium">
                  {tx("Produced")}
                </th>
              </tr>
            </thead>
            <tbody>
              {SKILLS.map(([tool, what]) => (
                <tr key={tool} className="border-b border-border last:border-0">
                  <td className="py-2 pe-4 font-medium">{tool}</td>
                  <td className="py-2 text-muted-foreground">{tx(what)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>
      {q.isPending ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : q.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {tx("The live snapshot could not be loaded.")}
        </p>
      ) : (
        <LiveSnapshot view={q.data} />
      )}
    </div>
  );
}
