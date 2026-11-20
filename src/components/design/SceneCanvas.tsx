import { useEffect, useRef } from "react";
import type { DesignThemeId } from "@/lib/design-theme";
import { createScene } from "./scenes";

/**
 * DPR-aware canvas running one design-theme scene with requestAnimationFrame.
 * Pauses when the tab is hidden or the canvas is off screen; draws a single
 * still frame when animation is off. Always decorative and click-through.
 */
export function SceneCanvas({
  theme,
  dark,
  factor,
  animate,
  labels,
  interactive = false,
  className,
}: {
  theme: DesignThemeId;
  dark: boolean;
  factor: number;
  animate: boolean;
  labels: boolean;
  interactive?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const scene = createScene(theme, { dark, factor, labels });
    if (!ctx || !scene) return;
    let raf = 0;
    let visible = true;
    let mouse: { x: number; y: number } | null = null;
    let w = 0;
    let h = 0;
    const start = performance.now();

    const draw = (now: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const dpr = canvas.width / Math.max(1, w);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.frame(ctx, now - start, mouse);
    };
    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const run = () => {
      stop();
      if (animate && visible && !document.hidden) raf = requestAnimationFrame(loop);
      else draw(start + 4000);
    };
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      scene.resize(w, h);
      run();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      run();
    });
    io.observe(canvas);
    const onVis = () => run();
    const onMove = (e: PointerEvent) => {
      mouse = { x: e.clientX, y: e.clientY };
    };
    document.addEventListener("visibilitychange", onVis);
    if (interactive) window.addEventListener("pointermove", onMove, { passive: true });
    resize();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
    };
  }, [theme, dark, factor, animate, labels, interactive]);

  return <canvas ref={ref} aria-hidden="true" className={className} />;
}
