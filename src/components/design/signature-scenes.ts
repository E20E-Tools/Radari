import { DESIGN_THEMES, type DesignThemeId } from "@/lib/design-theme";
import { getRadarAnchor, radarIntroAt } from "@/lib/radar-anchor";
import { contourPath } from "@/lib/radar-doppler";
import type { Scene, SceneOptions } from "./scenes";

/**
 * Background scenes for the Signature themes. Same contract as scenes.ts:
 * random layout per instance, one frame per call, counts capped by intensity.
 */
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const cap = (n: number, max: number) => Math.max(4, Math.min(max, Math.round(n)));
const pal = (id: DesignThemeId) =>
  (DESIGN_THEMES.find((t) => t.id === id) ?? DESIGN_THEMES[0]!).palette;

// ---------- Architecture Strata: isometric floor + capability blocks ----------
const CAPABILITIES = [
  "CRM",
  "ERP",
  "Data Hub",
  "API Gateway",
  "Identity",
  "Analytics",
  "Billing",
  "Workflow",
];

function strata(o: SceneOptions): Scene {
  const p = pal("strata");
  const line = o.dark ? p.a : "#2f5fd0";
  let w = 0,
    h = 0;
  type Block = {
    gx: number;
    gy: number;
    off: number;
    levels: number;
    c: string;
    name: string | undefined;
  };
  let blocks: Block[] = [];
  const S = 46;
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      const n = cap(9 * o.factor, 20);
      blocks = Array.from({ length: n }, (_, i) => ({
        gx: Math.round(rnd(-9, 9)),
        gy: Math.round(rnd(0, 9)),
        off: Math.random(),
        levels: 1 + Math.floor(Math.random() * 3),
        c: [p.a, p.b, p.c][i % 3]!,
        name: i < CAPABILITIES.length ? CAPABILITIES[i] : undefined,
      }));
    },
    frame(ctx, t) {
      const horizon = h * 0.36;
      const cx = w / 2;
      // Floor: two families of isometric lines, fading towards the horizon.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizon, w, h - horizon);
      ctx.clip();
      const g = ctx.createLinearGradient(0, horizon, 0, h);
      g.addColorStop(0, rgba(line, 0));
      g.addColorStop(1, rgba(line, o.dark ? 0.26 : 0.3));
      ctx.strokeStyle = g;
      ctx.lineWidth = 1;
      const drift = ((t / 160) * o.factor) % S;
      ctx.beginPath();
      for (let c = -w; c < w + h * 2; c += S) {
        const k = c + drift;
        ctx.moveTo(0, horizon + k - cx * 0.5);
        ctx.lineTo(w, horizon + k - cx * 0.5 + w * 0.5);
        ctx.moveTo(w, horizon + k - cx * 0.5);
        ctx.lineTo(0, horizon + k - cx * 0.5 + w * 0.5);
      }
      ctx.stroke();
      ctx.restore();
      // Capability blocks assemble, rest, then lift away.
      const a = S * 0.42;
      for (const b of blocks) {
        const f = ((t / 16000) * o.factor + b.off) % 1;
        let alpha = 0;
        let dy = 0;
        if (f < 0.12) {
          alpha = f / 0.12;
          dy = -(1 - alpha) * 70;
        } else if (f < 0.62) alpha = 1;
        else if (f < 0.74) {
          const k = (f - 0.62) / 0.12;
          alpha = 1 - k;
          dy = -k * 50;
        }
        if (alpha <= 0) continue;
        const x = cx + (b.gx - b.gy) * S * 0.5;
        const y = horizon + 60 + (b.gx + b.gy + 9) * S * 0.25 + dy;
        if (y < horizon + 10 || y > h + a) continue;
        const depth = Math.min(1, (y - horizon) / (h - horizon));
        const al = alpha * (0.25 + depth * 0.55) * (o.dark ? 1 : 0.8);
        const hg = a * 0.9 * b.levels;
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgba(b.c, al);
        ctx.fillStyle = rgba(b.c, al * 0.35);
        ctx.beginPath();
        ctx.moveTo(x, y - hg - a / 2);
        ctx.lineTo(x + a, y - hg);
        ctx.lineTo(x, y - hg + a / 2);
        ctx.lineTo(x - a, y - hg);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = rgba(b.c, al * 0.2);
        ctx.beginPath();
        ctx.moveTo(x - a, y - hg);
        ctx.lineTo(x, y - hg + a / 2);
        ctx.lineTo(x, y + a / 2);
        ctx.lineTo(x - a, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = rgba(b.c, al * 0.1);
        ctx.beginPath();
        ctx.moveTo(x + a, y - hg);
        ctx.lineTo(x, y - hg + a / 2);
        ctx.lineTo(x, y + a / 2);
        ctx.lineTo(x + a, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (o.labels && b.name && alpha > 0.6) {
          ctx.font = "600 10px 'Sora', sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = rgba(o.dark ? "#dbe7ff" : "#1e2a5a", al);
          ctx.fillText(b.name, x, y - hg - a / 2 - 6);
        }
      }
    },
  };
}

