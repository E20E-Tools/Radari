import { useEffect, useState, type RefObject } from "react";

/** Space kept below the radar card, in px. */
const MARGIN = 16;
const MIN_HEIGHT = 280;
/** Owner request 2026-11-11: radar and its frame 10% smaller than the full-height fit. */
export const RADAR_FIT_FACTOR = 0.9;

/**
 * Radar drawing height (px) for the home card. It is the smaller of
 * 90% of the screen height below the header and the room left below the
 * card's own top edge (filters included), so the whole card fits without
 * scrolling. `chrome` is the card's non-radar height (padding, legend bar).
 */
export function fitRadarHeight(o: {
  viewportH: number;
  headerH: number;
  cardTop: number;
  chrome: number;
  scale: number;
}): number {
  const full = Math.max(MIN_HEIGHT, o.viewportH - o.headerH - MARGIN * 2) * RADAR_FIT_FACTOR;
  const room = Math.max(MIN_HEIGHT, o.viewportH - o.cardTop - MARGIN - o.chrome);
  return Math.min(full, room) * o.scale;
}

/**
 * Width (px) for the home radar card so it fits the visible screen below the
 * filters. The caller still caps it with `max-width: 100%`, so narrow screens
 * fill the available width instead. `scale` keeps the admin radar-size
 * setting as a percentage of that fit. Layout only: never changes radar data
 * or interactions.
 */
export function useFitRadarWidth(
  ref: RefObject<HTMLElement | null>,
  scale: number,
  enabled: boolean,
): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      setWidth(null);
      return;
    }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const svg = el.querySelector<SVGSVGElement>("svg[role='group']");
      const svgRect = svg?.getBoundingClientRect();
      const card = el.getBoundingClientRect();
      if (!svgRect?.height || !svgRect.width || !card.width) return;
      const header = document.querySelector<HTMLElement>(".site-header");
      const headerH = header ? header.getBoundingClientRect().height : 0;
      // An opened legend panel is extra reading space; it must not shrink the radar.
      const legendPanel = el.querySelector<HTMLElement>("#radar-legend-panel");
      const chrome =
        card.height - svgRect.height - (legendPanel?.getBoundingClientRect().height ?? 0);
      const target = fitRadarHeight({
        viewportH: window.innerHeight,
        headerH,
        cardTop: card.top + window.scrollY,
        chrome,
        scale,
      });
      // The radar keeps its aspect ratio; side panels/padding keep their width.
      const next = Math.round(
        card.width - svgRect.width + (target * svgRect.width) / svgRect.height,
      );
      setWidth((cur) => (cur !== null && Math.abs(cur - next) <= 2 ? cur : next));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [ref, scale, enabled]);
  return width;
}
