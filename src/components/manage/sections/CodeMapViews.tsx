/**
 * Component map -> Views and Checks (codeflow's view menu and issue list). Loaded as its own chunk
 * after the map arrives. Every picture is decorative for assistive technology (components-06): the
 * same facts are in the table or list under it, which is also the keyboard route; clicking a shape
 * is a mouse shortcut. Matrix and Tree are plain HTML and are their own text version.
 */
import { useId, useMemo, useState, type ReactNode } from "react";
import { ClipboardCheck, LayoutGrid } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { KIND_LABELS, folderLabel, type CodeIndex, type ModuleKind } from "@/lib/code-map.shared";
import {
  KIND_ORDER,
  VIEWS,
  circlePoints,
  codeChecks,
  colorScale,
  flowLayout,
  folderLinks,
  folderMatrix,
  folderTree,
  folders,
  forceLayout,
  groupKey,
  groupLabel,
  isViewId,
  kindLayers,
  topFolder,
  treemapLayout,
  type ColorBy,
  type FolderInfo,
  type FolderLink,
  type FolderNode,
  type ViewId,
} from "@/lib/code-map-views";
import { SettingsCard } from "../settings-ui";

const W = 900;
const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const clip = (text: string, chars: number) =>
  chars < 2 ? "" : text.length <= chars ? text : text.slice(0, Math.max(1, chars - 1)) + "…";
const areaName = (area: string) => (area === "." ? "src/" : area);

/**
 * Layouts are worked out once per map and kept while the page is open, so switching views or
 * returning to one does not redo them (the map only changes with a new deploy).
 */
const layoutCache = new WeakMap<CodeIndex, Map<string, unknown>>();
function cached<T>(ix: CodeIndex, key: string, make: () => T): T {
  let m = layoutCache.get(ix);
  if (!m) layoutCache.set(ix, (m = new Map()));
  if (!m.has(key)) m.set(key, make());
  return m.get(key) as T;
}

/**
 * A native disclosure whose content is only rendered while it is open: closed tables, tree
 * branches and check lists would otherwise put thousands of hidden rows on the page.
 */
function Disclosure({
  summary,
  summaryClassName,
  className,
  initialOpen = false,
  children,
}: {
  summary: ReactNode;
  summaryClassName: string;
  className?: string;
  initialOpen?: boolean;
  children: () => ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <details open={open} className={className} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={summaryClassName}>{summary}</summary>
      {open && children()}
    </details>
  );
}

interface ViewProps {
  ix: CodeIndex;
  colorBy: ColorBy;
  colors: Map<string, string>;
  focus: string | null;
  setFocus: (area: string | null) => void;
  onOpenFile: (i: number) => void;
}

/** Colour of a folder: its top-level folder, or the kind most of its files have. */
function folderColor(ix: CodeIndex, f: FolderInfo, by: ColorBy, colors: Map<string, string>) {
  if (by === "folder") return colors.get(topFolder(f.area)) ?? "#64748b";
  const n = new Map<string, number>();
  for (const i of f.files)
    n.set(ix.map.modules[i]!.kind, (n.get(ix.map.modules[i]!.kind) ?? 0) + 1);
  const top = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "module";
  return colors.get(top) ?? "#64748b";
}

/** Picture (wider screens) plus its text version in a disclosure. */
function Picture({
  label,
  height,
  children,
  text,
}: {
  label: string;
  height: number;
  children: ReactNode;
  /** The same facts as a table; built only when the disclosure is opened. */
  text: () => ReactNode;
}) {
  const { tx } = useI18n();
  return (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-lg border border-border bg-background sm:block">
        <svg
          viewBox={`0 0 ${W} ${height}`}
          className="h-auto w-full"
          aria-hidden="true"
          data-code-map-picture={label}
        >
          {children}
        </svg>
      </div>
      <p className="text-sm text-muted-foreground sm:hidden">
        {tx("The picture needs a wider screen. The table below has the same facts.")}
      </p>
      <Disclosure
        className="rounded-lg border border-border"
        summaryClassName="flex min-h-10 cursor-pointer items-center px-3 text-sm font-medium"
        summary={tx("Same facts as a table")}
      >
        {() => (
          <div
            className="max-h-[28rem] overflow-auto border-t border-border p-3"
            tabIndex={0}
            role="region"
            aria-label={tx("Same facts as a table")}
          >
            {text()}
          </div>
        )}
      </Disclosure>
    </div>
  );
}

function SimpleTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: (string | number | ReactNode)[][];
}) {
  const { tx } = useI18n();
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border text-muted-foreground">
          {head.map((h, n) => (
            <th
              key={h}
              scope="col"
              className={`py-1.5 pe-3 font-medium ${typeof rows[0]?.[n] === "number" ? "text-end" : "text-start"}`}
            >
              {tx(h)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, n) => (
          <tr key={n} className="border-b border-border last:border-0">
            {r.map((c, j) => (
              <td
                key={j}
                className={`py-1 pe-3 ${typeof c === "number" ? "text-end tabular-nums" : "font-mono text-xs break-all"}`}
              >
                {typeof c === "number" ? c.toLocaleString("en") : c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const linkRows = (links: FolderLink[]) =>
  links.map((l) => [folderLabel(l.from), folderLabel(l.to), l.links]);

function FileButton({
  ix,
  i,
  onOpenFile,
}: {
  ix: CodeIndex;
  i: number;
  onOpenFile: (i: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenFile(i)}
      className="min-h-8 rounded-md px-1.5 text-start font-mono text-xs break-all hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
    >
      {ix.map.modules[i]!.path}
    </button>
  );
}

/* --------------------------------------------------------------------- Graph */

function GraphView({ ix, colorBy, colors, focus, setFocus }: ViewProps) {
  const { tx } = useI18n();
  const H = 600;
  const fs = cached(ix, "folders", () => folders(ix));
  const links = cached(ix, "links", () => folderLinks(ix));
  const pts = cached(ix, "graph", () => {
    const pos = new Map(fs.map((f, n) => [f.area, n]));
    return forceLayout(
      fs.length,
      links.map((l) => ({ a: pos.get(l.from)!, b: pos.get(l.to)!, weight: l.links })),
      W,
      H,
    );
  });
  const pos = new Map(fs.map((f, n) => [f.area, n]));
  const max = Math.max(1, ...links.map((l) => l.links));
  const on = (l: FolderLink) => !focus || l.from === focus || l.to === focus;
  return (
    <Picture
      label="graph"
      height={H}
      text={() => (
        <SimpleTable
          caption={tx("Imports between folders")}
          head={["From folder", "To folder", "Imports"]}
          rows={linkRows(links)}
        />
      )}
    >
      {links.map((l) => {
        const a = pts[pos.get(l.from)!]!;
        const b = pts[pos.get(l.to)!]!;
        return (
          <line
            key={`${l.from}>${l.to}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            strokeWidth={0.6 + (3 * l.links) / max}
            className={on(l) ? "stroke-foreground/40" : "stroke-foreground/5"}
          >
            <title>{`${folderLabel(l.from)} → ${folderLabel(l.to)}: ${l.links}`}</title>
          </line>
        );
      })}
      {fs.map((f, n) => {
        const p = pts[n]!;
        const r = 5 + Math.sqrt(f.files.length) * 2.4;
        const dim =
          focus &&
          focus !== f.area &&
          !links.some((l) => on(l) && (l.from === f.area || l.to === f.area));
        return (
          <g
            key={f.area}
            className="cursor-pointer"
            opacity={dim ? 0.25 : 1}
            onClick={() => setFocus(focus === f.area ? null : f.area)}
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={r}
              fill={folderColor(ix, f, colorBy, colors)}
              stroke="white"
              strokeWidth={focus === f.area ? 3 : 1}
            />
            <text
              x={p.x}
              y={p.y + r + 11}
              textAnchor="middle"
              fontSize={10}
              className="fill-foreground"
            >
              {areaName(f.area)}
            </text>
            <title>{`${folderLabel(f.area)}: ${f.files.length} files`}</title>
          </g>
        );
      })}
    </Picture>
  );
}

/* --------------------------------------------------------------------- Treemap */

function TreemapView({ ix, colorBy, colors, onOpenFile }: ViewProps) {
  const { tx } = useI18n();
  const H = 620;
  const layout = cached(ix, "treemap", () => treemapLayout(ix, W, H));
  const fs = cached(ix, "folders", () => folders(ix));
  return (
    <Picture
      label="treemap"
      height={H}
      text={() => (
        <SimpleTable
          caption={tx("Folders by size")}
          head={["Folder", "Files", "Lines", "Largest file"]}
          rows={[...fs]
            .sort((a, b) => b.lines - a.lines)
            .map((f) => [
              folderLabel(f.area),
              f.files.length,
              f.lines,
              f.files[0] === undefined ? "" : fileName(ix.map.modules[f.files[0]]!.path),
            ])}
        />
      )}
    >
      {layout.map((f) => (
        <g key={f.area}>
          <rect
            x={f.rect.x}
            y={f.rect.y}
            width={f.rect.w}
            height={f.rect.h}
            className="fill-muted stroke-background"
            strokeWidth={2}
          />
          {f.rect.h > 30 && f.rect.w > 40 && (
            <text
              x={f.rect.x + 4}
              y={f.rect.y + 11}
              fontSize={10}
              className="fill-foreground font-semibold"
            >
              {clip(areaName(f.area), Math.floor(f.rect.w / 6))}
            </text>
          )}
          {f.files.map(({ index, rect }) => {
            const m = ix.map.modules[index]!;
            return (
              <g key={index} className="cursor-pointer" onClick={() => onOpenFile(index)}>
                <rect
                  x={rect.x}
                  y={rect.y}
                  width={Math.max(0, rect.w - 1)}
                  height={Math.max(0, rect.h - 1)}
                  fill={colors.get(groupKey(ix, index, colorBy)) ?? "#64748b"}
                  fillOpacity={0.75}
                />
                {rect.w > 50 && rect.h > 14 && (
                  <text
                    x={rect.x + 3}
                    y={rect.y + 11}
                    fontSize={9}
                    className="pointer-events-none fill-white"
                  >
                    {clip(fileName(m.path), Math.floor(rect.w / 5.4))}
                  </text>
                )}
                <title>{`${m.path}: ${m.lines} lines`}</title>
              </g>
            );
          })}
        </g>
      ))}
    </Picture>
  );
}

/* --------------------------------------------------------------------- Matrix */

function MatrixView({ ix, focus, setFocus }: ViewProps) {
  const { tx } = useI18n();
  const mx = cached(ix, "matrix", () => folderMatrix(ix));
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {tx(
          "Rows import from columns. Darker cells have more imports; the shaded diagonal counts imports inside one folder. Pick a row name to highlight it.",
        )}
      </p>
      <div
        role="region"
        aria-label={tx("Folder import matrix")}
        tabIndex={0}
        className="max-h-[36rem] overflow-auto rounded-lg border border-border"
      >
        <table className="border-collapse text-xs">
          <caption className="sr-only">
            {tx("Number of imports from each folder (row) to each folder (column)")}
          </caption>
          <thead className="sticky top-0 z-10 bg-background">
            <tr>
              <th
                scope="col"
                className="sticky start-0 z-10 bg-background p-1 text-start font-medium"
              >
                {tx("From \\ To")}
              </th>
              {mx.areas.map((a) => (
                <th key={a} scope="col" className="h-36 p-0.5 align-bottom font-normal">
                  <span className="inline-block max-h-36 rotate-180 overflow-hidden font-mono [writing-mode:vertical-rl]">
                    {areaName(a)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mx.areas.map((row, r) => (
              <tr key={row} className={focus === row ? "outline-2 outline-primary" : undefined}>
                <th scope="row" className="sticky start-0 bg-background p-0 text-start font-normal">
                  <button
                    type="button"
                    aria-pressed={focus === row}
                    onClick={() => setFocus(focus === row ? null : row)}
                    className="min-h-6 w-full whitespace-nowrap px-1 text-start font-mono hover:bg-muted aria-pressed:font-semibold pointer-coarse:min-h-11"
                  >
                    {areaName(row)}
                  </button>
                </th>
                {mx.counts[r]!.map((v, c) => {
                  const alpha = v === 0 ? 0 : 0.15 + 0.85 * Math.min(1, v / Math.max(1, mx.max));
                  return (
                    <td
                      key={c}
                      className={`min-w-6 border border-border/50 p-0.5 text-center tabular-nums ${r === c ? "bg-muted" : ""} ${r !== c && alpha > 0.55 ? "text-white" : ""}`}
                      style={
                        r === c || v === 0
                          ? undefined
                          : { backgroundColor: `rgb(37 99 235 / ${alpha})` }
                      }
                    >
                      {v || ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- Tree */

function Branch({
  ix,
  node,
  depth,
  onOpenFile,
}: {
  ix: CodeIndex;
  node: FolderNode;
  depth: number;
  onOpenFile: (i: number) => void;
}) {
  const { tx } = useI18n();
  return (
    <Disclosure
      initialOpen={depth === 0}
      className="ps-1"
      summaryClassName="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-muted"
      summary={
        <>
          <span className="font-mono font-medium">{depth === 0 ? "src/" : `${node.name}/`}</span>
          <span className="text-xs text-muted-foreground">
            {tx("{n} files, {lines} lines", {
              n: node.count,
              lines: node.lines.toLocaleString("en"),
            })}
          </span>
        </>
      }
    >
      {() => (
        <div className="ms-3 border-s border-border ps-2">
          {node.folders.map((f) => (
            <Branch key={f.path} ix={ix} node={f} depth={depth + 1} onOpenFile={onOpenFile} />
          ))}
          {node.files.length > 0 && (
            <ul className="space-y-0.5 py-1">
              {node.files.map((i) => {
                const m = ix.map.modules[i]!;
                return (
                  <li key={i} className="flex flex-wrap items-center gap-x-2">
                    <button
                      type="button"
                      onClick={() => onOpenFile(i)}
                      className="min-h-7 rounded-md px-1 text-start font-mono text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
                    >
                      {fileName(m.path)}
                    </button>
                    <span className="text-xs text-muted-foreground">
                      {tx(KIND_LABELS[m.kind])}, {tx("{n} lines", { n: m.lines })}
                      {m.route ? ` · ${m.route}` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Disclosure>
  );
}

function TreeView({ ix, onOpenFile }: ViewProps) {
  const { tx } = useI18n();
  const tree = cached(ix, "tree", () => folderTree(ix));
  return (
    <div
      className="max-h-[36rem] overflow-auto rounded-lg border border-border p-2"
      tabIndex={0}
      data-code-map-tree
      role="region"
      aria-label={tx("Folder tree")}
    >
      <Branch ix={ix} node={tree} depth={0} onOpenFile={onOpenFile} />
    </div>
  );
}

/* --------------------------------------------------------------------- Flow */

function FlowView({ ix, colors, colorBy }: ViewProps) {
  const { tx } = useI18n();
  const H = 560;
  const links = cached(ix, "links", () => folderLinks(ix));
  const flow = cached(ix, "flow", () => flowLayout(links, H - 40));
  const fs = cached(ix, "folderByArea", () => new Map(folders(ix).map((f) => [f.area, f])));
  const color = (key: string) => {
    const f = fs.get(key);
    return f ? folderColor(ix, f, colorBy, colors) : "#94a3b8";
  };
  const X0 = 230;
  const X1 = W - 230;
  const BAR = 12;
  const label = (k: string) => (k === "Other folders" ? tx("Other folders") : areaName(k));
  return (
    <Picture
      label="flow"
      height={H}
      text={() => (
        <SimpleTable
          caption={tx("Imports from folders (left) to folders (right)")}
          head={["Importing folder", "Imported folder", "Imports"]}
          rows={flow.links.map((l) => [label(l.from), label(l.to), l.links])}
        />
      )}
    >
      <g transform="translate(0 20)">
        {flow.links.map((l) => (
          <path
            key={`${l.from}>${l.to}`}
            d={`M${X0 + BAR},${l.y0} C${W / 2},${l.y0} ${W / 2},${l.y1} ${X1},${l.y1}`}
            fill="none"
            stroke={color(l.from)}
            strokeOpacity={0.35}
            strokeWidth={Math.max(1, l.w)}
          >
            <title>{`${label(l.from)} → ${label(l.to)}: ${l.links}`}</title>
          </path>
        ))}
        {flow.left.map((n) => (
          <g key={`l-${n.key}`}>
            <rect x={X0} y={n.y} width={BAR} height={Math.max(1, n.h)} fill={color(n.key)} />
            <text
              x={X0 - 6}
              y={n.y + n.h / 2 + 3}
              textAnchor="end"
              fontSize={11}
              className="fill-foreground"
            >
              {`${clip(label(n.key), 30)} (${n.value})`}
            </text>
          </g>
        ))}
        {flow.right.map((n) => (
          <g key={`r-${n.key}`}>
            <rect x={X1} y={n.y} width={BAR} height={Math.max(1, n.h)} fill={color(n.key)} />
            <text x={X1 + BAR + 6} y={n.y + n.h / 2 + 3} fontSize={11} className="fill-foreground">
              {`${clip(label(n.key), 30)} (${n.value})`}
            </text>
          </g>
        ))}
      </g>
    </Picture>
  );
}

/* --------------------------------------------------------------------- Cluster */

function ClusterView({ ix, colorBy, colors, onOpenFile }: ViewProps) {
  const { tx } = useI18n();
  const fs = cached(ix, "folders", () => folders(ix));
  const COLS = 6;
  const BW = W / COLS;
  const BH = 130;
  const H = Math.ceil(fs.length / COLS) * BH;
  return (
    <Picture
      label="cluster"
      height={H}
      text={() => (
        <SimpleTable
          caption={tx("Files of each kind in each folder")}
          head={["Folder", ...KIND_ORDER.map((k) => KIND_LABELS[k])]}
          rows={fs.map((f) => [
            folderLabel(f.area),
            ...KIND_ORDER.map((k) => f.files.filter((i) => ix.map.modules[i]!.kind === k).length),
          ])}
        />
      )}
    >
      {fs.map((f, n) => {
        const x = (n % COLS) * BW + 4;
        const y = Math.floor(n / COLS) * BH + 4;
        const w = BW - 8;
        const h = BH - 8;
        const inner = { w: w - 12, h: h - 26 };
        const cell = Math.max(
          5,
          Math.min(18, Math.sqrt((inner.w * inner.h) / Math.max(1, f.files.length))),
        );
        const per = Math.max(1, Math.floor(inner.w / cell));
        return (
          <g key={f.area}>
            <rect x={x} y={y} width={w} height={h} rx={8} className="fill-muted/60 stroke-border" />
            <text x={x + 6} y={y + 14} fontSize={10} className="fill-foreground font-semibold">
              {clip(areaName(f.area), Math.floor(w / 6))}
            </text>
            {f.files.map((i, j) => {
              const m = ix.map.modules[i]!;
              const r = Math.max(1.5, Math.min(cell / 2 - 0.5, 1.5 + Math.sqrt(m.lines) / 6));
              return (
                <circle
                  key={i}
                  cx={x + 6 + (j % per) * cell + cell / 2}
                  cy={y + 22 + Math.floor(j / per) * cell + cell / 2}
                  r={r}
                  fill={colors.get(groupKey(ix, i, colorBy)) ?? "#64748b"}
                  className="cursor-pointer"
                  onClick={() => onOpenFile(i)}
                >
                  <title>{`${m.path} (${KIND_LABELS[m.kind]}, ${m.lines} lines)`}</title>
                </circle>
              );
            })}
          </g>
        );
      })}
    </Picture>
  );
}

/* --------------------------------------------------------------------- Bundle */

function BundleView({ ix, colorBy, colors, focus, setFocus }: ViewProps) {
  const { tx } = useI18n();
  const H = 780;
  const fs = cached(ix, "folders", () => folders(ix));
  const links = cached(ix, "links", () => folderLinks(ix));
  const cx = W / 2;
  const cy = H / 2;
  const R = 230;
  const pts = circlePoints(fs.length, cx, cy, R);
  const pos = new Map(fs.map((f, n) => [f.area, n]));
  const max = Math.max(1, ...links.map((l) => l.links));
  const ordered = [...links].reverse(); // heaviest drawn last, on top
  return (
    <Picture
      label="bundle"
      height={H}
      text={() => (
        <SimpleTable
          caption={tx("Imports between folders")}
          head={["From folder", "To folder", "Imports"]}
          rows={linkRows(links)}
        />
      )}
    >
      {ordered.map((l) => {
        const a = pts[pos.get(l.from)!]!;
        const b = pts[pos.get(l.to)!]!;
        const on = !focus || l.from === focus || l.to === focus;
        const f = fs[pos.get(l.from)!]!;
        // Pull the curve towards the centre: the closer the ends, the shallower the curve.
        const mx = cx + ((a.x + b.x) / 2 - cx) * 0.25;
        const my = cy + ((a.y + b.y) / 2 - cy) * 0.25;
        return (
          <path
            key={`${l.from}>${l.to}`}
            d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`}
            fill="none"
            stroke={folderColor(ix, f, colorBy, colors)}
            strokeOpacity={on ? (focus ? 0.8 : 0.35) : 0.05}
            strokeWidth={0.5 + (3 * l.links) / max}
          >
            <title>{`${folderLabel(l.from)} → ${folderLabel(l.to)}: ${l.links}`}</title>
          </path>
        );
      })}
      {fs.map((f, n) => {
        const p = pts[n]!;
        const deg = (p.angle * 180) / Math.PI;
        const flip = deg > 90 && deg < 270;
        const lx = cx + (R + 10) * Math.cos(p.angle);
        const ly = cy + (R + 10) * Math.sin(p.angle);
        return (
          <g
            key={f.area}
            className="cursor-pointer"
            onClick={() => setFocus(focus === f.area ? null : f.area)}
          >
            <circle
              cx={p.x}
              cy={p.y}
              r={focus === f.area ? 6 : 4}
              fill={folderColor(ix, f, colorBy, colors)}
            />
            <text
              x={lx}
              y={ly}
              dy="0.32em"
              textAnchor={flip ? "end" : "start"}
              transform={`rotate(${flip ? deg - 180 : deg} ${lx} ${ly})`}
              fontSize={10}
              className={`fill-foreground ${focus === f.area ? "font-bold" : ""}`}
            >
              {areaName(f.area)}
            </text>
            <title>{`${folderLabel(f.area)}: ${f.files.length} files`}</title>
          </g>
        );
      })}
    </Picture>
  );
}

/* --------------------------------------------------------------------- Layers */

function LayersView({ ix, colors }: ViewProps) {
  const { tx } = useI18n();
  const { layers, counts } = cached(ix, "layers", () => kindLayers(ix));
  const BOX_H = 54;
  const GAP = 22;
  const H = layers.length * (BOX_H + GAP) + 10;
  const X = 40;
  const BW = 300;
  const ymid = (n: number) => 10 + n * (BOX_H + GAP) + BOX_H / 2;
  const max = Math.max(1, ...counts.flatMap((r, a) => r.filter((_, b) => a !== b)));
  const arcs = counts.flatMap((row, a) =>
    row.map((v, b) => ({ a, b, v })).filter((x) => x.a !== x.b && x.v > 0),
  );
  const label = (k: ModuleKind) => tx(KIND_LABELS[k]);
  return (
    <div className="space-y-3">
      <Picture
        label="layers"
        height={H}
        text={() => (
          <SimpleTable
            caption={tx("Imports from each kind of file (row) to each kind (column)")}
            head={["From \\ To", ...KIND_ORDER.map((k) => KIND_LABELS[k])]}
            rows={KIND_ORDER.map((k, r) => [label(k), ...counts[r]!])}
          />
        )}
      >
        {arcs.map(({ a, b, v }) => {
          const y0 = ymid(a);
          const y1 = ymid(b);
          const down = a < b;
          const x = X + BW;
          const bend = x + 30 + Math.abs(a - b) * 70 + (down ? 0 : 20);
          return (
            <path
              key={`${a}-${b}`}
              d={`M${x},${y0 + (down ? 6 : -6)} C${bend},${y0} ${bend},${y1} ${x},${y1 + (down ? -6 : 6)}`}
              fill="none"
              stroke={down ? "#3b82f6" : "#ef4444"}
              strokeDasharray={down ? undefined : "5 4"}
              strokeOpacity={0.6}
              strokeWidth={0.8 + (5 * v) / max}
            >
              <title>{`${KIND_LABELS[KIND_ORDER[a]!]} → ${KIND_LABELS[KIND_ORDER[b]!]}: ${v}`}</title>
            </path>
          );
        })}
        {layers.map((l, n) => (
          <g key={l.kind}>
            <rect
              x={X}
              y={10 + n * (BOX_H + GAP)}
              width={BW}
              height={BOX_H}
              rx={8}
              className="fill-background"
              stroke={colors.get(l.kind) ?? "#64748b"}
              strokeWidth={2}
            />
            <text
              x={X + 12}
              y={10 + n * (BOX_H + GAP) + 22}
              fontSize={13}
              className="fill-foreground font-semibold"
            >
              {label(l.kind)}
            </text>
            <text
              x={X + 12}
              y={10 + n * (BOX_H + GAP) + 40}
              fontSize={11}
              className="fill-muted-foreground"
            >
              {`${l.files.length} files · ${l.lines.toLocaleString("en")} lines`}
            </text>
          </g>
        ))}
      </Picture>
      <p className="text-sm text-muted-foreground">
        {tx(
          "Solid blue curves go from an outer kind to an inner one (for example a page importing a component). Dashed red curves go the other way, which is worth a look.",
        )}
      </p>
    </div>
  );
}

const RENDER: Record<ViewId, (p: ViewProps) => ReactNode> = {
  graph: GraphView,
  treemap: TreemapView,
  matrix: MatrixView,
  tree: TreeView,
  flow: FlowView,
  cluster: ClusterView,
  bundle: BundleView,
  layers: LayersView,
};
/** Views whose colours can follow folder or kind. */
const COLOURED: ViewId[] = ["graph", "treemap", "flow", "cluster", "bundle"];

export function CodeMapViewsCard({
  ix,
  onOpenFile,
}: {
  ix: CodeIndex;
  onOpenFile: (i: number) => void;
}) {
  const { tx } = useI18n();
  const [view, setView] = useState<ViewId>("graph");
  const [colorBy, setColorBy] = useState<ColorBy>("folder");
  const [focus, setFocus] = useState<string | null>(null);
  const viewId = useId();
  const colorId = useId();
  const colors = useMemo(() => colorScale(ix, colorBy), [ix, colorBy]);
  const def = VIEWS.find((v) => v.id === view)!;
  const coloured = COLOURED.includes(view) || view === "layers";
  const View = RENDER[view];
  return (
    <SettingsCard
      title={tx("Views")}
      icon={LayoutGrid}
      layout="stack"
      description={tx(
        "The same map drawn in different ways, as in codeflow. Pick a folder in Graph, Matrix or Bundle to highlight its links; pick a file to open it in the file explorer below.",
      )}
    >
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={viewId} className="text-sm font-medium">
            {tx("View")}
          </label>
          <select
            id={viewId}
            value={view}
            data-code-map-view
            onChange={(e) => {
              if (isViewId(e.target.value)) setView(e.target.value);
            }}
            className="min-h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {VIEWS.map((v) => (
              <option key={v.id} value={v.id}>
                {tx(v.label)}
              </option>
            ))}
          </select>
        </div>
        {COLOURED.includes(view) && (
          <div className="flex flex-col gap-1">
            <label htmlFor={colorId} className="text-sm font-medium">
              {tx("Colour by")}
            </label>
            <select
              id={colorId}
              value={colorBy}
              onChange={(e) => setColorBy(e.target.value === "kind" ? "kind" : "folder")}
              className="min-h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="folder">{tx("Top folder")}</option>
              <option value="kind">{tx("Kind of file")}</option>
            </select>
          </div>
        )}
        {focus && (
          <button
            type="button"
            onClick={() => setFocus(null)}
            className="min-h-9 rounded-md border border-input px-3 text-sm hover:bg-muted pointer-coarse:min-h-11"
          >
            {tx("Clear highlight ({folder})", { folder: areaName(focus) })}
          </button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{tx(def.hint)}</p>
      {coloured && (
        <ul
          className="hidden flex-wrap gap-x-4 gap-y-1 text-xs sm:flex"
          aria-label={tx("Colour key")}
        >
          {[...colorScale(ix, view === "layers" ? "kind" : colorBy)].map(([k, c]) => (
            <li key={k} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block size-3 rounded-sm"
                style={{ backgroundColor: c }}
              />
              {tx(groupLabel(k, view === "layers" ? "kind" : colorBy))}
            </li>
          ))}
        </ul>
      )}
      <View
        ix={ix}
        colorBy={view === "layers" ? "kind" : colorBy}
        colors={view === "layers" ? colorScale(ix, "kind") : colors}
        focus={focus}
        setFocus={setFocus}
        onOpenFile={onOpenFile}
      />
    </SettingsCard>
  );
}

/* --------------------------------------------------------------------- Checks */

const SHOW = 40;

export function CodeChecksCard({
  ix,
  onOpenFile,
}: {
  ix: CodeIndex;
  onOpenFile: (i: number) => void;
}) {
  const { tx } = useI18n();
  const checks = cached(ix, "checks", () => codeChecks(ix));
  return (
    <SettingsCard
      title={tx("Checks")}
      icon={ClipboardCheck}
      layout="stack"
      description={tx(
        "Points worth a look, worked out from file names, sizes and imports only (the map holds no function or source data). They are prompts for review, not errors.",
      )}
    >
      <ul className="space-y-2">
        {checks.map((c) => (
          <li key={c.id} className="rounded-lg border border-border" data-code-check={c.id}>
            <Disclosure
              summaryClassName="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 px-3 py-2"
              summary={
                <>
                  <span className="font-medium">{tx(c.title)}</span>
                  <span
                    className={`rounded-full px-2 text-xs font-semibold tabular-nums ${c.files.length ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"}`}
                  >
                    {c.groups
                      ? tx("{n} cycles", { n: c.groups.length })
                      : tx("{n} files", { n: c.files.length })}
                  </span>
                  <span className="text-xs text-muted-foreground">{tx(c.rule)}</span>
                </>
              }
            >
              {() => (
                <div className="space-y-2 border-t border-border p-3">
                  <p className="text-sm">
                    <span className="font-medium">{tx("Suggestion:")}</span> {tx(c.action)}
                  </p>
                  {c.files.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{tx("Nothing found.")}</p>
                  ) : c.groups ? (
                    <ul className="list-disc space-y-1 ps-5 font-mono text-xs">
                      {c.groups.map((g) => (
                        <li key={g.join("-")}>
                          {g.map((i) => ix.map.modules[i]!.path).join(" → ")}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <ul className="flex flex-col">
                      {c.files.slice(0, SHOW).map((i) => (
                        <li key={i} className="flex flex-wrap items-center gap-x-2">
                          <FileButton ix={ix} i={i} onOpenFile={onOpenFile} />
                          <span className="text-xs text-muted-foreground">
                            {c.id === "imports"
                              ? tx("imports {n}", { n: ix.uses[i]!.length })
                              : tx("{n} lines", { n: ix.map.modules[i]!.lines })}
                          </span>
                        </li>
                      ))}
                      {c.files.length > SHOW && (
                        <li className="px-1.5 text-xs text-muted-foreground">
                          {tx("…and {n} more.", { n: c.files.length - SHOW })}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </Disclosure>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