// ---------- Warp Transformation: star tunnel from the radar centre ----------
function warp(o: SceneOptions): Scene {
  const p = pal("warp");
  const colors = [p.a, p.b, p.c, o.dark ? "#ffffff" : "#5b21b6"];
  let w = 0,
    h = 0;
  type Star = { x: number; y: number; z: number; c: string };
  let stars: Star[] = [];
  let last = 0;
  const spawn = (s: Star, far: boolean) => {
    const ang = Math.random() * Math.PI * 2;
    const rad = rnd(0.08, 1.2);
    s.x = Math.cos(ang) * rad;
    s.y = Math.sin(ang) * rad;
    s.z = far ? rnd(0.75, 1) : rnd(0.05, 1);
  };
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      stars = Array.from({ length: cap(((w * h) / 9000) * o.factor, 240) }, (_, i) => {
        const s: Star = { x: 0, y: 0, z: 1, c: colors[i % colors.length]! };
        spawn(s, false);
        return s;
      });
    },
    frame(ctx, t) {
      // Full-page background follows the home radar; small previews (labels off) stay centred.
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      const dt = Math.max(0, Math.min(50, t - last));
      last = t;
      // Speed eases up during the radar entrance, then settles to a gentle drift.
      const since = o.labels ? performance.now() - radarIntroAt() : -1;
      const boost = since >= 0 && since < 2800 ? Math.sin(Math.PI * (since / 2800)) ** 2 * 5 : 0;
      const speed = (0.00009 + boost * 0.00032) * o.factor * dt;
      const fov = Math.max(w, h) * 0.42;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, (a?.r ?? 200) * 1.6);
      glow.addColorStop(0, rgba(p.b, o.dark ? 0.16 : 0.1));
      glow.addColorStop(1, rgba(p.b, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.lineCap = "round";
      const trail = Math.max(speed * 7, 0.012);
      for (const s of stars) {
        s.z -= speed;
        if (s.z <= 0.03) spawn(s, true);
        const sx = cx + (s.x / s.z) * fov;
        const sy = cy + (s.y / s.z) * fov;
        if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) {
          spawn(s, true);
          continue;
        }
        const pz = Math.min(1.2, s.z + trail);
        const px = cx + (s.x / pz) * fov;
        const py = cy + (s.y / pz) * fov;
        const near = 1 - s.z;
        ctx.strokeStyle = rgba(s.c, (o.dark ? 0.9 : 0.55) * near);
        ctx.lineWidth = 0.4 + near * 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    },
  };
}

// ---------- Mission Control: grid, world dot matrix, data packets ----------
const WORLD = [
  "                                                                        ",
  "          ...  ......                 .     ......                      ",
  "     ..........................     ...  ..........................     ",
  "   .............................   ....  ..............................  ",
  "  ....  ......................     ..   ................................ ",
  "        .....................          .................................",
  "         ..................          ...  ...........................  .",
  "          ...............           ......................... ......    ",
  "          ..............            ......................  ....        ",
  "           ..........              .........................  .         ",
  "            .......  .             ..........  ............. .          ",
  "             ....                    ......     ..........  ..          ",
  "               ...                  ........      .....   ...           ",
  "                 ....              ..........      ..      ..           ",
  "                  ......            ........              .....         ",
  "                  ........           ......                ....  .      ",
  "                   .......           .....                       ..     ",
  "                    ......           ....                  ......       ",
  "                    .....             ...                 ........      ",
  "                    ....              ..                  ........      ",
  "                    ...                                    ...  .       ",
  "                    ..                                             .    ",
  "                     .                                                  ",
];

function mission(o: SceneOptions): Scene {
  const p = pal("mission");
  const ink = o.dark ? p.a : "#1d6b47";
  const G = 44;
  let w = 0,
    h = 0;
  type Packet = { horiz: boolean; lane: number; off: number; speed: number; amber: boolean };
  let packets: Packet[] = [];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      packets = Array.from({ length: cap(14 * o.factor, 32) }, (_, i) => {
        const horiz = i % 2 === 0;
        return {
          horiz,
          lane: Math.floor(Math.random() * ((horiz ? h : w) / G)),
          off: Math.random(),
          speed: rnd(0.6, 1.4),
          amber: i % 5 === 0,
        };
      });
    },
    frame(ctx, t) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(ink, o.dark ? 0.07 : 0.1);
      ctx.beginPath();
      for (let x = 0.5; x < w; x += G) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0.5; y < h; y += G) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      // World map dot matrix (decorative, faint).
      const cols = WORLD[0]!.length;
      const cell = Math.min((w * 0.86) / cols, 18);
      const ox = (w - cols * cell) / 2;
      const oy = h * 0.5 - (WORLD.length * cell) / 2;
      ctx.fillStyle = rgba(ink, o.dark ? 0.16 : 0.18);
      for (let r = 0; r < WORLD.length; r++) {
        const row = WORLD[r]!;
        for (let c = 0; c < cols; c++) {
          if (row[c] !== ".") continue;
          ctx.beginPath();
          ctx.arc(
            ox + c * cell + cell / 2,
            oy + r * cell + cell / 2,
            Math.max(1, cell * 0.17),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
      // Data packets travelling along grid lines with a short trail.
      for (const k of packets) {
        const span = k.horiz ? w : h;
        const f = ((t / 9000) * o.factor * k.speed + k.off) % 1;
        const pos = f * (span + 80) - 40;
        const lane = k.lane * G + 0.5;
        const col = k.amber ? p.b : ink;
        const x = k.horiz ? pos : lane;
        const y = k.horiz ? lane : pos;
        const g = k.horiz
          ? ctx.createLinearGradient(x - 46, y, x, y)
          : ctx.createLinearGradient(x, y - 46, x, y);
        g.addColorStop(0, rgba(col, 0));
        g.addColorStop(1, rgba(col, o.dark ? 0.75 : 0.6));
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(k.horiz ? x - 46 : x, k.horiz ? y : y - 46);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = rgba(col, 0.95);
        ctx.fillRect(x - 2, y - 2, 4, 4);
      }
    },
  };
}

