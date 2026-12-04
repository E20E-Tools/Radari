import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { layoutLabels, radarTextScale } from "@/lib/label-layout";
import { useI18n, ringKey } from "@/lib/i18n";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import {
  RINGS,
  RING_COLOR_VAR,
  type Category,
  type RadarItem,
  type RingId,
} from "@/lib/radar-types";

import {
  R_MAX,
  RING_OUTER,
  VB,
  sectorStart,
  clampToRadar,
  type PlottedBlip,
} from "@/lib/radar-geometry";
import type { RadarStyleId } from "@/lib/radar-style";
import {
  computeIndicators,
  countIndicators,
  indicatorKinds,
  indicatorLabels,
  visibleKinds,
  type BlipIndicators,
  type IndicatorGroup,
  type IndicatorKind,
} from "@/lib/radar-indicators";
import { useRadarStyleRenderer } from "@/components/radar/styles/load";
import { useRadarStyle, useSiteIndicators } from "@/components/radar/use-radar-style";
import { BlipIndicatorMarks } from "@/components/radar/BlipIndicators";
import { RadarLegend } from "@/components/radar/RadarLegend";
import { RadarQuadrantLabels, RadarRingLabels } from "@/components/radar/RadarAxisLabels";
import { RadarRelationLines } from "@/components/radar/RadarRelationLines";
import { RadarHoverCard } from "@/components/radar/RadarHoverCard";
import { useRadarStage } from "@/components/radar/stage/stage-context";
import { isSignatureTheme, useDesignPrefs } from "@/lib/design-theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { blipIntroDelays, repelOffsets } from "@/lib/radar-motion";
import { linksFor, type RadarLink } from "@/lib/radar-relations";

import { CHANGE_KINDS } from "@/components/radar/change-kinds";

interface Props {
  categories?: Category[];
  blips: PlottedBlip[];
  onSelect: (item: RadarItem) => void;
  highlightId?: string | null;
  /** When set, blips can be dragged; called on drop with the new SVG position. */
  onMove?: (item: RadarItem, x: number, y: number) => void;
  interactiveSections?: boolean;
  /** When set, clicking a ring label opens the list of technologies in that ring. */
  onSelectRing?: (ring: RingId) => void;
  activeRing?: RingId | null;
  /** When set, clicking a quadrant sector or label opens the side list instead of navigating. */
  onSelectQuadrant?: (quadrantId: string) => void;
  activeQuadrant?: string | null;
  /** Blips in this set fade to 20% so a team sees its own technologies clearly. */
  dimmedIds?: Set<string> | null;
  /** Force a style (previews); otherwise personal → site default → Pulse. */
  styleId?: RadarStyleId;
  /** Show the collapsible legend with indicator toggles and quick highlights. */
  showLegend?: boolean;
  /** Home builder relocates the same live legend without changing chart state. */
  legendTarget?: HTMLElement | null | undefined;
  /** Recorded relationships; hovering or focusing a technology draws lines to related ones. */
  links?: readonly RadarLink[] | undefined;
}

