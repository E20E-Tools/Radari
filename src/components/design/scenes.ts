import type { DesignThemeId } from "@/lib/design-theme";
import { DESIGN_THEMES } from "@/lib/design-theme";
import { createSignatureScene } from "./signature-scenes";

/**
 * Canvas scenes for the design-theme backgrounds. Each scene is created once
 * per canvas (random layout lives in the instance, never at module scope)
 * and draws one frame per call. Counts scale with intensity and are capped.
 */
export interface SceneOptions {
  dark: boolean;
  factor: number; // intensity multiplier (0.5 / 1 / 1.6)
  labels: boolean;
}
export interface Scene {
  resize(w: number, h: number): void;
  frame(ctx: CanvasRenderingContext2D, t: number, mouse: { x: number; y: number } | null): void;
}

function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const cap = (n: number, max: number) => Math.max(4, Math.min(max, Math.round(n)));

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  mono = false,
) {
  ctx.font = `${mono ? "500 11px 'JetBrains Mono', monospace" : "600 11px 'Space Grotesk', sans-serif"}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.fillText(text, x, y);
}

function pal(id: DesignThemeId) {
  return (DESIGN_THEMES.find((t) => t.id === id) ?? DESIGN_THEMES[0]!).palette;
}

// ---------- Quantum Nexus ----------
function quantum(o: SceneOptions): Scene {
  const p = pal("quantum");
  const names = [
    "Cloud",
    "AI/ML",
    "Data Lake",
    "Cybersecurity",
    "IoT",
    "APIs",
    "DevOps",
    "Blockchain",
  ];
  let w = 0,
    h = 0;
  type N = { x: number; y: number; vx: number; vy: number; name?: string };
  let nodes: N[] = [];
  const edges: [number, number][] = [];
  for (let i = 0; i < names.length; i++) {
    edges.push([i, (i + 1) % names.length]);
    if (i % 2 === 0) edges.push([i, (i + 3) % names.length]);
  }
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      const count = cap(((w * h) / 26000) * o.factor, 90);
      nodes = names.map((name) => ({
        x: rnd(0.08, 0.92) * w,
        y: rnd(0.1, 0.9) * h,
        vx: rnd(-0.15, 0.15),
        vy: rnd(-0.15, 0.15),
        name,
      }));
      for (let i = 0; i < count; i++)
        nodes.push({ x: rnd(0, w), y: rnd(0, h), vx: rnd(-0.3, 0.3), vy: rnd(-0.3, 0.3) });
    },
    frame(ctx, t, mouse) {
      const sp = o.factor;
      for (const n of nodes) {
        n.x += n.vx * sp;
        n.y += n.vy * sp;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
        if (mouse) {
          const dx = n.x - mouse.x,
            dy = n.y - mouse.y,
            d = Math.hypot(dx, dy);
          if (d < 120 && d > 0) {
            n.x += (dx / d) * 0.8;
            n.y += (dy / d) * 0.8;
          }
        }
      }
      const link = Math.min(140, Math.max(60, w / 10));
      ctx.lineWidth = 1;
      for (let i = names.length; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i]!,
            b = nodes[j]!;
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < link) {
            ctx.strokeStyle = rgba(p.b, (1 - d / link) * (o.dark ? 0.35 : 0.25));
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      edges.forEach(([i, j], k) => {
        const a = nodes[i]!,
          b = nodes[j]!;
        ctx.strokeStyle = rgba(p.a, o.dark ? 0.35 : 0.3);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const f = ((t / 2600) * sp + k * 0.17) % 1;
        const x = a.x + (b.x - a.x) * f,
          y = a.y + (b.y - a.y) * f;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 7);
        g.addColorStop(0, rgba(p.a, 0.95));
        g.addColorStop(1, rgba(p.a, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
      });
      for (const n of nodes) {
        const big = !!n.name;
        ctx.fillStyle = rgba(big ? p.a : p.b, big ? 0.9 : 0.55);
        ctx.shadowColor = big ? p.a : p.b;
        ctx.shadowBlur = big ? 14 : 4;
        ctx.beginPath();
        ctx.arc(n.x, n.y, big ? 4.5 : 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        if (big && o.labels)
          label(ctx, n.name!, n.x, n.y - 10, rgba(o.dark ? "#e0f7ff" : "#1e1b4b", 0.75));
      }
    },
  };
}

// ---------- Circuit Matrix ----------
function circuit(o: SceneOptions): Scene {
  const p = pal("circuit");
  const hubNames = ["Server", "Database", "Firewall", "Router", "Microservice", "Container"];
  let hubs: { x: number; y: number; name: string }[] = [];
  let traces: { pts: [number, number][]; len: number; off: number }[] = [];
  return {
    resize(w, h) {
      const g = 24;
      const snap = (v: number) => Math.round(v / g) * g;
      hubs = hubNames.map((name, i) => ({
        x: snap((((i % 3) + 0.5) / 3) * w + rnd(-40, 40)),
        y: snap(((Math.floor(i / 3) + 0.5) / 2) * h + rnd(-30, 30)),
        name,
      }));
      const n = cap(((w * h) / 30000) * o.factor, 60);
      traces = [];
      for (let i = 0; i < n; i++) {
        const hub = hubs[i % hubs.length]!;
        let x = snap(rnd(0, w)),
          y = snap(rnd(0, h));
        const pts: [number, number][] = [[x, y]];
        // orthogonal path with a 45° jog towards the hub
        const mid = snap((x + hub.x) / 2);
        pts.push([mid, y]);
        const dy = hub.y - y;
        const jog = Math.min(Math.abs(dy), g * 2) * Math.sign(dy);
        pts.push([mid + Math.abs(jog), y + jog]);
        pts.push([mid + Math.abs(jog), hub.y]);
        pts.push([hub.x, hub.y]);
        x = hub.x;
        y = hub.y;
        let len = 0;
        for (let k = 1; k < pts.length; k++)
          len += Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1]);
        traces.push({ pts, len, off: Math.random() });
      }
    },
    frame(ctx, t) {
      ctx.lineWidth = 1.2;
      ctx.lineCap = "round";
      for (const tr of traces) {
        ctx.strokeStyle = rgba(p.b, o.dark ? 0.22 : 0.28);
        ctx.beginPath();
        tr.pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.fillStyle = rgba(p.b, 0.5);
        ctx.beginPath();
        ctx.arc(tr.pts[0]![0], tr.pts[0]![1], 2.2, 0, Math.PI * 2);
        ctx.fill();
        // pulse
        let d = (((t / 3200) * o.factor + tr.off) % 1) * tr.len;
        for (let k = 1; k < tr.pts.length; k++) {
          const [ax, ay] = tr.pts[k - 1]!,
            [bx, by] = tr.pts[k]!;
          const seg = Math.hypot(bx - ax, by - ay);
          if (d <= seg) {
            const f = seg ? d / seg : 0;
            const x = ax + (bx - ax) * f,
              y = ay + (by - ay) * f;
            ctx.fillStyle = rgba(p.a, 0.95);
            ctx.shadowColor = p.a;
            ctx.shadowBlur = 10;
            ctx.fillRect(x - 2, y - 2, 4, 4);
            ctx.shadowBlur = 0;
            break;
          }
          d -= seg;
        }
      }
      for (const hb of hubs) {
        const s = 16;
        ctx.fillStyle = rgba(o.dark ? "#06110b" : "#ffffff", 0.9);
        ctx.strokeStyle = rgba(p.a, 0.7);
        ctx.lineWidth = 1.4;
        ctx.fillRect(hb.x - s, hb.y - s, s * 2, s * 2);
        ctx.strokeRect(hb.x - s, hb.y - s, s * 2, s * 2);
        ctx.strokeStyle = rgba(p.c, 0.6);
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(hb.x + k * 8, hb.y - s);
          ctx.lineTo(hb.x + k * 8, hb.y - s - 5);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(hb.x + k * 8, hb.y + s);
          ctx.lineTo(hb.x + k * 8, hb.y + s + 5);
          ctx.stroke();
        }
        const blink = Math.sin(t / 400 + hb.x) > 0 ? 0.95 : 0.3;
        ctx.fillStyle = rgba(p.c, blink);
        ctx.beginPath();
        ctx.arc(hb.x + s - 5, hb.y - s + 5, 2, 0, Math.PI * 2);
        ctx.fill();
        if (o.labels)
          label(ctx, hb.name, hb.x, hb.y + s + 18, rgba(p.a, o.dark ? 0.75 : 0.9), true);
      }
    },
  };
}

// ---------- Holo Grid ----------
function holo(o: SceneOptions): Scene {
  const p = pal("holo");
  const pillars = ["Cloud Migration", "Automation/RPA", "Analytics", "Digital Twin", "5G", "Edge"];
  let w = 0,
    h = 0;
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
    },
    frame(ctx, t) {
      const hz = h * 0.55;
      const sun = ctx.createRadialGradient(w / 2, hz, 0, w / 2, hz, Math.min(w, h) * 0.35);
      sun.addColorStop(0, rgba(p.a, o.dark ? 0.28 : 0.18));
      sun.addColorStop(1, rgba(p.a, 0));
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = rgba(p.b, o.dark ? 0.35 : 0.3);
      ctx.lineWidth = 1;
      const cols = cap(18 * o.factor, 30);
      for (let i = -cols; i <= cols; i++) {
        ctx.beginPath();
        ctx.moveTo(w / 2, hz);
        ctx.lineTo(w / 2 + (i / cols) * w * 1.6, h);
        ctx.stroke();
      }
      const rows = 14;
      const off = ((t / 2400) * o.factor) % 1;
      for (let r = 0; r < rows; r++) {
        const z = (r + off) / rows;
        const y = hz + (h - hz) * z * z;
        ctx.strokeStyle = rgba(p.a, (o.dark ? 0.45 : 0.35) * z);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(p.a, 0.6);
      ctx.beginPath();
      ctx.moveTo(0, hz);
      ctx.lineTo(w, hz);
      ctx.stroke();
      const n = o.labels ? pillars.length : 3;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * w;
        const y = hz * 0.55 + Math.sin(t / 1400 + i) * 10 + (i % 2) * 40;
        const s = 18;
        ctx.strokeStyle = rgba(i % 2 ? p.a : p.b, 0.7);
        ctx.shadowColor = i % 2 ? p.a : p.b;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k + t / 3000;
          const px = x + Math.cos(a) * s,
            py = y + Math.sin(a) * s * 0.6;
          if (k) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = rgba(i % 2 ? p.a : p.b, 0.25);
        ctx.beginPath();
        ctx.moveTo(x - s, y + 22);
        ctx.lineTo(x + s, y + 22);
        ctx.lineTo(x, y + 4);
        ctx.fill();
        if (o.labels)
          label(ctx, pillars[i]!, x, y + 38, rgba(o.dark ? "#fbe7ff" : "#3b0764", 0.75));
      }
    },
  };
}

// ---------- Neural Flow ----------
function neural(o: SceneOptions): Scene {
  const p = pal("neural");
  const layers = ["People", "Process", "Data", "Technology", "Customer Experience"];
  let w = 0,
    h = 0;
  let streams: { y0: number; y1: number; c1: number; c2: number; off: number; col: string }[] = [];
  const bez = (s: (typeof streams)[number], f: number) => {
    const u = 1 - f;
    const x =
      u * u * u * -20 +
      3 * u * u * f * (w * 0.35) +
      3 * u * f * f * (w * 0.65) +
      f * f * f * (w + 20);
    const y = u * u * u * s.y0 + 3 * u * u * f * s.c1 + 3 * u * f * f * s.c2 + f * f * f * s.y1;
    return [x, y] as const;
  };
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      const n = cap(10 * o.factor, 18);
      streams = Array.from({ length: n }, (_, i) => ({
        y0: rnd(0, h),
        y1: rnd(0, h),
        c1: rnd(-0.2, 1.2) * h,
        c2: rnd(-0.2, 1.2) * h,
        off: Math.random(),
        col: [p.a, p.b, p.c][i % 3]!,
      }));
    },
    frame(ctx, t) {
      ctx.lineWidth = 1.2;
      for (const s of streams) {
        ctx.strokeStyle = rgba(s.col, o.dark ? 0.25 : 0.22);
        ctx.beginPath();
        for (let k = 0; k <= 40; k++) {
          const [x, y] = bez(s, k / 40);
          if (k) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
        for (let d = 0; d < 3; d++) {
          const f = ((t / 6000) * o.factor + s.off + d / 3) % 1;
          const [x, y] = bez(s, f);
          ctx.fillStyle = rgba(s.col, 0.85);
          ctx.beginPath();
          ctx.arc(x, y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const cx = w > 700 ? w * 0.78 : w * 0.5,
        cy = h * 0.42,
        r = Math.min(w, h) * (o.labels ? 0.16 : 0.28);
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.45);
      core.addColorStop(0, rgba(p.b, 0.55));
      core.addColorStop(1, rgba(p.a, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, r * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba(p.a, 0.25);
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(0, r), Math.max(0, r * 0.55), 0, 0, Math.PI * 2);
      ctx.stroke();
      layers.forEach((name, i) => {
        const a = (i / layers.length) * Math.PI * 2 + (t / 9000) * o.factor;
        const x = cx + Math.cos(a) * r,
          y = cy + Math.sin(a) * r * 0.55;
        ctx.strokeStyle = rgba(p.b, 0.35);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = o.dark ? "rgba(15,30,50,0.9)" : "rgba(255,255,255,0.92)";
        ctx.strokeStyle = rgba(p.a, 0.7);
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (o.labels) label(ctx, name, x, y - 12, rgba(o.dark ? "#dbeafe" : "#0b3a6b", 0.8));
      });
      if (o.labels)
        label(ctx, "Digital Core", cx, cy + 4, rgba(o.dark ? "#ecfeff" : "#0f3d5e", 0.85));
    },
  };
}

// ---------- Digital Twin Orbit ----------
function orbit(o: SceneOptions): Scene {
  const p = pal("orbit");
  const stack = [
    "Infrastructure",
    "Platform / Cloud",
    "Data",
    "AI / Analytics",
    "Business Services",
  ];
  let w = 0,
    h = 0;
  let packets: { lane: number; off: number; up: boolean }[] = [];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      packets = Array.from({ length: cap(10 * o.factor, 18) }, (_, i) => ({
        lane: i % 3,
        off: Math.random(),
        up: i % 2 === 0,
      }));
    },
    frame(ctx, t) {
      // orbit rings + sweep
      const ox = w * 0.22,
        oy = h * 0.5,
        R = Math.min(w, h) * 0.38;
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        ctx.strokeStyle = rgba(p.b, o.dark ? 0.18 : 0.22);
        ctx.beginPath();
        ctx.arc(ox, oy, Math.max(0, (R * i) / 3), 0, Math.PI * 2);
        ctx.stroke();
        const a = (t / (4000 + i * 2500)) * o.factor * (i % 2 ? 1 : -1);
        ctx.fillStyle = rgba(p.a, 0.9);
        ctx.beginPath();
        ctx.arc(
          ox + (Math.cos(a) * (R * i)) / 3,
          oy + (Math.sin(a) * (R * i)) / 3,
          3,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      const sa = (t / 5000) * o.factor;
      ctx.fillStyle = rgba(p.a, o.dark ? 0.12 : 0.1);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.arc(ox, oy, Math.max(0, R), sa - 0.5, sa);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = rgba(p.a, 0.5);
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(sa) * R, oy + Math.sin(sa) * R);
      ctx.stroke();
      // isometric stack
      const sx = w > 700 ? w * 0.74 : w * 0.6,
        lw = Math.min(w * 0.18, 170),
        gap = Math.min(h / 7, 70);
      const base = h * 0.5 + gap * 2;
      const layerY = (i: number) => base - i * gap;
      stack.forEach((name, i) => {
        const y = layerY(i);
        ctx.beginPath();
        ctx.moveTo(sx, y - lw * 0.3);
        ctx.lineTo(sx + lw, y);
        ctx.lineTo(sx, y + lw * 0.3);
        ctx.lineTo(sx - lw, y);
        ctx.closePath();
        ctx.fillStyle = rgba(i % 2 ? p.b : p.a, o.dark ? 0.08 : 0.1);
        ctx.strokeStyle = rgba(i % 2 ? p.b : p.a, 0.55);
        ctx.fill();
        ctx.stroke();
        if (o.labels)
          label(ctx, name, sx + lw + 8 + 50, y + 4, rgba(o.dark ? "#fdf3d8" : "#5b3b00", 0.75));
      });
      for (const pk of packets) {
        const f = ((t / 4200) * o.factor + pk.off) % 1;
        const span = gap * (stack.length - 1);
        const y = pk.up ? base - f * span : layerY(stack.length - 1) + f * span;
        const x = sx + (pk.lane - 1) * lw * 0.35;
        ctx.fillStyle = rgba(pk.up ? p.b : p.a, 0.9);
        ctx.shadowColor = pk.up ? p.b : p.a;
        ctx.shadowBlur = 8;
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
        ctx.shadowBlur = 0;
      }
    },
  };
}

export function createScene(id: DesignThemeId, o: SceneOptions): Scene | null {
  switch (id) {
    case "quantum":
      return quantum(o);
    case "circuit":
      return circuit(o);
    case "holo":
      return holo(o);
    case "neural":
      return neural(o);
    case "orbit":
      return orbit(o);
    default:
      return createSignatureScene(id, o);
  }
}