// ---------- Galactic Core: parallax star field, slow spiral galaxy, rare shooting stars ----------
function galactic(o: SceneOptions): Scene {
  const p = pal("galactic");
  const ink = "#1e2a6e";
  let w = 0,
    h = 0;
  type Star = { x: number; y: number; layer: number; s: number; ph: number; c: string };
  type Dust = { r: number; th: number; s: number; c: string; a: number };
  let stars: Star[] = [];
  let dust: Dust[] = [];
  let shot: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
  let last = 0;
  const starColors = o.dark ? ["#ffffff", p.b, p.c, "#a5f3fc"] : [ink, ink, "#b8860b", "#4338ca"];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      stars = Array.from({ length: cap(((w * h) / 4200) * o.factor, 380) }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        layer: i % 3,
        s: rnd(0.4, 1.5) * (1 + (i % 3) * 0.35),
        ph: Math.random() * Math.PI * 2,
        c: starColors[i % starColors.length]!,
      }));
      // Two logarithmic spiral arms plus a scattered halo.
      const arms = [p.a, p.b, p.c];
      dust = Array.from({ length: cap(300 * o.factor, 560) }, (_, i) => {
        const halo = i % 5 === 0;
        const r = halo ? Math.sqrt(Math.random()) : Math.pow(Math.random(), 0.8);
        const arm = i % 2;
        return {
          r,
          th: halo
            ? Math.random() * Math.PI * 2
            : arm * Math.PI + r * 5.2 + rnd(-0.35, 0.35) * (1 - r * 0.5),
          s: rnd(0.5, 1.8),
          c: arms[i % arms.length]!,
          a: rnd(0.25, 0.75) * (1 - r * 0.55),
        };
      });
    },
    frame(ctx, t) {
      const dt = Math.max(0, Math.min(50, t - last));
      last = t;
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      if (!o.dark) {
        // Astronomical chart: faint declination circles and hour lines around the radar.
        ctx.strokeStyle = rgba(ink, 0.07);
        ctx.lineWidth = 1;
        const step = Math.max(60, (a?.r ?? 180) * 0.5);
        ctx.beginPath();
        for (let r = step; r < Math.max(w, h) * 1.2; r += step) {
          ctx.moveTo(cx + r, cy);
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
        }
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(ang) * w * 2, cy + Math.sin(ang) * w * 2);
        }
        ctx.stroke();
      }
      // Parallax star field: far layers drift slowest.
      const drift = 0.004 * o.factor * dt;
      for (const st of stars) {
        st.x -= drift * (st.layer + 1);
        if (st.x < -2) st.x = w + 2;
        const tw = 0.6 + 0.4 * Math.sin(t * 0.0018 * (1 + st.layer * 0.4) + st.ph);
        ctx.fillStyle = rgba(st.c, (o.dark ? 0.85 : 0.45) * tw * (0.45 + st.layer * 0.25));
        ctx.fillRect(st.x, st.y, st.s, st.s);
      }
      // A giant faint spiral galaxy behind the radar, turning extremely slowly.
      const R = Math.max((a?.r ?? 180) * 2.6, Math.min(w, h) * 0.5);
      const rot = t * 0.000012 * o.factor;
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.32);
      core.addColorStop(0, rgba(p.c, o.dark ? 0.14 : 0.1));
      core.addColorStop(1, rgba(p.c, 0));
      ctx.fillStyle = core;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      for (const d of dust) {
        const ang = d.th + rot * (1.6 - d.r);
        const x = cx + Math.cos(ang) * d.r * R;
        const y = cy + Math.sin(ang) * d.r * R * 0.62;
        ctx.fillStyle = rgba(o.dark ? d.c : ink, d.a * (o.dark ? 0.55 : 0.28));
        ctx.fillRect(x, y, d.s, d.s);
      }
      // Rare shooting star.
      if (!shot && o.labels && Math.random() < 0.0009 * o.factor * (dt / 16)) {
        const fromLeft = Math.random() < 0.5;
        shot = {
          x: fromLeft ? rnd(0, w * 0.4) : rnd(w * 0.6, w),
          y: rnd(0, h * 0.35),
          vx: (fromLeft ? 1 : -1) * rnd(0.7, 1.1),
          vy: rnd(0.25, 0.45),
          life: 0,
        };
      }
      if (shot) {
        shot.life += dt;
        const k = shot.life / 900;
        if (k >= 1) shot = null;
        else {
          const x = shot.x + shot.vx * shot.life;
          const y = shot.y + shot.vy * shot.life;
          const g = ctx.createLinearGradient(x, y, x - shot.vx * 120, y - shot.vy * 120);
          const alpha = Math.sin(Math.PI * k) * (o.dark ? 0.9 : 0.5);
          g.addColorStop(0, rgba(o.dark ? "#ffffff" : ink, alpha));
          g.addColorStop(1, rgba(o.dark ? p.b : ink, 0));
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - shot.vx * 120, y - shot.vy * 120);
          ctx.stroke();
        }
      }
    },
  };
}

