// Recharts is heavy; this module is loaded lazily so it stays out of the
// cold-start module graph for every other route.
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import type { CostGroup, CostTrend } from "@/lib/ai-cost";

export function CostTrendChart({ data }: { data: CostTrend[] }) {
  return (
    <ResponsiveContainer>
      <LineChart data={data}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="bucket" tickFormatter={(d) => String(d).slice(0, 10)} />
        <YAxis />
        <Tooltip />
        <Line dataKey="actual_usd" name="Actual USD" stroke="var(--chart-1)" connectNulls={false} />
        <Line
          dataKey="estimated_usd"
          name="Estimated USD"
          stroke="var(--chart-2)"
          connectNulls={false}
        />
        <Line dataKey="legacy_usd" name="Legacy USD" stroke="var(--chart-3)" connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function CostGroupChart({ rows }: { rows: CostGroup[] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={rows.slice(0, 12)}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tick={false} />
        <YAxis />
        <Tooltip />
        <Bar dataKey="actual_usd" name="Actual USD" fill="var(--chart-1)" />
        <Bar dataKey="estimated_usd" name="Estimated USD" fill="var(--chart-2)" />
        <Bar dataKey="legacy_usd" name="Legacy USD" fill="var(--chart-3)" />
      </BarChart>
    </ResponsiveContainer>
  );
}
