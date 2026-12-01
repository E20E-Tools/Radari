import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeading } from "@/components/PageHeading";
import { formatDateTime } from "@/lib/format-date";
import { RING_TEXT_CLASS } from "@/lib/radar-types";
import {
  getUsageReport,
  removeUsageAlias,
  removeUsageOrg,
  saveUsageAlias,
  saveUsageOrg,
  scanUsageOrgNow,
} from "@/lib/usage-discovery.functions";
import {
  ALIAS_ECOSYSTEMS,
  ECOSYSTEM_LABEL,
  TOKEN_SECRET_DEFAULT,
  normalizeAlias,
  reposFor,
  requestSearch,
  usageDrift,
  type AliasEcosystem,
  type UsageMissing,
  type UsageOrg,
  type UsageReport,
  type UsageTechnology,
} from "@/lib/usage-discovery";

const control =
  "h-9 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const RING_LABEL = { adopt: "Adopt", trial: "Trial", assess: "Assess", hold: "Hold" } as const;
const KEY = ["usage-report"];
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Staff page: which repositories use which technologies, and where the radar and reality differ. */
export function UsageDiscoveryPage() {
  const { tx } = useI18n();
  const load = useServerFn(getUsageReport);
  const q = useQuery({ queryKey: KEY, queryFn: () => load() });
  const data = q.data?.allowed ? q.data : null;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <PageHeading>{tx("Technology usage")}</PageHeading>
        <p className="text-sm text-muted-foreground">
          {tx(
            "What the dependency manifests in connected GitHub organizations use, matched to the radar by exact name or alias. This page never changes the radar; missing technologies go through the normal request flow.",
          )}
        </p>
      </div>
      {q.isLoading && (
        <p role="status" className="text-sm text-muted-foreground">
          {tx("Loading…")}
        </p>
      )}
      {q.error && (
        <p role="alert" className="text-sm text-destructive">
          {tx("Unable to load technology usage.")}
        </p>
      )}
      {q.data && !q.data.allowed && (
        <p className="text-sm text-muted-foreground">
          {tx("Technology usage is available to editors and administrators.")}
        </p>
      )}
      {data && <UsageBody report={data} />}
    </div>
  );
}

function UsageBody({ report }: { report: UsageReport }) {
  const { tx } = useI18n();
  const drift = useMemo(() => usageDrift(report), [report]);
  const lastScan = report.orgs
    .map((o) => o.last_scan_at)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);
  const repoTotal = report.orgs.reduce((n, o) => n + o.repo_count, 0);
  return (
    <>
      <section className="grid gap-4 sm:grid-cols-3" aria-label={tx("Summary")}>
        <Stat
          label={tx("Repositories read")}
          value={repoTotal}
          note={
            lastScan
              ? tx("Last complete scan {v}", { v: formatDateTime(lastScan) })
              : tx("No complete scan yet")
          }
        />
        <Stat
          label={tx("On Hold but still used")}
          value={drift.holdInUse.length}
          tone={drift.holdInUse.length ? "warn" : undefined}
        />
        <Stat
          label={tx("Used but not on the radar")}
          value={report.missing_total}
          note={tx("Hide packages that are not technologies from the Drift tab.")}
        />
      </section>
      <Tabs defaultValue="drift">
        <TabsList className="flex-wrap">
          <TabsTrigger value="drift">{tx("Drift")}</TabsTrigger>
          <TabsTrigger value="technologies">{tx("By technology")}</TabsTrigger>
          <TabsTrigger value="aliases">{tx("Aliases")}</TabsTrigger>
          <TabsTrigger value="orgs">{tx("Organizations")}</TabsTrigger>
        </TabsList>
        <TabsContent value="drift" className="space-y-8 pt-4">
          <DriftSection report={report} />
        </TabsContent>
        <TabsContent value="technologies" className="pt-4">
          <TechnologiesSection technologies={report.technologies} />
        </TabsContent>
        <TabsContent value="aliases" className="pt-4">
          <AliasesSection report={report} />
        </TabsContent>
        <TabsContent value="orgs" className="pt-4">
          <OrgsSection orgs={report.orgs} isAdmin={report.is_admin} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Stat(props: { label: string; value: number; note?: string; tone?: "warn" | undefined }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{props.label}</p>
      <p className={`mt-1 text-2xl font-semibold ${props.tone ? "text-destructive" : ""}`}>
        {props.value}
      </p>
      {props.note && <p className="mt-1 text-xs text-muted-foreground">{props.note}</p>}
    </div>
  );
}