// ---------- Digital Twin City: skyline, twinkling windows, fog, searchlight ----------
function radarSweepSeconds(): number | null {
  // The searchlight follows the radar's own SVG clock so both sweeps stay aligned.
  const svg = document.querySelector<SVGSVGElement>(".radar-stage svg[role='group']");
  return svg && typeof svg.getCurrentTime === "function" ? svg.getCurrentTime() : null;
}

function city(o: SceneOptions): Scene {
  const p = pal("city");
  let w = 0,
    h = 0;
  type Bldg = { x: number; bw: number; bh: number; far: boolean };
  type Win = { x: number; y: number; ph: number; sp: number };
  let bldgs: Bldg[] = [];
  let wins: Win[] = [];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      bldgs = [];
      wins = [];
      const base = h * 0.98;
      const maxH = Math.min(h * 0.32, 260);
      const winCap = cap(700 * o.factor, 1100);
      for (const far of [true, false]) {
        let x = -10;
        while (x < w + 10) {
          const bw = rnd(18, far ? 44 : 64);
          const bh = rnd(0.25, 1) * maxH * (far ? 1.15 : 0.8);
          bldgs.push({ x, bw, bh, far });
          if (!far) {
            for (let wy = base - bh + 8; wy < base - 6; wy += 9) {
              for (let wx = x + 5; wx < x + bw - 5; wx += 7) {
                if (wins.length < winCap && Math.random() < 0.3)
                  wins.push({ x: wx, y: wy, ph: Math.random() * 6.28, sp: rnd(0.0002, 0.0009) });
              }
            }
          }
          x += bw + rnd(1, far ? 4 : 8);
        }
      }
    },
    frame(ctx, t) {
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      const base = h * 0.98;
      // Searchlight synchronised with the radar sweep (8 s per turn).
      const secs = (o.labels ? radarSweepSeconds() : null) ?? t / 1000;
      const ang = ((secs % 8) / 8) * Math.PI * 2;
      const L = Math.max(w, h) * 1.2;
      const beam = ctx.createRadialGradient(cx, cy, 0, cx, cy, L);
      beam.addColorStop(0, rgba(p.a, o.dark ? 0.12 : 0.08));
      beam.addColorStop(1, rgba(p.a, 0));
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, Math.max(0, L), ang - 0.14, ang);
      ctx.closePath();
      ctx.fill();
      // Skyline silhouettes: far layer paler, near layer solid.
      for (const b of bldgs) {
        ctx.fillStyle = o.dark
          ? b.far
            ? "rgba(34,50,84,0.45)"
            : "rgba(12,20,38,0.92)"
          : b.far
            ? "rgba(148,170,200,0.25)"
            : "rgba(120,145,180,0.38)";
        ctx.fillRect(b.x, base - b.bh, b.bw, b.bh + 4);
      }
      // Twinkling windows (night) / sun glints (day).
      for (const wn of wins) {
        const v = Math.sin(t * wn.sp + wn.ph);
        if (v < -0.2) continue;
        ctx.fillStyle = o.dark
          ? rgba(Math.sin(wn.ph * 3) > 0.6 ? p.a : p.b, 0.35 + v * 0.45)
          : rgba("#ffffff", 0.25 + v * 0.35);
        ctx.fillRect(wn.x, wn.y, 2.6, 3.4);
      }
      // Fog band over the street level.
      const fog = ctx.createLinearGradient(0, base - h * 0.22, 0, h);
      fog.addColorStop(0, o.dark ? "rgba(6,11,22,0)" : "rgba(243,246,250,0)");
      fog.addColorStop(1, o.dark ? "rgba(34,211,238,0.10)" : "rgba(243,246,250,0.7)");
      ctx.fillStyle = fog;
      ctx.fillRect(0, base - h * 0.22, w, h);
    },
  };
}

