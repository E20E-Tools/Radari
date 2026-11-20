// Recharts is heavy; this module is loaded lazily so it stays out of the
// cold-start module graph for every other route.
import {
  Area,
  AreaChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
  LineChart,
  Line,
} from "recharts";
import { RINGS, RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";

export type MonthlyRingRow = { month: string } & Record<RingId, number>;
export type RingHistoryRow = { date: string; rank: number };

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--popover-foreground)",
};

export function MonthlyRingChart({
  data,
  ringNames,
}: {
  data: MonthlyRingRow[];
  ringNames: Record<RingId, string>;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} accessibilityLayer={false}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="month" stroke="var(--muted-foreground)" fontSize={12} />
        <YAxis allowDecimals={false} stroke="var(--muted-foreground)" fontSize={12} width={32} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend />
        {[...RINGS].reverse().map((r) => (
          <Area
            key={r}
            type="monotone"
            dataKey={r}
            name={ringNames[r]}
            stackId="rings"
            stroke={RING_COLOR_VAR[r]}
            fill={RING_COLOR_VAR[r]}
            fillOpacity={0.55}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Stacked areas of active technologies per quadrant; `series` are data keys with names/colours. */
export function QuadrantAreaChart({
  data,
  series,
}: {
  data: Record<string, number | string>[];
  series: { key: string; name: string; color: string; dim?: boolean }[];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} accessibilityLayer={false}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={12} />
        <YAxis allowDecimals={false} stroke="var(--muted-foreground)" fontSize={12} width={32} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stackId="q"
            stroke={s.color}
            fill={s.color}
            fillOpacity={s.dim ? 0.1 : 0.5}
            strokeOpacity={s.dim ? 0.3 : 1}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function RingHistoryChart({
  data,
  ringNames,
}: {
  data: RingHistoryRow[];
  ringNames: string[];
}) {
  const { tx } = useI18n();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} accessibilityLayer={false}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis
          dataKey="date"
          tickFormatter={(v) => String(v).slice(0, 10)}
          stroke="var(--muted-foreground)"
          fontSize={12}
        />
        <YAxis
          domain={[0, 3]}
          ticks={[0, 1, 2, 3]}
          reversed
          tickFormatter={(n) => ringNames[Number(n)] ?? String(n)}
          stroke="var(--muted-foreground)"
          fontSize={12}
          width={64}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => ringNames[Number(v)] ?? String(v)} />
        <Line
          type="stepAfter"
          dataKey="rank"
          name={tx("Ring")}
          stroke="var(--primary)"
          strokeWidth={2.5}
          dot={{ r: 4 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