function RingText({ ring }: { ring: UsageTechnology["ring"] }) {
  const { tx } = useI18n();
  return (
    <span className={`font-medium ${RING_TEXT_CLASS[ring] ?? ""}`}>
      {tx(RING_LABEL[ring] ?? ring)}
    </span>
  );
}

function useSaveAlias() {
  const qc = useQueryClient();
  const save = useServerFn(saveUsageAlias);
  return useMutation({
    mutationFn: (v: { itemId: string | null; ecosystem: AliasEcosystem; alias: string }) =>
      save({ data: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.error(errText(e)),
  });
}

function DriftSection({ report }: { report: UsageReport }) {
  const { tx } = useI18n();
  const drift = usageDrift(report);
  const scanned = report.orgs.some((o) => o.last_status === "complete");
  return (
    <>
      <section aria-labelledby="drift-hold" className="space-y-2">
        <h2 id="drift-hold" className="text-lg font-semibold">
          {tx("On Hold but still used")}
        </h2>
        {drift.holdInUse.length ? (
          <TechTable rows={drift.holdInUse} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {tx("No Hold technology was found in a scanned repository.")}
          </p>
        )}
      </section>
      <section aria-labelledby="drift-missing" className="space-y-2">
        <h2 id="drift-missing" className="text-lg font-semibold">
          {tx("Used but not on the radar")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {tx(
            "Most used first. Request a technology to start the normal review, map a package to an existing technology, or hide packages that are not worth a radar entry.",
          )}
        </p>
        {drift.missing.length ? (
          <MissingTable rows={drift.missing} technologies={report.technologies} />
        ) : (
          <p className="text-sm text-muted-foreground">{tx("Nothing unmatched.")}</p>
        )}
        {report.missing_total > drift.missing.length && (
          <p className="text-xs text-muted-foreground">
            {tx("Showing the {n} most used of {total}.", {
              n: drift.missing.length,
              total: report.missing_total,
            })}
          </p>
        )}
      </section>
      <section aria-labelledby="drift-adopt" className="space-y-2">
        <h2 id="drift-adopt" className="text-lg font-semibold">
          {tx("Adopt but not used anywhere")}
        </h2>
        {!scanned ? (
          <p className="text-sm text-muted-foreground">
            {tx("Shown after the first complete scan of an organization.")}
          </p>
        ) : drift.adoptUnused.length ? (
          <ul className="flex flex-wrap gap-2">
            {drift.adoptUnused.map((t) => (
              <li key={t.item_id}>
                <Link
                  to="/tech/$itemId"
                  params={{ itemId: t.item_id }}
                  className="inline-flex min-h-6 items-center rounded-md border border-border px-2 py-1 text-sm hover:bg-muted"
                >
                  {t.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {tx("Every Adopt technology is used somewhere.")}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {tx(
            "Only dependency manifests are read, so services and tools used outside code (for example SaaS products) can appear here even when teams use them.",
          )}
        </p>
      </section>
    </>
  );
}

function MissingTable({
  rows,
  technologies,
}: {
  rows: UsageMissing[];
  technologies: UsageTechnology[];
}) {
  const { tx } = useI18n();
  const save = useSaveAlias();
  const [mapping, setMapping] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const sorted = useMemo(
    () => [...technologies].sort((a, b) => a.name.localeCompare(b.name)),
    [technologies],
  );
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table className="table-stack">
        <TableHeader>
          <TableRow>
            <TableHead>{tx("Package")}</TableHead>
            <TableHead>{tx("Type")}</TableHead>
            <TableHead className="text-right">{tx("Repositories")}</TableHead>
            <TableHead>{tx("Actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((m) => {
            const key = `${m.ecosystem}|${m.package}`;
            return (
              <TableRow key={key}>
                <TableCell className="max-w-[18rem] break-all font-mono text-xs">
                  {m.package}
                  {m.sample.length > 0 && (
                    <span className="mt-1 block font-sans text-xs text-muted-foreground">
                      {m.sample.join(", ")}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-sm">{tx(ECOSYSTEM_LABEL[m.ecosystem])}</TableCell>
                <TableCell className="text-right">{m.repo_count}</TableCell>
                <TableCell>
                  {mapping === key ? (
                    <form
                      className="flex flex-wrap items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!target) return;
                        save.mutate(
                          { itemId: target, ecosystem: m.ecosystem, alias: m.package },
                          { onSuccess: () => setMapping(null) },
                        );
                      }}
                    >
                      <label className="sr-only" htmlFor={`map-${key}`}>
                        {tx("Technology for {p}", { p: m.package })}
                      </label>
                      <select
                        id={`map-${key}`}
                        className={control}
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">{tx("Choose a technology")}</option>
                        {sorted.map((t) => (
                          <option key={t.item_id} value={t.item_id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      <Button size="sm" type="submit" disabled={!target || save.isPending}>
                        {tx("Map")}
                      </Button>
                      <Button
                        size="sm"
                        type="button"
                        variant="ghost"
                        onClick={() => setMapping(null)}
                      >
                        {tx("Cancel")}
                      </Button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm">
                        <Link to="/requests" search={requestSearch(m)}>
                          {tx("Request")}
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTarget("");
                          setMapping(key);
                        }}
                      >
                        {tx("Map to technology")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={save.isPending}
                        onClick={() =>
                          save.mutate({ itemId: null, ecosystem: m.ecosystem, alias: m.package })
                        }
                      >
                        {tx("Hide")}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function TechTable({ rows }: { rows: UsageTechnology[] }) {
  const { tx } = useI18n();
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table className="table-stack">
        <TableHeader>
          <TableRow>
            <TableHead>{tx("Technology")}</TableHead>
            <TableHead>{tx("Ring")}</TableHead>
            <TableHead className="text-right">{tx("Repositories")}</TableHead>
            <TableHead>{tx("Where")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => {
            const repos = reposFor(t);
            return (
              <TableRow key={t.item_id}>
                <TableCell>
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: t.item_id }}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {t.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <RingText ring={t.ring} />
                </TableCell>
                <TableCell className="text-right">{t.repo_count}</TableCell>
                <TableCell>
                  {repos.length ? (
                    <details>
                      <summary className="cursor-pointer text-sm">
                        {tx("{n} repositories", { n: repos.length })}
                      </summary>
                      <ul className="mt-2 space-y-1 text-xs">
                        {repos.map((r) => (
                          <li key={r.repo}>
                            <span className="font-medium">{r.repo}</span>{" "}
                            <span className="font-mono text-muted-foreground">
                              {r.packages.join(", ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <span className="text-sm text-muted-foreground">{tx("Not found")}</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function TechnologiesSection({ technologies }: { technologies: UsageTechnology[] }) {
  const { tx } = useI18n();
  const [text, setText] = useState("");
  const [usedOnly, setUsedOnly] = useState(true);
  const rows = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return technologies.filter(
      (t) => (!usedOnly || t.repo_count > 0) && (!needle || t.name.toLowerCase().includes(needle)),
    );
  }, [technologies, text, usedOnly]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="usage-search">
          {tx("Find a technology")}
        </label>
        <Input
          id="usage-search"
          className="w-64 max-w-full"
          placeholder={tx("Find a technology")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button
          size="sm"
          variant={usedOnly ? "default" : "outline"}
          aria-pressed={usedOnly}
          onClick={() => setUsedOnly((v) => !v)}
        >
          {tx("Used only")}
        </Button>
      </div>
      {rows.length ? (
        <TechTable rows={rows} />
      ) : (
        <p className="text-sm text-muted-foreground">{tx("No technology matches.")}</p>
      )}
    </div>
  );
}

function AliasesSection({ report }: { report: UsageReport }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const save = useSaveAlias();
  const remove = useServerFn(removeUsageAlias);
  const removeM = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.error(errText(e)),
  });
  const names = useMemo(
    () => new Map(report.technologies.map((t) => [t.item_id, t.name])),
    [report.technologies],
  );
  const sorted = useMemo(
    () => [...report.technologies].sort((a, b) => a.name.localeCompare(b.name)),
    [report.technologies],
  );
  const [draft, setDraft] = useState({ itemId: "", ecosystem: "any" as AliasEcosystem, alias: "" });
  const alias = normalizeAlias(draft.alias);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!alias) return;
    save.mutate(
      { itemId: draft.itemId || null, ecosystem: draft.ecosystem, alias },
      { onSuccess: () => setDraft({ ...draft, alias: "" }) },
    );
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {tx(
          "Technologies match packages with the same name (letters and digits only, so Node.js matches nodejs). Add an alias when the package is named differently. End an alias with * to match every package that starts with it, for example org.springframework.boot:*. An alias without a technology hides the package from the missing list.",
        )}
      </p>
      <form
        onSubmit={submit}
        className="flex flex-wrap items-end gap-2"
        aria-label={tx("Add alias")}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="alias-item" className="text-xs text-muted-foreground">
            {tx("Technology")}
          </label>
          <select
            id="alias-item"
            className={control}
            value={draft.itemId}
            onChange={(e) => setDraft({ ...draft, itemId: e.target.value })}
          >
            <option value="">{tx("None — hide this package")}</option>
            {sorted.map((t) => (
              <option key={t.item_id} value={t.item_id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="alias-eco" className="text-xs text-muted-foreground">
            {tx("Type")}
          </label>
          <select
            id="alias-eco"
            className={control}
            value={draft.ecosystem}
            onChange={(e) => setDraft({ ...draft, ecosystem: e.target.value as AliasEcosystem })}
          >
            {ALIAS_ECOSYSTEMS.map((e) => (
              <option key={e} value={e}>
                {e === "any" ? tx("Any") : tx(ECOSYSTEM_LABEL[e])}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="alias-text" className="text-xs text-muted-foreground">
            {tx("Package name")}
          </label>
          <Input
            id="alias-text"
            className="w-72 max-w-full font-mono"
            maxLength={214}
            value={draft.alias}
            aria-invalid={draft.alias !== "" && !alias}
            onChange={(e) => setDraft({ ...draft, alias: e.target.value })}
          />
        </div>
        <Button type="submit" disabled={!alias || save.isPending}>
          {tx("Add alias")}
        </Button>
      </form>
      {report.aliases.length ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table className="table-stack">
            <TableHeader>
              <TableRow>
                <TableHead>{tx("Package name")}</TableHead>
                <TableHead>{tx("Type")}</TableHead>
                <TableHead>{tx("Technology")}</TableHead>
                <TableHead>
                  <span className="sr-only">{tx("Actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.aliases.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="break-all font-mono text-xs">{a.alias}</TableCell>
                  <TableCell className="text-sm">
                    {a.ecosystem === "any" ? tx("Any") : tx(ECOSYSTEM_LABEL[a.ecosystem])}
                  </TableCell>
                  <TableCell className="text-sm">
                    {a.item_id ? (
                      (names.get(a.item_id) ?? a.item_id)
                    ) : (
                      <Badge variant="outline">{tx("Hidden")}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={removeM.isPending}
                      onClick={() => removeM.mutate(a.id)}
                      aria-label={tx("Remove alias {a}", { a: a.alias })}
                    >
                      {tx("Remove")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{tx("No aliases yet.")}</p>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<NonNullable<UsageOrg["last_status"]>, string> = {
  complete: "Complete",
  partial: "Partly read — continues next run",
  failed: "Failed",
};

function OrgsSection({ orgs, isAdmin }: { orgs: UsageOrg[]; isAdmin: boolean }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const save = useServerFn(saveUsageOrg);
  const remove = useServerFn(removeUsageOrg);
  const scan = useServerFn(scanUsageOrgNow);
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const [draft, setDraft] = useState({ org: "", tokenSecret: "" });
  const saveM = useMutation({
    mutationFn: (v: { org: string; tokenSecret: string; enabled: boolean }) => save({ data: v }),
    onSuccess: () => {
      setDraft({ org: "", tokenSecret: "" });
      void refresh();
    },
    onError: (e) => toast.error(errText(e)),
  });
  const removeM = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: refresh,
    onError: (e) => toast.error(errText(e)),
  });
  const scanM = useMutation({
    mutationFn: (id: string) => scan({ data: { id } }),
    onSuccess: (r) => {
      if (r.status === "complete")
        toast.success(tx("Scan complete: {n} repositories read.", { n: r.scanned }));
      else if (r.status === "busy") toast(tx("Another scan is running. Try again shortly."));
      else
        toast(tx("Scan stopped early ({e}). The next run continues.", { e: r.error ?? r.status }));
      void refresh();
    },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {tx(
          "Each organization is read with a read-only GitHub token kept only as a server secret (USAGE_GITHUB_TOKEN, or USAGE_GITHUB_TOKEN_<SUFFIX> per organization). The token never goes into the database or this page. Forks and archived repositories are skipped; unchanged repositories are not read again.",
        )}
      </p>
      {isAdmin && (
        <form
          className="flex flex-wrap items-end gap-2"
          aria-label={tx("Connect organization")}
          onSubmit={(e) => {
            e.preventDefault();
            saveM.mutate({
              org: draft.org.trim(),
              tokenSecret: draft.tokenSecret.trim(),
              enabled: true,
            });
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="org-name" className="text-xs text-muted-foreground">
              {tx("GitHub organization")}
            </label>
            <Input
              id="org-name"
              required
              maxLength={39}
              className="w-56 max-w-full"
              value={draft.org}
              onChange={(e) => setDraft({ ...draft, org: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="org-secret" className="text-xs text-muted-foreground">
              {tx("Secret name")}
            </label>
            <Input
              id="org-secret"
              maxLength={51}
              placeholder={TOKEN_SECRET_DEFAULT}
              className="w-72 max-w-full font-mono"
              value={draft.tokenSecret}
              onChange={(e) => setDraft({ ...draft, tokenSecret: e.target.value })}
            />
          </div>
          <Button type="submit" disabled={!draft.org.trim() || saveM.isPending}>
            {tx("Connect")}
          </Button>
        </form>
      )}
      {orgs.length ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table className="table-stack">
            <TableHeader>
              <TableRow>
                <TableHead>{tx("Organization")}</TableHead>
                <TableHead>{tx("Status")}</TableHead>
                <TableHead className="text-right">{tx("Repositories")}</TableHead>
                {isAdmin && <TableHead>{tx("Secret")}</TableHead>}
                {isAdmin && (
                  <TableHead>
                    <span className="sr-only">{tx("Actions")}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {orgs.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">
                    {o.org}
                    {!o.enabled && (
                      <Badge variant="outline" className="ml-2">
                        {tx("Paused")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {o.scanning
                      ? tx("Scanning now")
                      : o.last_status
                        ? tx(STATUS_LABEL[o.last_status])
                        : tx("Waiting for the first scan")}
                    {o.last_scan_at && (
                      <span className="block text-xs text-muted-foreground">
                        {tx("Last complete {v}", { v: formatDateTime(o.last_scan_at) })}
                      </span>
                    )}
                    {isAdmin && o.last_error && (
                      <span className="block text-xs text-destructive">{o.last_error}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{o.repo_count}</TableCell>
                  {isAdmin && (
                    <TableCell className="text-sm">
                      <code className="text-xs">{o.token_secret}</code>
                      <span
                        className={`block text-xs ${o.secret_configured ? "text-muted-foreground" : "text-destructive"}`}
                      >
                        {o.secret_configured ? tx("Configured") : tx("Not configured")}
                      </span>
                    </TableCell>
                  )}
                  {isAdmin && (
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={scanM.isPending || o.scanning || !o.secret_configured}
                          onClick={() => scanM.mutate(o.id)}
                        >
                          {tx("Scan now")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            saveM.mutate({
                              org: o.org,
                              tokenSecret: o.token_secret ?? "",
                              enabled: !o.enabled,
                            })
                          }
                        >
                          {o.enabled ? tx("Pause") : tx("Resume")}
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button size="sm" variant="ghost" disabled={removeM.isPending}>
                              {tx("Remove")}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{tx("Remove {o}?", { o: o.org })}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {tx(
                                  "Its repositories and findings are deleted. Aliases and the radar are not changed.",
                                )}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tx("Cancel")}</AlertDialogCancel>
                              <AlertDialogAction onClick={() => removeM.mutate(o.id)}>
                                {tx("Remove")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {isAdmin
            ? tx("No organization connected yet.")
            : tx("No organization connected yet. An administrator connects GitHub organizations.")}
        </p>
      )}
    </div>
  );
}