// ---------- As-Is → To-Be: blueprint grid with slowly drafted architecture sketches ----------
type Pt = [number, number];
const ISO = (x: number, y: number, z: number): Pt => [(x - y) * 0.87, (x + y) * 0.5 - z];
function boxLines(wd: number, dp: number, ht: number): Pt[][] {
  const c = (x: number, y: number, z: number) => ISO(x, y, z);
  return [
    [c(0, 0, 0), c(wd, 0, 0), c(wd, dp, 0), c(0, dp, 0), c(0, 0, 0)],
    [c(0, 0, ht), c(wd, 0, ht), c(wd, dp, ht), c(0, dp, ht), c(0, 0, ht)],
    [c(0, 0, 0), c(0, 0, ht)],
    [c(wd, 0, 0), c(wd, 0, ht)],
    [c(wd, dp, 0), c(wd, dp, ht)],
    [c(0, dp, 0), c(0, dp, ht)],
  ];
}
function ellipse(cx: number, cy: number, rx: number, ry: number, from = 0, to = Math.PI * 2): Pt[] {
  return Array.from({ length: 25 }, (_, k) => {
    const a = from + ((to - from) * k) / 24;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as Pt;
  });
}
const SKETCHES: { label: string; lines: Pt[][] }[] = [
  {
    label: "SRV-01",
    lines: [...boxLines(30, 22, 40), ...[12, 24].map((z) => [ISO(30, 0, z), ISO(30, 22, z)])],
  },
  {
    label: "CLOUD",
    lines: [
      [
        ...ellipse(-14, 0, 14, 12, Math.PI * 0.5, Math.PI * 1.5),
        ...ellipse(0, -10, 16, 14, Math.PI, Math.PI * 2),
        ...ellipse(16, -2, 12, 11, Math.PI * 1.3, Math.PI * 2.5),
        [-14, 12],
      ],
    ],
  },
  {
    label: "DB",
    lines: [
      ellipse(0, 0, 20, 7),
      [...ellipse(0, 34, 20, 7, 0, Math.PI)],
      ellipse(0, 17, 20, 7, 0, Math.PI),
      [
        [-20, 0],
        [-20, 34],
      ],
      [
        [20, 0],
        [20, 34],
      ],
    ],
  },
  {
    label: "API",
    lines: [
      Array.from({ length: 7 }, (_, k) => {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        return [Math.cos(a) * 20, Math.sin(a) * 20] as Pt;
      }),
      [
        [-6, -7],
        [-11, 0],
        [-6, 7],
      ],
      [
        [6, -7],
        [11, 0],
        [6, 7],
      ],
    ],
  },
];
const lineLen = (l: Pt[]) =>
  l.reduce((s, pt, i) => (i ? s + Math.hypot(pt[0] - l[i - 1]![0], pt[1] - l[i - 1]![1]) : 0), 0);

function tobe(o: SceneOptions): Scene {
  const p = pal("tobe");
  const ink = o.dark ? "#e0f2fe" : "#1d4e89";
  let w = 0,
    h = 0;
  let grid: HTMLCanvasElement | null = null;
  type Inst = { k: number; x: number; y: number; sc: number; born: number };
  let inst: Inst[] = [];
  const PERIOD = 12000;
  const place = (s: Inst, now: number, stagger: number) => {
    const a = o.labels ? getRadarAnchor() : null;
    for (let tries = 0; tries < 12; tries++) {
      s.x = rnd(40, Math.max(60, w - 40));
      s.y = rnd(60, Math.max(80, h - 60));
      if (!a || Math.hypot(s.x - a.x, s.y - a.y) > a.r * 1.2 + 40) break;
    }
    s.k = Math.floor(Math.random() * SKETCHES.length);
    s.sc = rnd(1.1, 1.8) * (o.labels ? 1 : 0.7);
    s.born = now - stagger;
  };
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      // Pre-render the static grid once per size.
      grid = document.createElement("canvas");
      grid.width = Math.max(1, Math.round(w));
      grid.height = Math.max(1, Math.round(h));
      const g = grid.getContext("2d");
      if (g) {
        for (const [step, alpha] of [
          [24, o.dark ? 0.06 : 0.07],
          [120, o.dark ? 0.12 : 0.13],
        ] as const) {
          g.strokeStyle = rgba(ink, alpha);
          g.lineWidth = 1;
          g.beginPath();
          for (let x = 0.5; x < w; x += step) {
            g.moveTo(x, 0);
            g.lineTo(x, h);
          }
          for (let y = 0.5; y < h; y += step) {
            g.moveTo(0, y);
            g.lineTo(w, y);
          }
          g.stroke();
        }
      }
      const now = performance.now();
      inst = Array.from({ length: cap(4 * o.factor, 8) }, (_, i) => {
        const s: Inst = { k: 0, x: 0, y: 0, sc: 1, born: 0 };
        place(s, now, (i / Math.max(1, cap(4 * o.factor, 8))) * PERIOD);
        return s;
      });
    },
    frame(ctx) {
      const now = performance.now();
      if (grid) ctx.drawImage(grid, 0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const s of inst) {
        let age = now - s.born;
        if (age > PERIOD) {
          place(s, now, 0);
          age = 0;
        }
        // Draw (0–4.5 s), hold, fade out (8–10 s), rest.
        const draw = Math.min(1, age / 4500);
        const fade = age < 8000 ? 1 : Math.max(0, 1 - (age - 8000) / 2000);
        if (fade <= 0) continue;
        const sk = SKETCHES[s.k]!;
        const total = sk.lines.reduce((acc, l) => acc + lineLen(l), 0);
        let budget = draw * total;
        ctx.strokeStyle = rgba(ink, (o.dark ? 0.32 : 0.36) * fade);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const l of sk.lines) {
          if (budget <= 0) break;
          ctx.moveTo(s.x + l[0]![0] * s.sc, s.y + l[0]![1] * s.sc);
          for (let i = 1; i < l.length && budget > 0; i++) {
            const [x0, y0] = l[i - 1]!;
            const [x1, y1] = l[i]!;
            const seg = Math.hypot(x1 - x0, y1 - y0);
            const k = Math.min(1, budget / Math.max(seg, 0.001));
            ctx.lineTo(s.x + (x0 + (x1 - x0) * k) * s.sc, s.y + (y0 + (y1 - y0) * k) * s.sc);
            budget -= seg;
          }
        }
        ctx.stroke();
        // Pen nib and drafting label.
        if (draw < 1) {
          ctx.fillStyle = rgba(p.a, 0.7 * fade);
          ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
        } else if (o.labels) {
          ctx.fillStyle = rgba(ink, 0.4 * fade);
          ctx.font = "10px 'JetBrains Mono', ui-monospace, monospace";
          ctx.fillText(sk.label, s.x - 18 * s.sc, s.y + 44 * s.sc);
        }
      }
    },
  };
}

