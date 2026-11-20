import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Box, Square } from "lucide-react";
import { designThemeMeta, setDesignPrefs, useDesignPrefs } from "@/lib/design-theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { R_MAX, VB } from "@/lib/radar-geometry";
import { INTRO } from "@/lib/radar-motion";
import { markRadarIntro, setRadarAnchor } from "@/lib/radar-anchor";
import { RadarStageContext, type RadarStageValue, type StageData } from "./stage/stage-context";
import { STAGE_REGISTRY } from "./stage/registry";
import { useI18n } from "@/lib/i18n";

/** The entrance plays once per page load (module scope survives route changes). */
let introPlayed = false;
const WIDE_MIN = 720;

/**
 * Stage around the home-page radar. Classic and the original themes get a plain
 * wrapper and no context, so the radar renders exactly as before. Signature
 * themes add decor layers (behind/in front of the SVG), the entrance
 * choreography (`data-radar-intro`), and theme-specific layout. Visual only:
 * every decor layer is aria-hidden and click-through, and nothing here touches
 * data, routes or permissions.
 */
export function RadarStage({ children }: { children: ReactNode }) {
  const { tx } = useI18n();
  const prefs = useDesignPrefs();
  const meta = designThemeMeta(prefs.theme);
  const signature = meta.signature === true;
  const entry = signature ? STAGE_REGISTRY[meta.id] : undefined;
  const reduced = useReducedMotion();
  const motion = prefs.motion && !reduced;
  const ref = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<StageData | null>(null);
  const [intro, setIntro] = useState<"idle" | "play" | "done">(introPlayed ? "done" : "idle");
  const [hoverFlat, setHoverFlat] = useState(false);
  const [wide, setWide] = useState(true);
  const [unit, setUnit] = useState(8);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const introTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasBlips = (data?.blips.length ?? 0) > 0;

  const report = useCallback((d: StageData) => setData(d), []);

  // Entrance: once per page load, the first time a Signature stage has blips.
  useEffect(() => {
    if (!signature || !hasBlips || introPlayed) return;
    introPlayed = true;
    if (!motion) {
      setIntro("done");
      return;
    }
    setIntro("play");
    markRadarIntro();
    introTimer.current = setTimeout(() => setIntro("done"), INTRO.totalMs + 600);
  }, [signature, hasBlips, motion]);
  useEffect(
    () => () => {
      if (introTimer.current) clearTimeout(introTimer.current);
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [],
  );

  // Panels beside vs below (Mission) follow the stage width.
  useEffect(() => {
    const el = ref.current;
    if (!el || !signature) return;
    const ro = new ResizeObserver(([e]) => {
      const w = e?.contentRect.width ?? 0;
      setWide(w >= WIDE_MIN);
      setUnit(Math.max(3, w / 100));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [signature]);

  // Publish the radar centre on screen so the background scene can centre on it.
  useEffect(() => {
    const el = ref.current;
    if (!el || !signature) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const svg = el.querySelector<SVGSVGElement>("svg[role='group']");
      if (!svg) return;
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      setRadarAnchor({
        x: r.left + ((0 - VB.x) / VB.w) * r.width,
        y: r.top + ((0 - VB.y) / VB.h) * r.height,
        r: (R_MAX / VB.w) * r.width,
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      setRadarAnchor(null);
    };
  }, [signature, meta.id]);

  const ctx = useMemo<RadarStageValue | null>(
    () =>
      signature ? { theme: meta.id, Decor: entry?.Decor ?? null, report, wide, motion } : null,
    [signature, meta.id, entry, report, wide, motion],
  );

  const tilt = Boolean(entry?.tilt);
  const tiltOn = tilt && prefs.stage3d && !hoverFlat;
  const Outer = entry?.Outer;

  return (
    <RadarStageContext.Provider value={ctx}>
      <div
        ref={ref}
        className="radar-stage relative"
        data-stage={signature ? meta.id : undefined}
        data-radar-intro={signature ? intro : undefined}
        data-tilt={tilt ? (tiltOn ? "on" : "off") : undefined}
        data-wide={signature && wide ? "" : undefined}
        style={signature ? ({ "--stage-u": `${unit}px` } as React.CSSProperties) : undefined}
        onPointerEnter={
          tilt
            ? () => {
                if (leaveTimer.current) clearTimeout(leaveTimer.current);
                setHoverFlat(true);
              }
            : undefined
        }
        onPointerLeave={
          tilt
            ? () => {
                if (leaveTimer.current) clearTimeout(leaveTimer.current);
                leaveTimer.current = setTimeout(() => setHoverFlat(false), 1500);
              }
            : undefined
        }
      >
        {Outer ? <Outer data={data}>{children}</Outer> : children}
        {tilt && (
          <button
            type="button"
            className="radar-stage-toggle print:hidden"
            aria-pressed={prefs.stage3d}
            aria-label={tx("3D radar view")}
            title={prefs.stage3d ? tx("Switch to a flat 2D radar") : tx("Switch to the 3D radar")}
            onClick={() => setDesignPrefs({ stage3d: !prefs.stage3d })}
          >
            {prefs.stage3d ? (
              <Box className="size-3.5" aria-hidden />
            ) : (
              <Square className="size-3.5" aria-hidden />
            )}
            {prefs.stage3d ? "3D" : "2D"}
          </button>
        )}
      </div>
    </RadarStageContext.Provider>
  );
}
