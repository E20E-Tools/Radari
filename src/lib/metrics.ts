import { dbError } from "./safe-db-error";
import { typedRpc } from "./typed-rpc";
import { supabase } from "@/integrations/supabase/client";
import { safeCsvCell } from "./item-field-rules";

export type Preset = 7 | 30 | 90;
export interface Range {
  from: string;
  to: string;
}

/** Calendar date (YYYY-MM-DD) of an instant in an IANA time zone. */
export function localDate(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Last N local days, inclusive of today. */
export function presetRange(days: Preset, now: Date, tz: string): Range {
  const to = localDate(now, tz);
  const d = new Date(`${to}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return { from: d.toISOString().slice(0, 10), to };
}

export function validRange(r: Range): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.from) || !/^\d{4}-\d{2}-\d{2}$/.test(r.to) || r.to < r.from)
    return false;
  return (Date.parse(r.to) - Date.parse(r.from)) / 86400000 <= 731;
}

export interface Metrics {
  hourly: { views: number; searches: number; tech_views: number };
  series: { day: string; views: number; searches: number; tech_views: number }[];
  daily_utc: {
    views: number;
    searches: number;
    tech_views: number;
    unique_visitors_est: number;
    duplicates: number;
    throttled: number;
    rejected: number;
    estimated_days: number;
    days_with_data: number;
  };
  signed_in_users: number;
  top_technologies: { item_id: string; views: number }[];
  tech_series: { day: string; item_id: string; views: number }[];
  retention: {
    daily_since: string | null;
    hourly_since: string | null;
    raw_since: string | null;
    last_event: string | null;
  };
}

export async function fetchMetrics(r: Range, tz: string): Promise<Metrics> {
  const { data, error } = await typedRpc(supabase, "radar_metrics", {
    _from: r.from,
    _to: r.to,
    _tz: tz,
  });
  if (error) throw dbError(error.message);
  return data as unknown as Metrics;
}

/** Hours older than the hourly data only exist as UTC daily totals, so local-day charts would be incomplete. */
export function coverage(m: Metrics, r: Range): "complete" | "partial" | "none" {
  if (!m.retention.daily_since) return "none";
  const hourlyDay = m.retention.hourly_since?.slice(0, 10);
  return !hourlyDay || r.from < hourlyDay ? "partial" : "complete";
}

/** Tracking looks off when there were no accepted events for over 2 days. */
export function trackingStale(lastEvent: string | null, now: Date): boolean {
  return !lastEvent || now.getTime() - Date.parse(lastEvent) > 2 * 86400000;
}

const cell = (v: string | number) => safeCsvCell(v);
export function toCsv(headers: string[], rows: (string | number)[][]): string {
  return [headers, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}