// ---------- Chronos Evolution: giant faint gear rings + orbiting time particles ----------
function chronos(o: SceneOptions): Scene {
  const p = pal("chronos");
  const ink = o.dark ? p.a : "#1e2a55";
  const gold = o.dark ? p.b : "#b7791f";
  let w = 0,
    h = 0;
  type Mote = { r: number; th: number; v: number; s: number; c: string; ph: number };
  let motes: Mote[] = [];
  const GEARS = [
    { k: 1.55, teeth: 48, dir: 1 },
    { k: 2.25, teeth: 72, dir: -1 },
    { k: 3.1, teeth: 96, dir: 1 },
  ];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      motes = Array.from({ length: cap(60 * o.factor, 120) }, (_, i) => ({
        r: rnd(1.15, 3.4),
        th: Math.random() * Math.PI * 2,
        v: rnd(0.4, 1) * (i % 2 ? 1 : -1),
        s: rnd(0.8, 2),
        c: i % 3 === 0 ? gold : ink,
        ph: Math.random() * Math.PI * 2,
      }));
    },
    frame(ctx, t) {
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      const R = Math.max(a?.r ?? 0, Math.min(w, h) * 0.28);
      ctx.lineWidth = 1;
      for (const g of GEARS) {
        const rr = R * g.k;
        const rot = t * 0.000006 * o.factor * g.dir * (4 / g.k);
        ctx.strokeStyle = rgba(ink, o.dark ? 0.09 : 0.08);
        ctx.beginPath();
        for (let k = 0; k <= g.teeth * 2; k++) {
          const ang = rot + (k / (g.teeth * 2)) * Math.PI * 2;
          const r2 = k % 2 ? rr : rr + 7;
          const x = cx + Math.cos(ang) * r2;
          const y = cy + Math.sin(ang) * r2;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(0, rr - 14), 0, Math.PI * 2);
        ctx.stroke();
        // Minute marks on the inner rim.
        ctx.strokeStyle = rgba(gold, o.dark ? 0.1 : 0.12);
        ctx.beginPath();
        for (let k = 0; k < 60; k++) {
          const ang = -rot * 0.5 + (k / 60) * Math.PI * 2;
          const r0 = rr - 14;
          const r1 = r0 - (k % 5 ? 4 : 9);
          ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
          ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        }
        ctx.stroke();
      }
      for (const m of motes) {
        const ang = m.th + t * 0.00004 * o.factor * m.v;
        const x = cx + Math.cos(ang) * m.r * R;
        const y = cy + Math.sin(ang) * m.r * R * 0.85;
        if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
        const tw = 0.5 + 0.5 * Math.sin(t * 0.0015 + m.ph);
        ctx.fillStyle = rgba(m.c, (o.dark ? 0.55 : 0.35) * tw);
        ctx.beginPath();
        ctx.arc(x, y, m.s, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

// ---------- Vision Mosaic: girih tessellation revealed in waves + light motes ----------
function mosaic(o: SceneOptions): Scene {
  const p = pal("mosaic");
  const gold = o.dark ? p.a : "#a07a2c";
  const lapis = o.dark ? p.b : p.c;
  let w = 0,
    h = 0;
  let tile: HTMLCanvasElement | null = null;
  let pat: CanvasPattern | null = null;
  type Mote = { x: number; y: number; s: number; v: number; ph: number };
  let motes: Mote[] = [];
  const S = 64;
  function drawTile(): HTMLCanvasElement | null {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d");
    if (!g) return null;
    const half = S / 2;
    const a = S * 0.3;
    const b = a * Math.SQRT2;
    g.translate(half, half);
    g.strokeStyle = gold;
    g.lineWidth = 1;
    g.beginPath();
    g.rect(-a, -a, a * 2, a * 2);
    g.moveTo(0, -b);
    g.lineTo(b, 0);
    g.lineTo(0, b);
    g.lineTo(-b, 0);
    g.closePath();
    const links: [number, number, number, number][] = [
      [b, 0, half, 0],
      [-b, 0, -half, 0],
      [0, b, 0, half],
      [0, -b, 0, -half],
      [a, a, half, half],
      [-a, a, -half, half],
      [a, -a, half, -half],
      [-a, -a, -half, -half],
    ];
    for (const [x0, y0, x1, y1] of links) {
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
    }
    g.stroke();
    return c;
  }
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      tile = tile ?? drawTile();
      motes = Array.from({ length: cap(40 * o.factor, 80) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        s: rnd(1, 2.6),
        v: rnd(0.004, 0.012),
        ph: Math.random() * Math.PI * 2,
      }));
    },
    frame(ctx, t) {
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      if (tile && !pat) pat = ctx.createPattern(tile, "repeat");
      {
        if (pat) {
          pat.setTransform?.(new DOMMatrix().translate(cx - S / 2, cy - S / 2));
          ctx.fillStyle = pat;
          // Very faint everywhere…
          ctx.globalAlpha = o.dark ? 0.06 : 0.07;
          ctx.fillRect(0, 0, w, h);
          // …and revealed in slow waves travelling outward from the radar centre.
          const maxR = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
          const band = 220;
          const period = maxR + band;
          for (let k = 0; k < 2; k++) {
            const r = ((t * 0.035 * o.factor + k * period * 0.5) % period) - band * 0.5;
            const r0 = Math.max(0, r - band / 2);
            const r1 = Math.max(1, r + band / 2);
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, r1, 0, Math.PI * 2);
            ctx.arc(cx, cy, r0, 0, Math.PI * 2, true);
            ctx.clip();
            ctx.globalAlpha = (o.dark ? 0.18 : 0.2) * (1 - Math.min(1, r / maxR) * 0.6);
            ctx.fillRect(0, 0, w, h);
            ctx.restore();
          }
          ctx.globalAlpha = 1;
        }
      }
      // Soft light motes drifting upward.
      for (const m of motes) {
        m.y -= m.v * 16 * o.factor;
        if (m.y < -4) {
          m.y = h + 4;
          m.x = Math.random() * w;
        }
        const tw = 0.5 + 0.5 * Math.sin(t * 0.0012 + m.ph);
        const gr = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.s * 3);
        gr.addColorStop(0, rgba(gold, (o.dark ? 0.45 : 0.35) * tw));
        gr.addColorStop(1, rgba(lapis, 0));
        ctx.fillStyle = gr;
        ctx.fillRect(m.x - m.s * 3, m.y - m.s * 3, m.s * 6, m.s * 6);
      }
    },
  };
}

