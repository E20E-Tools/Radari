import { useEffect, useRef } from "react";
import { LEVEL_FACTOR, useDesignPrefs } from "@/lib/design-theme";
import { R_MAX, VB, type PlottedBlip } from "@/lib/radar-geometry";
import { radarIntroAt } from "@/lib/radar-anchor";
import { flowSpeed, journey, ripplePush, threadCount } from "@/lib/radar-fabric";
import { useRadarStage, type StageDecorProps } from "./stage-context";

type RGB = [number, number, number];
const STEPS = 10;
const TAU = Math.PI * 2;

/** Resolves a CSS colour token (any syntax, e.g. oklch) to RGB via a 1×1 canvas. */
function tokenRgb(el: Element, name: string, fallback: RGB): RGB {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  if (!v) return fallback;
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return fallback;
  x.fillStyle = `rgb(${fallback.join(",")})`;
  x.fillStyle = v;
  x.fillRect(0, 0, 1, 1);
  const d = x.getImageData(0, 0, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!];
}
const mix = (a: RGB, b: RGB, t: number): RGB =>
  [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB;

/**
 * Data Fabric thread field: one canvas behind the radar, aligned with the SVG
 * viewBox. Threads stream from the Hold rim toward the Adopt centre (violet →
 * cyan → lime), bunch up into woven bands on ring boundaries, change hue at
 * sector seams and bend away from a hovered node. Count capped by intensity
 * (phones: low); one still frame when motion is off; paused when hidden.
 */
function ThreadField({ hover, sectors }: { hover: PlottedBlip | null; sectors: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stage = useRadarStage();
  const prefs = useDesignPrefs();
  const motion = stage?.motion ?? false;
  const wide = stage?.wide ?? true;
  const hoverRef = useRef<{ x: number; y: number; id: string; at: number } | null>(null);

  useEffect(() => {
    const prev = hoverRef.current;
    if (!hover) hoverRef.current = null;
    else if (prev?.id !== hover.item.id)
      hoverRef.current = { x: hover.x, y: hover.y, id: hover.item.id, at: performance.now() };
  }, [hover]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const N = threadCount(prefs.level, !wide);
    const speedK = LEVEL_FACTOR[prefs.level] ?? 1;
    const r = new Float32Array(N);
    const th = new Float32Array(N);
    const pr = new Float32Array(N);
    const pth = new Float32Array(N);
    const sp = new Float32Array(N);
    const bucket = new Uint8Array(N);
    const sx = new Float32Array(N * 4);
    let colours: string[] = [];
    let dark = true;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let raf = 0;
    let visible = true;
    let last = 0;
    let introSeen = -Infinity;

    const seed = (fromOutside: boolean) => {
      for (let i = 0; i < N; i++) {
        r[i] = fromOutside
          ? R_MAX * (1.25 + Math.random() * 1.15)
          : 6 + Math.random() * (R_MAX + 8);
        th[i] = Math.random() * TAU;
        pr[i] = r[i]!;
        pth[i] = th[i]!;
        sp[i] = Math.random();
      }
    };
    const readColours = () => {
      dark = document.documentElement.classList.contains("dark");
      const a = tokenRgb(canvas, "--fb-a", [167, 139, 250]);
      const b = tokenRgb(canvas, "--fb-b", [56, 189, 248]);
      const c = tokenRgb(canvas, "--fb-c", [163, 230, 53]);
      const seam = tokenRgb(canvas, "--fb-seam", [240, 171, 252]);
      const alpha = dark ? 0.55 : 0.5;
      colours = [];
      for (const parity of [0, 1]) {
        for (let s = 0; s < STEPS; s++) {
          const t = s / (STEPS - 1);
          let col = t < 0.5 ? mix(c, b, t * 2) : mix(b, a, (t - 0.5) * 2);
          if (parity) col = mix(col, seam, 0.28);
          colours.push(`rgba(${col.join(",")},${alpha})`);
        }
      }
    };
    const resize = () => {
      const box = canvas.getBoundingClientRect();
      W = Math.max(1, box.width);
      H = Math.max(1, box.height);
      dpr = Math.min(window.devicePixelRatio || 1, wide ? 2 : 1.5);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    };
    const step = (dt: number, t: number) => {
      for (let i = 0; i < N; i++) {
        pr[i] = r[i]!;
        pth[i] = th[i]!;
        const ri = r[i]!;
        const outside = ri > R_MAX + 16;
        const v = (0.38 + sp[i]! * 0.5) * flowSpeed(ri) * speedK * (outside ? 7 : 1);
        r[i] = ri - v * dt;
        th[i] =
          th[i]! +
          (0.0018 + 0.0045 * Math.sin(ri * 0.045 + th[i]! * 3 + t * 0.00025)) *
            dt *
            (outside ? 0.2 : 1);
        if (r[i]! < 5) {
          r[i] = R_MAX + 2 + Math.random() * 12;
          th[i] = Math.random() * TAU;
          pr[i] = r[i]!;
          pth[i] = th[i]!;
        }
      }
    };
    const draw = (now: number, fade: number) => {
      const s = (W / VB.w) * dpr;
      const ox = -VB.x * s;
      const oy = -VB.y * s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = `rgba(0,0,0,${fade})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
      const h = hoverRef.current;
      const age = h ? now - h.at : 0;
      const sector = TAU / Math.max(1, sectors);
      for (let i = 0; i < N; i++) {
        let x0 = Math.cos(pth[i]!) * pr[i]!;
        let y0 = Math.sin(pth[i]!) * pr[i]!;
        let x1 = Math.cos(th[i]!) * r[i]!;
        let y1 = Math.sin(th[i]!) * r[i]!;
        if (h) {
          for (const p of [0, 1]) {
            const px = p ? x1 : x0;
            const py = p ? y1 : y0;
            const dx = px - h.x;
            const dy = py - h.y;
            const d = Math.hypot(dx, dy) || 1;
            const push = ripplePush(d, age);
            if (push) {
              if (p) {
                x1 += (dx / d) * push;
                y1 += (dy / d) * push;
              } else {
                x0 += (dx / d) * push;
                y0 += (dy / d) * push;
              }
            }
          }
        }
        sx[i * 4] = ox + x0 * s;
        sx[i * 4 + 1] = oy + y0 * s;
        sx[i * 4 + 2] = ox + x1 * s;
        sx[i * 4 + 3] = oy + y1 * s;
        // Sector parity (first sector starts at the top, clockwise).
        const ang = (((th[i]! + Math.PI / 2) % TAU) + TAU) % TAU;
        const parity = Math.floor(ang / sector) % 2;
        bucket[i] = parity * STEPS + Math.min(STEPS - 1, Math.floor(journey(r[i]!) * STEPS));
      }
      ctx.lineWidth = 0.9 * dpr;
      ctx.lineCap = "round";
      for (let k = 0; k < colours.length; k++) {
        ctx.strokeStyle = colours[k]!;
        ctx.beginPath();
        for (let i = 0; i < N; i++) {
          if (bucket[i] !== k) continue;
          ctx.moveTo(sx[i * 4]!, sx[i * 4 + 1]!);
          ctx.lineTo(sx[i * 4 + 2]!, sx[i * 4 + 3]!);
        }
        ctx.stroke();
      }
    };
    const still = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      seed(false);
      for (let k = 0; k < 70; k++) {
        step(1, k * 16);
        draw(0, 0.05);
      }
    };
    const loop = (now: number) => {
      const introAt = radarIntroAt();
      // Entrance: threads shoot in from beyond the edges and weave into the rings.
      if (introAt > introSeen && now - introAt < 400) {
        introSeen = introAt;
        seed(true);
      }
      const dt = Math.min(3, (now - (last || now)) / 16.67);
      last = now;
      step(dt, now);
      draw(now, 0.14);
      raf = requestAnimationFrame(loop);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      if (motion && visible && !document.hidden) raf = requestAnimationFrame(loop);
      else still();
    };
    readColours();
    resize();
    const recent = performance.now() - radarIntroAt() < 400;
    introSeen = radarIntroAt();
    seed(recent);
    const ro = new ResizeObserver(() => {
      resize();
      run();
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      run();
    });
    io.observe(canvas);
    const mo = new MutationObserver(() => {
      readColours();
      if (!raf) still();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-design-theme"],
    });
    const onVis = () => run();
    document.addEventListener("visibilitychange", onVis);
    run();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [motion, wide, prefs.level, sectors]);

  return <canvas ref={ref} aria-hidden="true" className="radar-stage-decor sig-svg fb-canvas" />;
}

/** Data Fabric: the live thread field sits behind the SVG (back layer only). */
export function FabricDecor({ layer, hover, categories }: StageDecorProps) {
  if (layer !== "back") return null;
  return <ThreadField hover={hover} sectors={categories.length} />;
}