export function RadarChart({
  blips,
  categories: frozenCategories,
  onSelect,
  highlightId,
  onMove,
  interactiveSections = false,
  onSelectRing,
  activeRing = null,
  onSelectQuadrant,
  activeQuadrant = null,
  dimmedIds = null,
  styleId,
  showLegend = false,
  legendTarget,
  links,
}: Props) {
  const { t, tx } = useI18n();
  const summaryId = useId();
  const uid = `rc${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const resolvedStyle = useRadarStyle();
  const activeStyle = styleId ?? resolvedStyle;
  const S = useRadarStyleRenderer(activeStyle);
  const siteIndicators = useSiteIndicators();
  const [shown, setShown] = useState(siteIndicators);
  const siteKey = JSON.stringify(siteIndicators);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setShown(siteIndicators), [siteKey]);
  const [activeKind, setActiveKind] = useState<IndicatorKind | null>(null);
  const indicators = useMemo(() => {
    const today = new Date();
    return new Map<string, BlipIndicators>(
      blips.map((b) => [b.item.id, computeIndicators(b.item, today)]),
    );
  }, [blips]);
  const counts = useMemo(() => countIndicators([...indicators.values()]), [indicators]);
  const blipKinds = useMemo(() => {
    const out = new Map<string, IndicatorKind[]>();
    for (const b of blips) {
      const ind = indicators.get(b.item.id);
      out.set(b.item.id, ind ? visibleKinds(ind, shown) : []);
    }
    return out;
  }, [blips, indicators, shown]);
  const effectiveDimmed = useMemo(() => {
    if (!activeKind) return dimmedIds;
    const out = new Set(dimmedIds ?? []);
    for (const b of blips) {
      const ind = indicators.get(b.item.id);
      if (!ind || !indicatorKinds(ind).includes(activeKind)) out.add(b.item.id);
    }
    return out;
  }, [activeKind, dimmedIds, blips, indicators]);
  const { categories: liveCategories } = useRadarStore();
  const categories = frozenCategories ?? liveCategories;
  const liveCatLabel = useCategoryLabel();
  const catLabel = (id: string) => {
    const c = frozenCategories?.find((c) => c.id === id);
    return c ? (c.name ?? "") : liveCatLabel(id);
  };
  const [hover, setHover] = useState<PlottedBlip | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // Screen pixels per SVG unit; text is enlarged on narrow radars so it stays readable (≥11px names).
  const [pxPerUnit, setPxPerUnit] = useState(1);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = svg.clientWidth;
      if (w > 0) setPxPerUnit(Math.round((w / VB.w) * 100) / 100);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);
  const textK = radarTextScale(pxPerUnit);
  // Ring and section names are drawn at 10.5–12 units; keep them at least 11px on screen too.
  const axisK = radarTextScale(pxPerUnit, 11, 11, 1.8);
  // Numbers sit inside the blip, so they grow only up to what the circle can hold.
  const numberSize = Math.min(8.5, 6 * radarTextScale(pxPerUnit, 6, 9));
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; moved: boolean } | null>(
    null,
  );
  const n = Math.max(1, categories.length);

  // Signature stage (home radar) and blip "life": visual only, never changes data or events.
  const stage = useRadarStage();
  const designPrefs = useDesignPrefs();
  const reducedMotion = useReducedMotion();
  const life = isSignatureTheme(designPrefs.theme);
  const lifeMotion = life && designPrefs.motion && !reducedMotion;
  const introDelays = useMemo(() => (stage ? blipIntroDelays(blips) : null), [stage, blips]);
  const repel = useMemo(
    () => (lifeMotion && hover && !drag ? repelOffsets(blips, hover.item.id) : null),
    [lifeMotion, hover, drag, blips],
  );
  // Relationship lines for the hovered/focused technology (visual only).
  const presentIds = useMemo(() => new Set(blips.map((b) => b.item.id)), [blips]);
  const hoverLinks = useMemo(
    () => (hover && links && !drag ? linksFor(links, hover.item.id, presentIds) : []),
    [hover, links, drag, presentIds],
  );
  const relatedIds = useMemo(() => new Set(hoverLinks.map((l) => l.other)), [hoverLinks]);
  const report = stage?.report;
  useEffect(() => {
    report?.({ blips, hover, counts, categories, kinds: blipKinds });
  }, [report, blips, hover, counts, categories, blipKinds]);
  const Decor = stage?.Decor ?? null;

  const toSvg = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()?.inverse());
    return clampToRadar(p.x, p.y);
  };

  const labelPos = useMemo(
    () =>
      new Map(
        layoutLabels(
          blips.map((b) => ({
            id: b.item.id,
            x: b.x,
            y: b.y,
            text: b.item.name ?? "",
          })),
          8,
          textK,
          { x1: VB.x, y1: VB.y, x2: VB.x + VB.w, y2: VB.y + VB.h },
        ).map((p) => [p.id, p]),
      ),
    [blips, textK],
  );
  return (
    <div className="relative w-full">
      <div className={stage ? "radar-svg-wrap relative" : undefined}>
        {Decor && (
          <Decor
            layer="back"
            blips={blips}
            hover={hover}
            counts={counts}
            categories={categories}
            kinds={blipKinds}
          />
        )}
        <p id={summaryId} role="status" aria-atomic="true" className="sr-only">
          {tx("{n} technologies shown", { n: blips.length })}
          {RINGS.map(
            (ring) => ` · ${t(ringKey(ring))}: ${blips.filter((b) => b.item.ring === ring).length}`,
          ).join("")}
        </p>
        <svg
          ref={svgRef}
          viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
          className={`w-full ${onMove ? "touch-none select-none" : ""}`}
          onPointerMove={(e) => {
            if (!drag) return;
            const p = toSvg(e);
            setDrag({ ...drag, ...p, moved: true });
          }}
          onPointerUp={() => {
            if (!drag) return;
            const b = blips.find((x) => x.item.id === drag.id);
            if (b && drag.moved && onMove) onMove(b.item, Math.round(drag.x), Math.round(drag.y));
            else if (b) onSelect(b.item);
            setDrag(null);
          }}
          onPointerLeave={() => setDrag(null)}
          role="group"
          aria-label={t("radar")}
          aria-describedby={summaryId}
        >
          <defs>
            <radialGradient id={`${uid}-design-sweep`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
            </radialGradient>
            <S.Defs uid={uid} />
            {links &&
              RINGS.map((ring) => (
                <marker
                  key={ring}
                  id={`${uid}-rel-${ring}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M0,0 L10,5 L0,10 z" fill={RING_COLOR_VAR[ring]} />
                </marker>
              ))}
          </defs>
          <g data-radar-style={activeStyle} className="radar-intro-rings">
            <S.Background uid={uid} categories={categories} blips={blips} />
          </g>
          <g className="radar-design-sweep pointer-events-none print:hidden" aria-hidden="true">
            <path
              d={`M0,0 L${R_MAX},0 A${R_MAX},${R_MAX} 0 0 0 ${Math.cos(-0.5) * R_MAX},${Math.sin(-0.5) * R_MAX} Z`}
              fill={`url(#${uid}-design-sweep)`}
            />
            <line
              x1={0}
              y1={0}
              x2={R_MAX}
              y2={0}
              stroke="var(--color-primary)"
              strokeOpacity={0.6}
            />
          </g>
          {categories.map((c, i) => {
            if (!c.color && !interactiveSections) return null;
            const a0 = (sectorStart(i, n) * Math.PI) / 180;
            const a1 = ((sectorStart(i, n) + 360 / n) * Math.PI) / 180;
            const large = 360 / n > 180 ? 1 : 0;
            const d =
              n === 1
                ? `M${R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${-R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${R_MAX},0 Z`
                : `M0,0 L${Math.cos(a0) * R_MAX},${Math.sin(a0) * R_MAX} A${R_MAX},${R_MAX} 0 ${large} 1 ${Math.cos(a1) * R_MAX},${Math.sin(a1) * R_MAX} Z`;
            const qActive = activeQuadrant === c.id;
            return (
              <path
                key={`fill-${c.id}`}
                d={d}
                fill={c.color || "transparent"}
                opacity={qActive ? 0.3 : 0.14}
                stroke={qActive ? c.color || "var(--color-primary)" : "none"}
                strokeWidth={qActive ? 2 : 0}
                className={`${c.color ? `radar-q-${i % 4}` : ""} radar-intro-q ${interactiveSections ? "pointer-events-none" : ""}`}
                style={{ "--q-i": i } as CSSProperties}
              />
            );
          })}
          {categories.map((c, i) => {
            const a = (sectorStart(i, n) * Math.PI) / 180;
            return (
              <line
                key={c.id}
                x1={0}
                y1={0}
                x2={Math.cos(a) * R_MAX}
                y2={Math.sin(a) * R_MAX}
                stroke="var(--color-border)"
                strokeWidth={1}
                strokeOpacity={S.sectorLineOpacity}
              />
            );
          })}

          {onSelectRing &&
            RINGS.map((ring, i) => {
              const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
              const outer = RING_OUTER[i] ?? R_MAX;
              const isActive = activeRing === ring;
              const d =
                `M${outer},0 A${outer},${outer} 0 1 1 ${-outer},0 A${outer},${outer} 0 1 1 ${outer},0 Z` +
                (inner > 0
                  ? ` M${inner},0 A${inner},${inner} 0 1 0 ${-inner},0 A${inner},${inner} 0 1 0 ${inner},0 Z`
                  : "");
              return (
                <path
                  key={`ring-hit-${ring}`}
                  d={d}
                  fillRule="evenodd"
                  fill={
                    isActive
                      ? `color-mix(in oklab, ${RING_COLOR_VAR[ring]} 18%, transparent)`
                      : "transparent"
                  }
                  stroke={isActive ? RING_COLOR_VAR[ring] : "none"}
                  strokeWidth={isActive ? 2 : 0}
                  className={`transition-colors ${onSelectQuadrant ? "pointer-events-none" : "cursor-pointer hover:fill-[color-mix(in_oklab,var(--color-primary)_8%,transparent)]"}`}
                  onClick={() => onSelectRing?.(ring)}
                  aria-hidden="true"
                >
                  <title>{t(ringKey(ring))}</title>
                </path>
              );
            })}

          {interactiveSections &&
            onSelectQuadrant &&
            categories.map((c, i) => {
              const a0 = (sectorStart(i, n) * Math.PI) / 180;
              const a1 = ((sectorStart(i, n) + 360 / n) * Math.PI) / 180;
              const large = 360 / n > 180 ? 1 : 0;
              const d =
                n === 1
                  ? `M${R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${-R_MAX},0 A${R_MAX},${R_MAX} 0 1 1 ${R_MAX},0 Z`
                  : `M0,0 L${Math.cos(a0) * R_MAX},${Math.sin(a0) * R_MAX} A${R_MAX},${R_MAX} 0 ${large} 1 ${Math.cos(a1) * R_MAX},${Math.sin(a1) * R_MAX} Z`;
              return (
                <path
                  key={`sector-hit-${c.id}`}
                  d={d}
                  fill="transparent"
                  className="cursor-pointer"
                  aria-hidden="true"
                  onClick={() => onSelectQuadrant(c.id)}
                >
                  <title>{catLabel(c.id)}</title>
                </path>
              );
            })}

          <g className="radar-intro-overlay">
            <S.Overlay
              uid={uid}
              categories={categories}
              blips={blips}
              kinds={blipKinds}
              hoverId={hover?.item.id ?? null}
            />
          </g>

          <g className="radar-intro-labels">
            <RadarRingLabels
              blips={blips}
              activeRing={activeRing}
              onSelectRing={onSelectRing}
              ringLabelClass={S.ringLabelClass}
              k={axisK}
            />
          </g>

          <g className="radar-intro-labels">
            <RadarQuadrantLabels
              uid={uid}
              categories={categories}
              QuadrantLabel={S.QuadrantLabel}
              catLabel={catLabel}
              activeQuadrant={activeQuadrant}
              interactiveSections={interactiveSections}
              onSelectQuadrant={onSelectQuadrant}
              k={axisK}
            />
          </g>

          {hover && hoverLinks.length > 0 && (
            <RadarRelationLines
              key={hover.item.id}
              uid={uid}
              hover={hover}
              hoverLinks={hoverLinks}
              blips={blips}
              repel={repel}
              textK={textK}
            />
          )}

          {blips.map((raw) => {
            const lp = labelPos.get(raw.item.id);
            const b = drag?.id === raw.item.id ? { ...raw, x: drag.x, y: drag.y } : raw;
            const active =
              highlightId === b.item.id || hover?.item.id === b.item.id || drag?.id === b.item.id;
            // SVG animations share the sweep's clock, including blips loaded later.
            const sweepAngle = ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360;
            const echoBegin = `${(sweepAngle / 360) * 8 - 8}s`;
            const ind = indicators.get(b.item.id);
            const kinds = blipKinds.get(b.item.id) ?? (ind ? visibleKinds(ind, shown) : []);
            // Change status is already announced via the status text; add only the other markers.
            const kindText = indicatorLabels(kinds.filter((k) => !CHANGE_KINDS.has(k)));
            const blipR = active ? 8 : 7;
            const push = repel?.get(b.item.id);
            const introDelay = introDelays?.get(b.item.id);
            const related = relatedIds.has(b.item.id);
            const focusDim = relatedIds.size > 0 && !active && !related;
            return (
              <g
                key={b.item.id}
                transform={`translate(${b.x}, ${b.y})`}
                opacity={
                  related
                    ? 1
                    : effectiveDimmed?.has(b.item.id) && !active
                      ? 0.2
                      : focusDim
                        ? 0.35
                        : push
                          ? 0.6
                          : 1
                }
                style={
                  push
                    ? { transition: "opacity 200ms", translate: `${push.dx}px ${push.dy}px` }
                    : { transition: "opacity 200ms" }
                }
                data-blip-active={life && active ? "" : undefined}
                className={`radar-blip-g ${onMove ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
                onMouseEnter={() => !drag && setHover(b)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => !drag && setHover(b)}
                onBlur={() => setHover(null)}
                onPointerDown={(e) => {
                  if (!onMove) return;
                  e.preventDefault();
                  setHover(null);
                  setDrag({ id: b.item.id, x: b.x, y: b.y, moved: false });
                }}
                onClick={() => !onMove && onSelect(b.item)}
                tabIndex={0}
                role="button"
                aria-label={`${b.item.name ?? ""} · ${t(ringKey(b.item.ring))} · ${catLabel(b.item.quadrant)} · ${t(`status.${b.item.status}` as never)}${kindText.map((k) => ` · ${tx(k)}`).join("")}`}
                aria-haspopup="dialog"
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    // preventDefault keeps the same keypress from activating
                    // whatever control receives focus when the dialog opens.
                    e.preventDefault();
                    onSelect(b.item);
                  }
                }}
              >
                {/* Transparent hit target keeps every style at least the classic size. */}
                <circle r={9} fill="transparent" />
                <g
                  className="radar-blip-body radar-intro-blip"
                  style={
                    introDelay !== undefined
                      ? ({
                          "--intro-delay": `${introDelay}ms`,
                          "--cx": `${-b.x}px`,
                          "--cy": `${-b.y}px`,
                        } as CSSProperties)
                      : undefined
                  }
                >
                  <g
                    className="radar-blip-life"
                    style={
                      life
                        ? ({ "--phase": `${-((b.index * 0.37) % 4.2)}s` } as CSSProperties)
                        : undefined
                    }
                  >
                    {S.echo && (
                      <>
                        <g
                          className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
                          aria-hidden="true"
                        >
                          <circle r={12} fill={RING_COLOR_VAR[b.item.ring]} opacity={0}>
                            <animate
                              attributeName="opacity"
                              values="0.5;0.18;0;0"
                              keyTimes="0;0.08;0.24;1"
                              begin={echoBegin}
                              dur="8s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="r"
                              values="8;16;20;20"
                              keyTimes="0;0.08;0.24;1"
                              begin={echoBegin}
                              dur="8s"
                              repeatCount="indefinite"
                            />
                          </circle>
                        </g>
                      </>
                    )}
                    <S.Blip
                      uid={uid}
                      ring={b.item.ring}
                      r={blipR}
                      active={active}
                      angle={Math.atan2(b.y, b.x)}
                      echoBegin={echoBegin}
                      kinds={kinds}
                    />
                    {S.echo && (
                      <g
                        className="radar-animation pointer-events-none motion-reduce:hidden print:hidden"
                        opacity={0}
                        aria-hidden="true"
                      >
                        <circle r={active ? 8 : 7} fill="var(--color-foreground)" />
                        <animate
                          attributeName="opacity"
                          values="0.8;0.3;0;0"
                          keyTimes="0;0.06;0.2;1"
                          begin={echoBegin}
                          dur="8s"
                          repeatCount="indefinite"
                        />
                      </g>
                    )}
                    <BlipIndicatorMarks
                      kinds={kinds}
                      r={blipR}
                      angle={Math.atan2(b.y, b.x)}
                      ringColor={RING_COLOR_VAR[b.item.ring]}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="pointer-events-none font-bold"
                      fontSize={numberSize}
                      fill="var(--color-blip-label)"
                    >
                      {b.index}
                    </text>
                  </g>
                  {life && (
                    <circle
                      r={13}
                      fill="none"
                      className="radar-blip-focus pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                  {introDelay !== undefined && (
                    <circle
                      r={11}
                      fill="var(--color-foreground)"
                      opacity={0}
                      className="radar-intro-flash pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                </g>
                {(active || related || !lp || lp.visible) && (
                  <text
                    x={lp && !active ? lp.dx : b.x >= 0 ? 11 : -11}
                    y={3.5 * textK + (lp && !active ? lp.dy : 0)}
                    textAnchor={lp && !active ? lp.anchor : b.x >= 0 ? "start" : "end"}
                    paintOrder="stroke"
                    stroke="var(--color-background)"
                    strokeWidth={2.5 * textK}
                    strokeLinejoin="round"
                    fontSize={9 * textK}
                    className={`radar-intro-label pointer-events-none ${active || related ? "font-bold" : "font-medium"}`}
                    fill="var(--color-foreground)"
                    opacity={1}
                  >
                    {b.item.name ?? ""}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {Decor && (
          <Decor
            layer="front"
            blips={blips}
            hover={hover}
            counts={counts}
            categories={categories}
            kinds={blipKinds}
          />
        )}
      </div>

      {hover && (
        <RadarHoverCard
          hover={hover}
          hoverLinks={hoverLinks}
          relatedIds={relatedIds}
          blips={blips}
          indicators={indicators}
          shown={shown}
        />
      )}
      {showLegend &&
        (legendTarget ? (
          createPortal(
            <RadarLegend
              styleId={activeStyle}
              counts={counts}
              shown={shown}
              onToggleGroup={(g) => {
                setShown((cur) => ({ ...cur, [g]: !cur[g] }));
                setActiveKind(null);
              }}
              activeKind={activeKind}
              onSelectKind={setActiveKind}
            />,
            legendTarget,
          )
        ) : (
          <RadarLegend
            styleId={activeStyle}
            counts={counts}
            shown={shown}
            onToggleGroup={(g: IndicatorGroup) => {
              setShown((cur) => ({ ...cur, [g]: !cur[g] }));
              setActiveKind(null);
            }}
            activeKind={activeKind}
            onSelectKind={setActiveKind}
          />
        ))}
    </div>
  );
}