// ---------- Fusion Reactor: magnetic field lines around the radar + drifting ions ----------
function reactor(o: SceneOptions): Scene {
  const p = pal("reactor");
  const cyan = o.dark ? p.a : "#0e7490";
  const mag = o.dark ? p.b : "#7c3aed";
  let w = 0,
    h = 0;
  type Ion = { x: number; y: number; vx: number; vy: number; c: string; ph: number };
  let ions: Ion[] = [];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      ions = Array.from({ length: cap(70 * o.factor, 140) }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: rnd(-0.015, 0.015),
        vy: rnd(-0.015, 0.015),
        c: i % 3 ? cyan : mag,
        ph: Math.random() * Math.PI * 2,
      }));
    },
    frame(ctx, t) {
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      const R = Math.max(a?.r ?? 0, Math.min(w, h) * 0.28);
      // Dipole field lines r = L·sin²θ around a vertical axis through the radar.
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 10]);
      ctx.lineDashOffset = -t * 0.012 * o.factor;
      for (let k = 0; k < 6; k++) {
        const L = R * (1.5 + k * 0.55);
        ctx.strokeStyle = rgba(k % 2 ? mag : cyan, (o.dark ? 0.12 : 0.1) * (1 - k * 0.1));
        for (const side of [1, -1]) {
          ctx.beginPath();
          for (let s = 0; s <= 64; s++) {
            const th = 0.12 + (s / 64) * (Math.PI - 0.24);
            const r = L * Math.sin(th) ** 2;
            const x = cx + side * r * Math.sin(th);
            const y = cy - r * Math.cos(th);
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      // Faint core bloom behind the radar.
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.3);
      g.addColorStop(0, rgba(cyan, o.dark ? 0.1 : 0.06));
      g.addColorStop(1, rgba(cyan, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
      for (const ion of ions) {
        ion.x += ion.vx * 16 * o.factor;
        ion.y += ion.vy * 16 * o.factor;
        if (ion.x < -4) ion.x = w + 4;
        if (ion.x > w + 4) ion.x = -4;
        if (ion.y < -4) ion.y = h + 4;
        if (ion.y > h + 4) ion.y = -4;
        const fl = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.003 + ion.ph));
        ctx.fillStyle = rgba(ion.c, (o.dark ? 0.6 : 0.4) * fl);
        ctx.fillRect(ion.x, ion.y, 1.6, 1.6);
      }
    },
  };
}

