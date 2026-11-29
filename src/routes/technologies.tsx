import { guardFeatureRoute } from "@/lib/feature-provider";
import { TechTable } from "@/components/TechTable";
import { exportExcel } from "@/lib/report-export";
import { FileSpreadsheet, LayoutGrid, Table2 } from "lucide-react";
import { FeatureGate } from "@/lib/feature-provider";
import { safeUrl } from "@/lib/item-guidance";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { teamOptions, itemUsedByTeam } from "@/lib/team-filter";
import { parseSearchParams, searchItems, suggest } from "@/lib/search";
import { useMemo, useState } from "react";
import {
  Bell,
  BellRing,
  ChevronDown,
  Download,
  ExternalLink,
  FileJson,
  Info,
  Link2,
  Pencil,
  Search,
  Share2,
  Lock,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QrShare, SavedSearches, SaveSearchMenuItem } from "@/components/SearchTools";
import { ItemDetail } from "@/components/ItemDetail";
import { ItemEditModal } from "@/components/ItemEditModal";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useMyLockedTechnologies } from "@/lib/perm-services";
import { useTechnologyPolicy } from "@/lib/use-technology-policy";
import { useFollows } from "@/lib/follows";
import { FollowReport } from "@/components/Follows";
import {
  RINGS,
  STATUSES,
  RING_COLOR_VAR,
  type ChangeStatus,
  type RadarItem,
  type RingId,
} from "@/lib/radar-types";

