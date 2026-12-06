import { lazy, Suspense, useId, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FolderTree, Network, Search, Target, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { getCodeMap, type CodeMapView } from "@/lib/code-map.functions";
import {
  KIND_LABELS,
  folderLabel,
  routeLabel,
  LINK_DYNAMIC,
  LINK_TYPE_ONLY,
  areaGraph,
  byDistance,
  importCycles,
  impactOf,
  indexCodeMap,
  rankByImpact,
  searchModules,
  summarize,
  type CodeIndex,
} from "@/lib/code-map.shared";
import { SettingsCard } from "../settings-ui";

// Views and checks (codeflow's view menu and issue list) load as their own chunk.
const CodeMapViewsCard = lazy(() =>
  import("./CodeMapViews").then((m) => ({ default: m.CodeMapViewsCard })),
);
const CodeChecksCard = lazy(() =>
  import("./CodeMapViews").then((m) => ({ default: m.CodeChecksCard })),
);

/** Most nodes drawn on each side of a focus diagram; the lists below always show everything. */
const SIDE_LIMIT = 10;

interface DiagramNode {
  key: string;
  label: string;
  /** Full text for the hover title. */
  title: string;
  /** Line weight (link count), 1 when not weighted. */
  weight?: number;
  /** Dashed line: loaded on demand or types only. */
  dashed?: boolean;
}

const short = (text: string, max = 30) =>
  text.length <= max ? text : "…" + text.slice(text.length - max + 1);

/**
 * Three-column picture: what uses the item (left), the item (middle), what it uses (right).
 * Decorative for assistive technology: the same facts are in the lists next to it, which are the
 * keyboard route; clicking a box here is a mouse shortcut to the same selection.
 */
function FocusDiagram({
  label,
  center,
  left,
  right,
  onPick,
}: {
  label: string;
  center: string;
  left: DiagramNode[];
  right: DiagramNode[];
  onPick: (key: string) => void;
}) {
  const { tx } = useI18n();
  const W = 760;
  const BOX_W = 230;
  const BOX_H = 28;
  const GAP = 8;
  const shown = (xs: DiagramNode[]) => xs.slice(0, SIDE_LIMIT);
  const rows = Math.max(
    shown(left).length + (left.length > SIDE_LIMIT ? 1 : 0),
    shown(right).length + (right.length > SIDE_LIMIT ? 1 : 0),
    1,
  );
  const H = Math.max(rows * (BOX_H + GAP) + 40, 100);
  const cy = H / 2;
  const maxWeight = Math.max(
    1,
    ...left.map((n) => n.weight ?? 1),
    ...right.map((n) => n.weight ?? 1),
  );
  const stroke = (w = 1) => 1 + (3 * w) / maxWeight;
  const column = (xs: DiagramNode[], x: number, side: "left" | "right") => {
    const list = shown(xs);
    const count = list.length + (xs.length > SIDE_LIMIT ? 1 : 0);
    const top = cy - (count * (BOX_H + GAP) - GAP) / 2;
    return (
      <g>
        {list.map((n, i) => {
          const y = top + i * (BOX_H + GAP);
          const mid = y + BOX_H / 2;
          const x1 = side === "left" ? x + BOX_W : x;
          const x2 = side === "left" ? (W - BOX_W) / 2 : (W + BOX_W) / 2;
          const c = (x1 + x2) / 2;
          return (
            <g key={n.key} className="cursor-pointer" onClick={() => onPick(n.key)}>
              <title>{n.title}</title>
              <path
                d={`M${x1},${mid} C${c},${mid} ${c},${cy} ${x2},${cy}`}
                className="fill-none stroke-muted-foreground/50"
                strokeWidth={stroke(n.weight)}
                strokeDasharray={n.dashed ? "4 3" : undefined}
              />
              <rect
                x={x}
                y={y}
                width={BOX_W}
                height={BOX_H}
                rx={6}
                className="fill-card stroke-border hover:stroke-primary"
              />
              <text x={x + 10} y={mid + 4} className="fill-foreground text-[12px]">
                {short(n.label)}
              </text>
            </g>
          );
        })}
        {xs.length > SIDE_LIMIT && (
          <text
            x={x + 10}
            y={top + list.length * (BOX_H + GAP) + BOX_H / 2 + 4}
            className="fill-muted-foreground text-[12px]"
          >
            {tx("and {n} more (see the list)", { n: xs.length - SIDE_LIMIT })}
          </text>
        )}
      </g>
    );
  };
  return (
    <figure className="m-0 hidden sm:block">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={label}
        preserveAspectRatio="xMidYMid meet"
      >
        <text
          x={BOX_W / 2}
          y={16}
          textAnchor="middle"
          className="fill-muted-foreground text-[12px]"
        >
          {tx("Used by ({n})", { n: left.length })}
        </text>
        <text
          x={W - BOX_W / 2}
          y={16}
          textAnchor="middle"
          className="fill-muted-foreground text-[12px]"
        >
          {tx("Uses ({n})", { n: right.length })}
        </text>
        {column(left, 0, "left")}
        {column(right, W - BOX_W, "right")}
        <g>
          <title>{center}</title>
          <rect
            x={(W - BOX_W) / 2}
            y={cy - BOX_H / 2 - 4}
            width={BOX_W}
            height={BOX_H + 8}
            rx={8}
            className="fill-primary stroke-primary"
          />
          <text
            x={W / 2}
            y={cy + 4}
            textAnchor="middle"
            className="fill-primary-foreground text-[12px] font-semibold"
          >
            {short(center, 32)}
          </text>
        </g>
      </svg>
      <figcaption className="mt-1 text-xs text-muted-foreground">
        {tx(
          "Lines run from the file that imports to the file it imports. Dashed lines are loaded on demand or carry types only.",
        )}
      </figcaption>
    </figure>
  );
}

function PickButton({
  pressed,
  onClick,
  children,
  wrap,
}: {
  /** Wrap long paths instead of cutting them (narrow table cells). */
  wrap?: boolean;
  pressed?: boolean | undefined;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-8 w-full rounded-md ${wrap ? "break-all" : "truncate"} px-2 text-start font-mono text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-primary/10 aria-pressed:font-semibold pointer-coarse:min-h-11`}
    >
      {children}
    </button>
  );
}

function linkNote(flags: number, tx: (s: string) => string) {
  const notes = [];
  if (flags & LINK_DYNAMIC) notes.push(tx("on demand"));
  if (flags & LINK_TYPE_ONLY) notes.push(tx("types only"));
  return notes.length ? ` (${notes.join(", ")})` : "";
}

function Summary({ ix, view }: { ix: CodeIndex; view: CodeMapView }) {
  const { tx } = useI18n();
  const s = useMemo(() => summarize(ix), [ix]);
  const facts: [string, number][] = [
    ["Files", s.modules],
    ["Import links", s.links],
    ["Folders", s.areas],
    ["Routes", s.routes],
    ["Server functions", s.serverFns],
    ["Tables used", s.tables],
    ["Outside packages", s.packages],
    ["Import cycles", s.cycles],
  ];
  return (
    <SettingsCard
      title={tx("Component map")}
      icon={Network}
      layout="stack"
      description={
        view.commit
          ? tx("Built from commit {commit} when this version was deployed.", {
              commit: view.commit.slice(0, 7),
            })
          : tx("Built from the code of this version when it was built.")
      }
    >
      <p className="text-sm text-muted-foreground">
        {tx(
          "Every file under src/ (tests excluded) and the files it imports. Pick a folder or a file to see what it uses, what uses it, and what a change to it can affect. The map is made from the code during each build, so it always matches the running version; it holds file names and counts only, never source code.",
        )}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {facts.map(([label, n]) => (
          <div key={label} className="rounded-lg border border-border p-3">
            <dt className="text-xs text-muted-foreground">{tx(label)}</dt>
            <dd className="font-display text-lg font-semibold tabular-nums">
              {n.toLocaleString("en")}
            </dd>
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}

function AreaMap({ ix, onOpenFile }: { ix: CodeIndex; onOpenFile: (i: number) => void }) {
  const { tx } = useI18n();
  const areas = useMemo(() => areaGraph(ix), [ix]);
  const ordered = useMemo(
    () =>
      [...areas.values()].sort(
        (a, b) => b.modules.length - a.modules.length || a.area.localeCompare(b.area),
      ),
    [areas],
  );
  const [picked, setPicked] = useState(() => ordered[0]?.area ?? ".");
  const area = areas.get(picked) ?? ordered[0];
  const selectId = useId();
  if (!area) return null;
  const node = (l: { area: string; links: number }): DiagramNode => ({
    key: l.area,
    label: folderLabel(l.area),
    title: `${folderLabel(l.area)}: ${l.links}`,
    weight: l.links,
  });
  const path = (i: number) => ix.map.modules[i]!.path;
  return (
    <SettingsCard
      title={tx("Folders and how they connect")}
      icon={FolderTree}
      layout="stack"
      description={tx(
        "Which folders a folder relies on and which rely on it. Thicker lines mean more import links.",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={selectId} className="text-sm font-medium">
          {tx("Folder")}
        </label>
        <select
          id={selectId}
          value={area.area}
          onChange={(e) => setPicked(e.target.value)}
          className="min-h-9 rounded-md border border-input bg-background px-2 text-sm"
        >
          {ordered.map((a) => (
            <option key={a.area} value={a.area}>
              {`${folderLabel(a.area)} (${a.modules.length})`}
            </option>
          ))}
        </select>
      </div>
      <FocusDiagram
        label={tx("Folder {area}: used by {left} folders, uses {right} folders.", {
          area: folderLabel(area.area),
          left: area.usedBy.length,
          right: area.uses.length,
        })}
        center={folderLabel(area.area)}
        left={area.usedBy.map(node)}
        right={area.uses.map(node)}
        onPick={setPicked}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <LinkList
          title={tx("Used by these folders")}
          items={area.usedBy.map((l) => ({
            key: l.area,
            text: folderLabel(l.area),
            note: tx("{n} links", { n: l.links }),
            onClick: () => setPicked(l.area),
          }))}
        />
        <LinkList
          title={tx("Uses these folders")}
          items={area.uses.map((l) => ({
            key: l.area,
            text: folderLabel(l.area),
            note: tx("{n} links", { n: l.links }),
            onClick: () => setPicked(l.area),
          }))}
        />
        <LinkList
          title={tx("Files in this folder")}
          items={area.modules.map((i) => ({
            key: String(i),
            text: path(i).slice(path(i).lastIndexOf("/") + 1),
            onClick: () => onOpenFile(i),
          }))}
        />
      </div>
    </SettingsCard>
  );
}

interface ListItem {
  key: string;
  text: string;
  note?: string | undefined;
  pressed?: boolean | undefined;
  onClick: () => void;
}

function LinkList({ title, items, empty }: { title: string; items: ListItem[]; empty?: string }) {
  const { tx } = useI18n();
  const headingId = useId();
  return (
    <div className="min-w-0">
      <h4 id={headingId} className="mb-1 text-sm font-medium">
        {title} <span className="text-muted-foreground">({items.length})</span>
      </h4>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty ?? tx("None.")}</p>
      ) : (
        <ul aria-labelledby={headingId} className="max-h-72 space-y-0.5 overflow-y-auto pe-1">
          {items.map((it) => (
            <li key={it.key}>
              <PickButton pressed={it.pressed} onClick={it.onClick}>
                {it.text}
                {it.note && <span className="ms-1 text-muted-foreground">{it.note}</span>}
              </PickButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FileExplorer({
  ix,
  selected,
  onSelect,
  headingId,
}: {
  ix: CodeIndex;
  selected: number;
  onSelect: (i: number) => void;
  headingId: string;
}) {
  const { tx } = useI18n();
  const [query, setQuery] = useState("");
  const [withTypes, setWithTypes] = useState(true);
  const searchId = useId();
  const typesId = useId();
  const results = useMemo(() => searchModules(ix, query), [ix, query]);
  const mod = ix.map.modules[selected]!;
  const path = (i: number) => ix.map.modules[i]!.path;
  const impact = useMemo(
    () => impactOf(ix, selected, { includeTypeOnly: withTypes }),
    [ix, selected, withTypes],
  );
  const groups = useMemo(() => byDistance(ix, impact), [ix, impact]);
  const pages = [...impact.keys()]
    .map((i) => ix.map.modules[i]!)
    .filter((m) => m.route)
    .map((m) => routeLabel(m.route!))
    .filter((r, i, all) => all.indexOf(r) === i)
    .sort();
  const uses = ix.uses[selected]!;
  const usedBy = ix.usedBy[selected]!;
  const toNode = (e: { index: number; flags: number }): DiagramNode => ({
    key: String(e.index),
    label: path(e.index),
    title: `src/${path(e.index)}${linkNote(e.flags, tx)}`,
    dashed: e.flags !== 0,
  });
  const facts: [string, ReactNode][] = [
    ["Kind", tx(KIND_LABELS[mod.kind])],
    ["Folder", folderLabel(mod.area)],
    ["Lines", mod.lines.toLocaleString("en")],
  ];
  if (mod.route) facts.push(["Route", routeLabel(mod.route)]);
  if (mod.serverFns) facts.push(["Server functions", mod.serverFns.join(", ")]);
  if (mod.tables) facts.push(["Tables", mod.tables.join(", ")]);
  if (mod.rpcs) facts.push(["Database functions", mod.rpcs.join(", ")]);
  if (mod.packages) facts.push(["Outside packages", mod.packages.join(", ")]);
  return (
    <SettingsCard
      title={tx("Files and change impact")}
      headingId={headingId}
      icon={Target}
      layout="stack"
      description={tx(
        "Find a file, then see its direct links and everything that imports it directly or through other files.",
      )}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <label htmlFor={searchId} className="flex items-center gap-1.5 text-sm font-medium">
            <Search className="size-4" aria-hidden="true" />
            {tx("Find a file, page, server function or table")}
          </label>
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tx("e.g. features, /manage, getArchitecture")}
            autoComplete="off"
          />
          {query.trim() && (
            <LinkList
              title={tx("Matches")}
              empty={tx("No file matches.")}
              items={results.map((i) => ({
                key: String(i),
                text: path(i),
                pressed: i === selected,
                onClick: () => onSelect(i),
              }))}
            />
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <h4 className="break-all font-mono text-sm font-semibold">src/{mod.path}</h4>
            <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{tx(k)}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <FocusDiagram
            label={tx("{file}: used by {left} files, uses {right} files.", {
              file: mod.path,
              left: usedBy.length,
              right: uses.length,
            })}
            center={mod.path.slice(mod.path.lastIndexOf("/") + 1)}
            left={usedBy.map(toNode)}
            right={uses.map(toNode)}
            onPick={(k) => onSelect(Number(k))}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <LinkList
              title={tx("Used by (direct)")}
              items={usedBy.map((e) => ({
                key: String(e.index),
                text: path(e.index) + linkNote(e.flags, tx),
                onClick: () => onSelect(e.index),
              }))}
            />
            <LinkList
              title={tx("Uses (direct)")}
              items={uses.map((e) => ({
                key: String(e.index),
                text: path(e.index) + linkNote(e.flags, tx),
                onClick: () => onSelect(e.index),
              }))}
            />
          </div>
        </div>
      </div>
      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">
            {tx("A change to this file can affect {n} files and {p} routes", {
              n: impact.size,
              p: pages.length,
            })}
          </h4>
          <label
            htmlFor={typesId}
            className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-11"
          >
            <input
              id={typesId}
              type="checkbox"
              checked={withTypes}
              onChange={(e) => setWithTypes(e.target.checked)}
              className="size-4"
            />
            {tx("Count type-only imports")}
          </label>
        </div>
        {pages.length > 0 && (
          <p className="text-sm">
            <span className="text-muted-foreground">{tx("Routes affected:")} </span>
            <span className="font-mono text-xs">{pages.join(", ")}</span>
          </p>
        )}
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx("No other file imports this file.")}</p>
        ) : (
          groups.map(([distance, xs], n) => (
            <details key={distance} open={n === 0} className="rounded-lg border border-border p-2">
              <summary className="min-h-8 cursor-pointer content-center text-sm font-medium">
                {distance === 1
                  ? tx("Directly ({n})", { n: xs.length })
                  : tx("{d} steps away ({n})", { d: distance, n: xs.length })}
              </summary>
              <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">
                {xs.map((i) => (
                  <li key={i} className="min-w-0">
                    <PickButton onClick={() => onSelect(i)}>{path(i)}</PickButton>
                  </li>
                ))}
              </ul>
            </details>
          ))
        )}
      </div>
    </SettingsCard>
  );
}

function Hotspots({ ix, onSelect }: { ix: CodeIndex; onSelect: (i: number) => void }) {
  const { tx } = useI18n();
  const ranked = useMemo(() => rankByImpact(ix).slice(0, 12), [ix]);
  const cycles = useMemo(() => importCycles(ix), [ix]);
  const path = (i: number) => ix.map.modules[i]!.path;
  return (
    <SettingsCard
      title={tx("Most depended-on files")}
      icon={TriangleAlert}
      layout="stack"
      description={tx(
        "Files whose change reaches the most other files. Review changes to these with extra care.",
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">
            {tx("Files ranked by how many other files a change can affect")}
          </caption>
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pe-4 text-start font-medium">
                {tx("File")}
              </th>
              <th scope="col" className="py-2 pe-4 text-end font-medium">
                {tx("Files affected")}
              </th>
              <th scope="col" className="py-2 text-end font-medium">
                {tx("Direct importers")}
              </th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((r) => (
              <tr key={r.index} className="border-b border-border last:border-0">
                <td className="py-1 pe-4">
                  <PickButton wrap onClick={() => onSelect(r.index)}>
                    {path(r.index)}
                  </PickButton>
                </td>
                <td className="py-1 pe-4 text-end tabular-nums">{r.affected}</td>
                <td className="py-1 text-end tabular-nums">{r.direct}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm">
        {cycles.length === 0
          ? tx("No import cycles: no files import each other in a loop when the app loads.")
          : tx("{n} import cycles (files that import each other in a loop when the app loads):", {
              n: cycles.length,
            })}
      </p>
      {cycles.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 font-mono text-xs">
          {cycles.map((c) => (
            <li key={c.join("-")}>{c.map(path).join(" → ")}</li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

function CodeMapBody({ view }: { view: CodeMapView }) {
  const ix = useMemo(() => indexCodeMap(view.map), [view.map]);
  const [selected, setSelected] = useState(
    () => ix.byPath.get("lib/features.ts") ?? rankByImpact(ix)[0]?.index ?? 0,
  );
  const headingId = useId();
  if (ix.map.modules.length === 0) return null;
  // Every pick moves focus to the file card's heading (focusable, tabIndex -1), which also scrolls
  // it into view, so keyboard and screen-reader users land on the new selection.
  const open = (i: number) => {
    setSelected(i);
    requestAnimationFrame(() => document.getElementById(headingId)?.focus());
  };
  return (
    <div className="space-y-5">
      <Summary ix={ix} view={view} />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <CodeMapViewsCard ix={ix} onOpenFile={open} />
      </Suspense>
      <AreaMap ix={ix} onOpenFile={open} />
      <div className="scroll-mt-24">
        <FileExplorer ix={ix} selected={selected} onSelect={open} headingId={headingId} />
      </div>
      <Hotspots ix={ix} onSelect={open} />
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
        <CodeChecksCard ix={ix} onOpenFile={open} />
      </Suspense>
    </div>
  );
}

export default function CodeMapSection() {
  const { tx } = useI18n();
  const load = useServerFn(getCodeMap);
  const q = useQuery({ queryKey: ["code-map"], queryFn: () => load(), staleTime: Infinity });
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (q.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        {tx("The component map could not be loaded.")}
      </p>
    );
  return <CodeMapBody view={q.data} />;
}
