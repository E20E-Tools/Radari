import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  edgeLanes,
  edgePath,
  neighbourhood,
  type GroupedMap as Layout,
  type MapEdge,
} from "@/lib/dependency-map";
import { useI18n } from "@/lib/i18n";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import { RELATION_INFO, RELATION_TYPES } from "@/lib/relations";

type Pt = { x: number; y: number };

/** Fit a name into a card of the given width (about 7 px per character at 13 px). */
function fit(name: string, width: number): string {
  const max = Math.max(4, Math.floor((width - 40) / 7));
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/**
 * Grouped network: technology cards inside quadrant boxes, links drawn as curves coloured and
 * dashed by type. Hover (or keyboard focus) lights up a card's links and fades the rest.
 * Editors drag from a card's dot to another card to start a new relationship.
 */
export function GroupedMap({
  layout,
  edges,
  selected,
  canLink,
  onOpen,
  onLink,
}: {
  layout: Layout;
  edges: readonly MapEdge[];
  selected: string;
  canLink: boolean;
  onOpen: (id: string) => void;
  onLink: (source: string, target: string) => void;
}) {
  const { t, tx, tl } = useI18n();
  const uid = useId().replaceAll(":", "");
  const svg = useRef<SVGSVGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState("");
  const [drag, setDrag] = useState<{ source: string; from: Pt; to: Pt } | null>(null);
  const boxes = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout.nodes]);
  const shown = edges.filter((e) => boxes.has(e.source) && boxes.has(e.target));
  const lanes = edgeLanes(shown);
  const active = drag?.source || hover || selected;
  const near = active ? neighbourhood(active, shown) : null;
  const degree = useMemo(() => {
    const d = new Map<string, number>();
    for (const e of shown) {
      d.set(e.source, (d.get(e.source) ?? 0) + 1);
      d.set(e.target, (d.get(e.target) ?? 0) + 1);
    }
    return d;
  }, [shown]);

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 3])
      .clickDistance(5)
      .filter(
        (event) =>
          event.type === "wheel" ||
          (!event.button &&
            !event.target.closest('[role="button"]') &&
            !event.target.closest("[data-link-handle]")),
      )
      .on("zoom", (event) =>
        setView({ x: event.transform.x, y: event.transform.y, k: event.transform.k }),
      );
    zoomRef.current = behavior;
    const surface = select(el);
    surface.call(behavior).on("dblclick.zoom", null);
    surface.call(behavior.transform, zoomIdentity);
    return () => {
      surface.on(".zoom", null);
      zoomRef.current = null;
    };
  }, [layout.height]);

  const zoomBy = (factor: number) => {
    if (svg.current && zoomRef.current)
      select(svg.current).call(zoomRef.current.scaleBy, factor, [
        layout.width / 2,
        layout.height / 2,
      ]);
  };
  const reset = () => {
    if (svg.current && zoomRef.current)
      select(svg.current).call(zoomRef.current.transform, zoomIdentity);
  };
  /** Screen point → map coordinates (inverse of the viewBox scaling and the zoom transform). */
  const toMap = (clientX: number, clientY: number): Pt => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
  };
  const startDrag = (e: PointerEvent, id: string, from: Pt) => {
    e.stopPropagation();
    e.preventDefault();
    svg.current?.setPointerCapture(e.pointerId);
    setDrag({ source: id, from, to: from });
  };
  const moveDrag = (e: PointerEvent) => {
    if (drag) setDrag({ ...drag, to: toMap(e.clientX, e.clientY) });
  };
  const endDrag = (e: PointerEvent) => {
    if (!drag) return;
    svg.current?.releasePointerCapture(e.pointerId);
    const hit = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-node-id]")
      ?.getAttribute("data-node-id");
    const source = drag.source;
    setDrag(null);
    if (hit && hit !== source) onLink(source, hit);
  };
  const showLabels = (e: MapEdge) =>
    active ? e.source === active || e.target === active : view.k >= 1.6;

  return (
    <div className="relative">
      <div className="absolute end-2 top-2 z-10 flex gap-1">
        <Button
          variant="outline"
          size="icon"
          onClick={() => zoomBy(1.25)}
          aria-label={tx("Zoom in")}
          title={tx("Zoom in")}
        >
          <Plus />
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={() => zoomBy(0.8)}
          aria-label={tx("Zoom out")}
          title={tx("Zoom out")}
        >
          <Minus />
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={reset}
          aria-label={tx("Reset view")}
          title={tx("Reset view")}
        >
          <RotateCcw className="size-4" />
        </Button>
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role="group"
        aria-label={tx("Technology dependency network")}
        className={`w-full touch-none rounded-lg border border-border bg-card ${drag ? "cursor-crosshair" : ""}`}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => !drag && setHover("")}
      >
        <defs>
          {RELATION_TYPES.filter((r) => !RELATION_INFO[r].symmetric).map((r) => (
            <marker
              key={r}
              id={`${uid}-${r}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill={RELATION_INFO[r].color} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {layout.groups.map((g) => (
            <g key={g.id} aria-hidden="true">
              <rect
                x={g.x}
                y={g.y}
                width={g.w}
                height={g.h}
                rx="12"
                fill="var(--muted)"
                fillOpacity="0.45"
                stroke="var(--border)"
              />
              <text
                x={g.x + 14}
                y={g.y + 21}
                fontSize="13"
                fontWeight="600"
                fill="var(--muted-foreground)"
              >
                {tl(g.label)}
              </text>
            </g>
          ))}
          {shown.map((e, i) => {
            const a = boxes.get(e.source)!;
            const b = boxes.get(e.target)!;
            const { d, mid } = edgePath(a, b, lanes[i]);
            const info = RELATION_INFO[e.type];
            const lit = !active || e.source === active || e.target === active;
            return (
              <g key={`${e.source}:${e.target}:${e.type}`} pointerEvents="none">
                <path
                  d={d}
                  fill="none"
                  stroke={info.color}
                  strokeWidth={active && lit ? 2.6 : 1.6}
                  strokeOpacity={lit ? (active ? 0.95 : 0.6) : 0.08}
                  strokeDasharray={info.dash}
                  markerEnd={info.symmetric ? undefined : `url(#${uid}-${e.type})`}
                />
                {showLabels(e) && lit && (
                  <text
                    x={mid.x}
                    y={mid.y + 4}
                    textAnchor="middle"
                    fontSize="12"
                    fill="var(--foreground)"
                    stroke="var(--card)"
                    strokeWidth="4"
                    paintOrder="stroke"
                    strokeLinejoin="round"
                  >
                    {tl(info.word)}
                  </text>
                )}
              </g>
            );
          })}
          {drag && (
            <line
              x1={drag.from.x}
              y1={drag.from.y}
              x2={drag.to.x}
              y2={drag.to.y}
              stroke="var(--foreground)"
              strokeWidth="2"
              strokeDasharray="5 4"
              pointerEvents="none"
            />
          )}
          {layout.nodes.map((n) => {
            const faded = near && !near.has(n.id);
            const isSel = selected === n.id;
            const links = degree.get(n.id) ?? 0;
            const handle = { x: n.x + n.w, y: n.y + n.h / 2 };
            return (
              <g
                key={n.id}
                data-node-id={n.id}
                opacity={faded ? 0.3 : 1}
                onPointerEnter={() => !drag && setHover(n.id)}
                onPointerLeave={() => !drag && setHover("")}
              >
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={tx("{name} · {ring} · {n} links", {
                    name: n.name ?? n.id,
                    ring: t(`ring.${n.ring}` as never),
                    n: links,
                  })}
                  aria-pressed={isSel}
                  className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-ring focus-visible:[&>rect]:[stroke-width:3px]"
                  onClick={() => onOpen(n.id)}
                  onFocus={() => setHover(n.id)}
                  onBlur={() => setHover("")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(n.id);
                    }
                  }}
                >
                  <title>{n.name ?? n.id}</title>
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx="8"
                    fill="var(--background)"
                    stroke={isSel || hover === n.id ? "var(--foreground)" : "var(--border)"}
                    strokeWidth={isSel ? 2 : 1}
                  />
                  <circle cx={n.x + 14} cy={n.y + n.h / 2} r="5" fill={RING_COLOR_VAR[n.ring]} />
                  <text x={n.x + 26} y={n.y + n.h / 2 + 4.5} fontSize="13" fill="var(--foreground)">
                    {fit(n.name ?? n.id, n.w - (links ? 18 : 0))}
                  </text>
                  {links > 0 && (
                    <text
                      x={n.x + n.w - 12}
                      y={n.y + n.h / 2 + 4.5}
                      fontSize="13"
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                    >
                      {links}
                    </text>
                  )}
                </g>
                {canLink && (
                  <circle
                    data-link-handle=""
                    cx={handle.x}
                    cy={handle.y}
                    r={hover === n.id || drag?.source === n.id ? 7 : 4}
                    fill="var(--background)"
                    stroke="var(--foreground)"
                    strokeWidth="1.5"
                    opacity={hover === n.id || drag?.source === n.id ? 1 : 0.35}
                    className="cursor-crosshair"
                    onPointerDown={(e) => startDrag(e, n.id, handle)}
                  >
                    <title>{tx("Drag to another technology to link them")}</title>
                  </circle>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
