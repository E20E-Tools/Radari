import { z } from "zod";
import { safeCsvCell } from "./item-field-rules";

export const PROVIDERS = [
  "groq",
  "openrouter",
  "mistral",
  "deepseek",
  "together",
  "ai_gateway",
  "openai",
] as const;
export type AiProvider = (typeof PROVIDERS)[number];
export function providerFromUrl(url: string): AiProvider | undefined {
  const hosts: Record<string, AiProvider> = {
    "api.groq.com": "groq",
    "openrouter.ai": "openrouter",
    "api.mistral.ai": "mistral",
    "api.deepseek.com": "deepseek",
    "api.together.xyz": "together",
    "ai.gateway.lovable.dev": "ai_gateway",
    "api.openai.com": "openai",
  };
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port
      ? hosts[u.hostname]
      : undefined;
  } catch {
    return undefined;
  }
}
export const costFilters = z
  .object({
    from: z.string().datetime(),
    to: z.string().datetime(),
    provider: z.enum([...PROVIDERS, "unknown"]).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    userId: z.string().uuid().optional(),
    status: z.enum(["ok", "error", "timeout", "cancelled", "running"]).optional(),
    grain: z.enum(["day", "week", "month"]).default("day"),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).max(10000).default(0),
  })
  .strict()
  .refine(
    (d) =>
      Date.parse(d.to) > Date.parse(d.from) &&
      Date.parse(d.to) - Date.parse(d.from) <= 366 * 86400000,
    "Choose a date range of at most 366 days.",
  );
export type CostFilters = z.infer<typeof costFilters>;
export const priceInput = z
  .object({
    model: z.string().trim().min(1).max(200),
    input: z.number().min(0).max(1000),
    output: z.number().min(0).max(1000),
    effective: z.string().datetime(),
    reason: z.string().trim().min(5).max(1000),
  })
  .strict();
export const thresholdsInput = z
  .object({
    thresholds: z
      .array(z.number().int().min(1).max(100))
      .min(1)
      .max(5)
      .refine((a) => new Set(a).size === a.length),
  })
  .strict();
export interface CostGroup {
  dimension: string;
  label: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  actual_usd: number | null;
  estimated_usd: number | null;
  legacy_usd: number | null;
  unknown_requests: number;
}
export interface CostTrend {
  bucket: string;
  requests: number;
  actual_usd: number | null;
  estimated_usd: number | null;
  legacy_usd: number | null;
  unknown_requests: number;
}
export interface CostRow {
  id: string;
  provider: string | null;
  model: string | null;
  user_id: string | null;
  started_at: string;
  status: string;
  tokens_in: number | null;
  tokens_out: number | null;
  tokens_estimated: boolean;
  cost_usd: number | null;
  cost_basis: string;
  latency_ms: number | null;
  call_count: number | null;
  provider_request_ids: string[];
}
export interface CostReport {
  summary: {
    requests: number;
    success: number;
    failed: number;
    running: number;
    actual_usd: number | null;
    estimated_usd: number | null;
    legacy_usd: number | null;
    unknown_requests: number;
    known_requests: number;
    average_known_usd: number | null;
    input_tokens: number;
    output_tokens: number;
    estimated_token_requests: number;
    provider_calls: number | null;
    pending_usd: number;
  };
  groups: CostGroup[];
  groups_truncated: boolean;
  trend: CostTrend[];
  rows: CostRow[];
  budget: {
    limit_usd: number;
    settled_usd: number;
    pending_usd: number;
    committed_usd: number;
    unknown_requests: number;
    thresholds: number[];
    daily_requests: number;
    monthly_requests: number;
    daily_limit: number;
    monthly_limit: number;
  };
}
export interface PriceRow {
  id?: string;
  model: string;
  input_usd_per_mtok: number;
  output_usd_per_mtok: number;
  effective_at?: string;
  created_at?: string;
  reason?: string;
}
export interface Prices {
  current: PriceRow[];
  versions: PriceRow[];
}
export const usd = (n: number | null | undefined) =>
  n == null
    ? "Unknown"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 4,
        maximumFractionDigits: 6,
      }).format(n);
export function remainingBudget(b: CostReport["budget"]): number | null {
  return b.limit_usd > 0 ? Math.max(0, b.limit_usd - b.committed_usd) : null;
}
export function spendWarnings(b: CostReport["budget"]): number[] {
  return b.limit_usd > 0
    ? b.thresholds.filter((t) => b.committed_usd >= (b.limit_usd * t) / 100)
    : [];
}
export function costCsv(report: CostReport): string {
  const rows: unknown[][] = [
    [
      "Dimension",
      "Provider / model",
      "Requests",
      "Input tokens",
      "Output tokens",
      "Actual USD",
      "Estimated USD",
      "Legacy USD (unknown basis)",
      "Unknown cost requests",
    ],
  ];
  for (const g of report.groups)
    rows.push([
      g.dimension,
      g.label,
      g.requests,
      g.input_tokens,
      g.output_tokens,
      g.actual_usd ?? "Unknown",
      g.estimated_usd ?? "Unknown",
      g.legacy_usd ?? "Unknown",
      g.unknown_requests,
    ]);
  rows.push(
    [],
    [
      "UTC period",
      "Requests",
      "Actual USD",
      "Estimated USD",
      "Legacy USD",
      "Unknown cost requests",
    ],
  );
  for (const t of report.trend)
    rows.push([
      t.bucket,
      t.requests,
      t.actual_usd ?? "Unknown",
      t.estimated_usd ?? "Unknown",
      t.legacy_usd ?? "Unknown",
      t.unknown_requests,
    ]);
  return rows.map((r) => r.map((v) => safeCsvCell(String(v))).join(",")).join("\r\n");
}
