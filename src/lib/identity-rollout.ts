/** Legacy behavior is permitted only for a known absent table or explicit disabled row. */
export function identityRolloutMode(
  row: { execution_enabled: boolean } | null,
  error: { code?: string } | null,
): "legacy" | "reserved" | "unavailable" {
  if (error) return ["42P01", "PGRST205"].includes(error.code ?? "") ? "legacy" : "unavailable";
  if (!row || typeof row.execution_enabled !== "boolean") return "unavailable";
  return row.execution_enabled ? "reserved" : "legacy";
}
