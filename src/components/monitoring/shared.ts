import { type ErrorSeverity, type ErrorStatus } from "@/lib/error-monitoring";
import { type HealthStatus } from "@/lib/health-checks";

export const PAGE = 25;
export const RANGES = [
  ["24 hours", 1],
  ["7 days", 7],
  ["30 days", 30],
] as const;
export const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";
export const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB") : "—");
export const sinceDays = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
export const sevTone = (s: ErrorSeverity) =>
  s === "critical" || s === "high" ? "destructive" : s === "medium" ? "secondary" : "outline";
export const healthTone = (s: HealthStatus) =>
  s === "down" ? "destructive" : s === "degraded" ? "secondary" : "outline";
export const STATUS_TEXT: Record<ErrorStatus, string> = {
  new: "New",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
  ignored: "Ignored",
};