export const Route = createFileRoute("/technologies")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("technologies_list"),
  head: () => ({
    meta: [
      { title: "All Technologies | Tech Radar" },
      {
        name: "description",
        content:
          "Follow radar technologies grouped by ring with expandable details and change notifications.",
      },
      { property: "og:title", content: "All Technologies | Tech Radar" },
      {
        property: "og:description",
        content: "Technologies grouped by Adopt, Trial, Assess and Hold with follow notifications.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>) => {
    const p = parseSearchParams(s);
    const team = typeof s["team"] === "string" ? s["team"].slice(0, 80) : "";
    return {
      q: p.q || undefined,
      section: p.section === "all" ? undefined : p.section,
      team: team || undefined,
    } as {
      q?: string;
      section?: string;
      team?: string;
    };
  },
  component: TechnologiesPage,
});

function TechnologiesPage() {
  const { items, categories } = useRadarStore();
  const label = useCategoryLabel();
  const { t, tx } = useI18n();
  const { canEdit } = useAuth();
  const policy = useTechnologyPolicy();
  const locked = useMyLockedTechnologies();
  const { ids: followed, isFollowing, toggle } = useFollows();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/technologies" });
  const [q, setQState] = useState(search.q ?? "");
  const setQ = (v: string) => {
    setQState(v);
    void navigate({
      search: (p) => {
        const n = { ...p };
        delete n.q;
        return v ? { ...n, q: v } : n;
      },
      replace: true,
    });
  };
  const [status, setStatus] = useState<ChangeStatus | "all">("all");
  const [section, setSection] = useState<string>(search.section ?? "all");
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<RadarItem | null>(null);
  const [editing, setEditing] = useState<RadarItem | null>(null);
  const [view, setView] = useState<"board" | "table">("board");

  const teams = useMemo(() => teamOptions(items), [items]);
  const team = teams.some((o) => o.slug === search.team) ? search.team : undefined;

  const filtered = useMemo(() => {
    const ranked = searchItems(items, { q });
    return ranked.filter(
      (i) =>
        (status === "all" || i.status === status) &&
        (section === "all" || i.quadrant === section) &&
        (!onlyFollowed || followed.includes(i.id)) &&
        (!team || itemUsedByTeam(i, team)),
    );
  }, [items, q, status, section, onlyFollowed, followed, team]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="grid min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {/* Visible title removed for a cleaner page (owner request); kept for screen readers. */}
          <PageHeading className="sr-only">{tx("Technology tracking")}</PageHeading>
          {/* Without a title above it, the count reads as a summary chip next to the follow report. */}
          <p className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground shadow-sm">
            <span>
              <span className="font-semibold tabular-nums text-foreground">{filtered.length}</span>
              {" / "}
              <span className="tabular-nums">{items.length}</span> {tx("technologies")}
            </span>
            <span aria-hidden="true">·</span>
            <span>{tx("Following {n}", { n: followed.length })}</span>
          </p>
          <div>
            <FeatureGate feature="follows">
              <FollowReport />
            </FeatureGate>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-4 gap-2 sm:shrink-0">
          {RINGS.map((r) => (
            <div
              key={r}
              className="min-w-0 rounded-lg border border-border bg-card shadow-sm px-2 py-1.5 text-center sm:px-3"
            >
              <div className="text-lg font-semibold text-foreground">
                {filtered.filter((i) => i.ring === r).length}
              </div>
              <div className="text-xs uppercase tracking-widest text-muted-foreground">
                {t(`ring.${r}` as never)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 space-y-2 rounded-xl border border-border bg-card shadow-sm p-3">
        {/* Search takes its own full line on phones; view switch and export sit below it. */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block min-w-0 flex-1 basis-full sm:basis-0">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              list="tech-suggest"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tx("Search technologies…")}
              aria-label={tx("Search technologies")}
              className="w-full rounded-md border border-border bg-background py-2 ps-9 pe-3 text-sm text-foreground outline-none focus:border-ring"
            />
          </label>
          <div
            role="radiogroup"
            aria-label={tx("View")}
            className="inline-flex shrink-0 rounded-lg border border-border bg-muted/40 p-0.5"
          >
            {(
              [
                ["board", LayoutGrid, tx("Board")],
                ["table", Table2, tx("Table")],
              ] as const
            ).map(([k, Icon, text]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={view === k}
                onClick={() => setView(k)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${view === k ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                <Icon className="size-3.5" aria-hidden />
                {text}
              </button>
            ))}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" type="button" className="shrink-0">
                <Share2 className="me-1 inline size-3.5" />
                {tx("Share & export")}
                <ChevronDown className="ms-1 inline size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => void navigator.clipboard?.writeText(window.location.href)}
              >
                <Link2 className="me-2 size-4" />
                {tx("Copy search link")}
              </DropdownMenuItem>
              <QrShare asMenuItem />
              <DropdownMenuItem
                onSelect={() =>
                  void exportExcel(
                    [
                      {
                        name: "Technologies",
                        headers: [
                          "Technology",
                          "Section",
                          "Ring",
                          "Change",
                          "Owner",
                          "Next review",
                          "Description",
                        ],
                        rows: filtered.map((i) => [
                          i.name,
                          label(i.quadrant),
                          t(`ring.${i.ring}` as never),
                          t(`status.${i.status}`),
                          i.techChampion ?? "",
                          i.nextReviewDate ?? "",
                          i.description,
                        ]),
                      },
                    ],
                    `technologies-${new Date().toISOString().slice(0, 10)}`,
                  )
                }
              >
                <FileSpreadsheet className="me-2 size-4" />
                {tx("Export these {n} results (Excel)", { n: filtered.length })}
              </DropdownMenuItem>
              <FeatureGate feature="public_export_feed">
                <DropdownMenuItem asChild>
                  <a href="/api/public/radar?format=csv">
                    <Download className="me-2 size-4" />
                    {tx("Download CSV (public)")}
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href="/api/public/radar?format=json" target="_blank" rel="noopener noreferrer">
                    <FileJson className="me-2 size-4" />
                    {tx("JSON API")}
                  </a>
                </DropdownMenuItem>
              </FeatureGate>
              <DropdownMenuSeparator />
              <SaveSearchMenuItem current={{ q, section }} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <datalist id="tech-suggest">
          {suggest(items, q).map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <SavedSearches
          current={{ q, section }}
          chipsOnly
          onApply={(sv) => {
            setQState(sv.q);
            setSection(sv.section || "all");
            void navigate({
              search: {
                ...(sv.q ? { q: sv.q } : {}),
                ...(sv.section && sv.section !== "all" ? { section: sv.section } : {}),
              },
              replace: true,
            });
          }}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{tx("Section:")}</span>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={section === "all"}
            onClick={() => {
              setSection("all");
              void navigate({
                search: (p) => {
                  const n = { ...p };
                  delete n.section;
                  return n;
                },
                replace: true,
              });
            }}
            type="button"
          >
            {tx("All sections")}
          </Button>
          {categories.map((c) => (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={section === c.id}
              key={c.id}
              onClick={() => {
                setSection(c.id);
                void navigate({ search: (p) => ({ ...p, section: c.id }), replace: true });
              }}
              type="button"
            >
              {label(c.id)}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{tx("Change:")}</span>
          {(["all", ...STATUSES] as const).map((s) => (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={status === s}
              key={s}
              onClick={() => setStatus(s)}
              type="button"
            >
              {s === "all" ? tx("All changes") : t(`status.${s}`)}
            </Button>
          ))}
          <FeatureGate feature="follows">
            <Button
              variant="outline"
              size="sm"
              aria-pressed={onlyFollowed}
              onClick={() => setOnlyFollowed((v) => !v)}
              type="button"
            >
              <BellRing className="me-1 inline size-3" />
              {tx("Followed only")}
            </Button>
          </FeatureGate>
        </div>
      </div>

      {filtered.length === 0 && items.length > 0 && (
        <div
          role="status"
          className="mt-6 rounded-xl border border-dashed border-border bg-card/60 p-6 text-center"
        >
          <p className="font-medium">{tx("No technologies match these filters")}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {tx("Try another section or change type, or clear the filters to see all {n}.", {
              n: items.length,
            })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 min-h-11"
            onClick={() => {
              setQ("");
              setStatus("all");
              setSection("all");
              setOnlyFollowed(false);
            }}
          >
            {tx("Clear filters")}
          </Button>
        </div>
      )}
      {view === "table" && filtered.length > 0 && <TechTable items={filtered} />}
      <div
        hidden={view === "table" || filtered.length === 0}
        className="mt-6 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
      >
        {RINGS.map((r: RingId) => {
          const list = filtered.filter((i) => i.ring === r);
          return (
            <section
              key={r}
              className="min-w-0 rounded-xl border bg-card/40 p-3"
              style={{ borderColor: `color-mix(in oklab, ${RING_COLOR_VAR[r]} 45%, transparent)` }}
            >
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-foreground">
                <span
                  className="size-2.5 rounded-full"
                  style={{
                    backgroundColor: RING_COLOR_VAR[r],
                    boxShadow: `0 0 8px ${RING_COLOR_VAR[r]}`,
                  }}
                />
                {t(`ring.${r}` as never)}{" "}
                <span className="text-muted-foreground">({list.length})</span>
              </h2>
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tx("None in this ring.")}</p>
              ) : (
                <ul className="space-y-2">
                  {list.map((i) => {
                    const isOpen = open === i.id;
                    const name = i.name ?? "";
                    const following = isFollowing(i.id);
                    const last = i.history[i.history.length - 1];
                    return (
                      <li key={i.id} className="rounded-lg border border-border bg-background/60">
                        <div className="flex items-center gap-1 p-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpen(isOpen ? null : i.id)}
                            aria-expanded={isOpen}
                            type="button"
                            className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-start"
                          >
                            <ChevronDown
                              className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium leading-snug text-foreground [overflow-wrap:anywhere]">
                                {name}
                              </span>
                              <span className="block text-xs leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                                {label(i.quadrant)}
                                {i.status !== "no-change" ? ` · ${t(`status.${i.status}`)}` : ""}
                              </span>
                            </span>
                          </Button>
                          <FeatureGate feature="follows">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => toggle(i.id)}
                              aria-pressed={following}
                              aria-label={following ? tx("Unfollow") : tx("Follow")}
                              title={following ? tx("Unfollow") : tx("Follow")}
                              type="button"
                              className={following ? "text-primary" : "text-muted-foreground"}
                            >
                              {following ? (
                                <BellRing className="size-4" />
                              ) : (
                                <Bell className="size-4" />
                              )}
                            </Button>
                          </FeatureGate>
                          {locked.has(i.id) && (
                            <span
                              className="inline-flex size-8 items-center justify-center text-muted-foreground"
                              title={tx("View only — you can't edit this technology")}
                              aria-label={tx("{name}: view only", { name })}
                            >
                              <Lock className="size-3.5" aria-hidden />
                            </span>
                          )}
                          {!locked.has(i.id) &&
                            (policy.data?.installed === false
                              ? canEdit
                              : policy.data?.items.some(
                                  (c) => c.itemId === i.id && (c.metadata || c.cybersecurity),
                                )) && (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => setEditing(i)}
                                aria-label={tx("Edit {name}", { name })}
                                type="button"
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                            )}
                        </div>
                        {isOpen && (
                          <div className="space-y-2 break-words border-t border-border p-3 text-xs text-muted-foreground">
                            <p className="text-sm text-foreground">
                              {(i.description ?? "") || tx("Not provided")}
                            </p>
                            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                              <dt>{tx("Tech champion")}</dt>
                              <dd className="text-foreground">
                                {i.techChampion || tx("Not provided")}
                              </dd>
                              <dt>{tx("Teams using")}</dt>
                              <dd className="text-foreground">
                                {i.teamsUsing || tx("Not provided")}
                              </dd>
                              <dt>{tx("Licence")}</dt>
                              <dd className="text-foreground">{i.license || tx("Not provided")}</dd>
                              <dt>{tx("Security")}</dt>
                              <dd className="text-foreground">
                                {i.securityStatus || tx("Not provided")}
                              </dd>
                              <dt>{tx("Next review")}</dt>
                              <dd className="text-foreground">
                                {i.nextReviewDate || tx("Not provided")}
                              </dd>
                              <dt>{tx("Last change")}</dt>
                              <dd className="text-foreground">
                                {last
                                  ? `${last.date} · ${t(`ring.${last.ring}` as never)}`
                                  : tx("Not provided")}
                              </dd>
                            </dl>
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSelected(i)}
                                type="button"
                              >
                                <Info className="size-3.5" />
                                {tx("Full details")}
                              </Button>
                              {safeUrl(i.documentationUrl) && (
                                <Button asChild variant="outline" size="sm">
                                  <a
                                    href={safeUrl(i.documentationUrl) ?? undefined}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <ExternalLink className="size-3.5" />
                                    {tx("Docs")}
                                  </a>
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <ItemDetail
        item={selected ? (items.find((x) => x.id === selected.id) ?? selected) : null}
        onClose={() => setSelected(null)}
      />
      {editing && <ItemEditModal item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