// ---------- Data Fabric: page-wide woven cloth undulating in slow wind ----------
function fabric(o: SceneOptions): Scene {
  const p = pal("fabric");
  const warpC = o.dark ? p.b : "#4338ca";
  const weftC = o.dark ? p.a : "#0284c7";
  let w = 0,
    h = 0;
  const G = 30;
  const wind = (x: number, y: number, k: number) =>
    7 * Math.sin(x * 0.007 + y * 0.005 + k) + 3 * Math.sin(x * 0.017 - y * 0.011 - k * 1.4);
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
    },
    frame(ctx, t) {
      const k = t * 0.0004 * Math.max(0.4, o.factor);
      // Parallax: the cloth drifts at a fraction of the page scroll.
      const scroll = o.labels ? window.scrollY * 0.18 : 0;
      const off = -(scroll % G);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(weftC, o.dark ? 0.08 : 0.09);
      ctx.beginPath();
      for (let y0 = off - G; y0 < h + G; y0 += G) {
        for (let x = -24; x <= w + 24; x += 24) {
          const y = y0 + wind(x, y0 + scroll, k);
          if (x === -24) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.strokeStyle = rgba(warpC, o.dark ? 0.08 : 0.08);
      ctx.beginPath();
      for (let x0 = -G; x0 < w + G; x0 += G) {
        for (let y = off - 24; y <= h + 24; y += 24) {
          const x = x0 + wind(x0, y + scroll, k + 1.7) * 0.8;
          if (y === off - 24) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      const a = o.labels ? getRadarAnchor() : null;
      const cx = a?.x ?? w / 2;
      const cy = a?.y ?? h * 0.45;
      const R = Math.max(a?.r ?? 0, Math.min(w, h) * 0.3) * 1.4;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, rgba(o.dark ? p.c : "#10b981", o.dark ? 0.07 : 0.05));
      g.addColorStop(0.5, rgba(weftC, o.dark ? 0.05 : 0.04));
      g.addColorStop(1, rgba(weftC, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    },
  };
}

// ---------- Tech Doppler: topographic contours, scanlines, drifting cloud shadows ----------
function doppler(o: SceneOptions): Scene {
  const ink = o.dark ? "#22c55e" : "#166534";
  let w = 0,
    h = 0;
  let topo: Path2D | null = null;
  type Cloud = { x: number; y: number; r: number; v: number };
  let clouds: Cloud[] = [];
  return {
    resize(nw, nh) {
      w = nw;
      h = nh;
      const size = 72;
      const extent = Math.max(w, h) / 2;
      const peaks = Array.from({ length: 8 }, () => ({
        x: rnd(-extent, extent),
        y: rnd(-extent, extent),
        s: rnd(extent * 0.12, extent * 0.32),
        a: rnd(0.5, 1),
      }));
      const data = new Float32Array(size * size);
      const cell = (extent * 2) / size;
      let max = 0;
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const px = -extent + (i + 0.5) * cell;
          const py = -extent + (j + 0.5) * cell;
          let v = 0;
          for (const pk of peaks)
            v += pk.a * Math.exp(-((px - pk.x) ** 2 + (py - pk.y) ** 2) / (2 * pk.s * pk.s));
          data[j * size + i] = v;
          if (v > max) max = v;
        }
      }
      const d = contourPath({ size, extent, data, max }, [0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84]);
      topo = d ? new Path2D(d) : null;
      clouds = Array.from({ length: cap(4 * o.factor, 6) }, () => ({
        x: rnd(0, w),
        y: rnd(0, h),
        r: rnd(Math.min(w, h) * 0.2, Math.min(w, h) * 0.45),
        v: rnd(0.004, 0.009),
      }));
    },
    frame(ctx, t) {
      if (topo) {
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.strokeStyle = rgba(ink, o.dark ? 0.16 : 0.18);
        ctx.lineWidth = 1;
        ctx.stroke(topo);
        ctx.restore();
      }
      // Cloud shadows drift slowly across the chart.
      for (const c of clouds) {
        const x = ((c.x + t * c.v * o.factor) % (w + c.r * 2)) - c.r;
        const g = ctx.createRadialGradient(x, c.y, 0, x, c.y, c.r);
        g.addColorStop(0, o.dark ? "rgba(0,0,0,0.22)" : "rgba(30,50,30,0.06)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - c.r, c.y - c.r, c.r * 2, c.r * 2);
      }
      // CRT scanlines plus one slow bright band.
      ctx.fillStyle = rgba(ink, o.dark ? 0.035 : 0.03);
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      const band = ((t * 0.04 * o.factor) % (h + 160)) - 80;
      const g = ctx.createLinearGradient(0, band - 60, 0, band + 60);
      g.addColorStop(0, rgba(ink, 0));
      g.addColorStop(0.5, rgba(ink, o.dark ? 0.05 : 0.035));
      g.addColorStop(1, rgba(ink, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, band - 60, w, 120);
    },
  };
}

export function createSignatureScene(id: DesignThemeId, o: SceneOptions): Scene | null {
  switch (id) {
    case "strata":
      return strata(o);
    case "warp":
      return warp(o);
    case "mission":
      return mission(o);
    case "galactic":
      return galactic(o);
    case "city":
      return city(o);
    case "tobe":
      return tobe(o);
    case "chronos":
      return chronos(o);
    case "mosaic":
      return mosaic(o);
    case "reactor":
      return reactor(o);
    case "fabric":
      return fabric(o);
    case "doppler":
      return doppler(o);
    default:
      return null;
  }
}
