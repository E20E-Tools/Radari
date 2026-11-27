// Recharts is heavy; this module is loaded lazily (like trends-charts) so it stays out of the
// cold-start module graph. Charts are decorative for assistive technology: every block also
// renders a screen-reader table of the same numbers (docs/agents/interface.md components-06).
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RING_COLOR_VAR, RINGS, type RingId } from "@/lib/radar-types";
import type { BlockResult } from "@/lib/ai-view-spec";

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--popover-foreground)",
};
const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];
const colorFor = (key: string, i: number) =>
  (RINGS as string[]).includes(key) ? RING_COLOR_VAR[key as RingId] : PALETTE[i % PALETTE.length]!;

export default function ViewChart({ block }: { block: BlockResult }) {
  const data = block.points.map((p) => ({
    label: p.label,
    ...Object.fromEntries(block.series.map((s, i) => [s, p.values[i] ?? 0])),
  }));
  const axis = { stroke: "var(--muted-foreground)", fontSize: 12 };
  if (block.display === "pie")
    return (
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Tooltip contentStyle={tooltipStyle} />
          <Legend />
          <Pie
            data={block.points.map((p) => ({ name: p.label, value: p.values[0] ?? 0 }))}
            dataKey="value"
            nameKey="name"
            innerRadius="45%"
            outerRadius="80%"
            isAnimationActive={false}
          >
            {block.points.map((p, i) => (
              <Cell key={p.label} fill={colorFor(p.label, i)} stroke="var(--card)" />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    );
  if (block.display === "line")
    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} accessibilityLayer={false}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" {...axis} />
          <YAxis allowDecimals={false} width={32} {...axis} />
          <Tooltip contentStyle={tooltipStyle} />
          {block.series.map((s, i) => (
            <Line
              key={s}
              type="monotone"
              dataKey={s}
              stroke={colorFor(s, i)}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} accessibilityLayer={false}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          {...axis}
          interval={0}
          tickFormatter={(v: string) => v.slice(0, 14)}
        />
        <YAxis allowDecimals={false} width={32} {...axis} />
        <Tooltip contentStyle={tooltipStyle} />
        {block.series.length > 1 && <Legend />}
        {block.series.map((s, i) => (
          <Bar
            key={s}
            dataKey={s}
            {...(block.display === "stacked_bar" ? { stackId: "stack" } : {})}
            fill={block.series.length > 1 ? colorFor(s, i) : "var(--chart-1)"}
            isAnimationActive={false}
          >
            {block.series.length === 1 &&
              block.points.map((p, j) => <Cell key={p.label} fill={colorFor(p.label, j)} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
