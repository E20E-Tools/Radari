export type AiSuspension = {
  id: string;
  user_id: string;
  reason: string;
  blocked_at: string;
  expires_at: string;
  released_at: string | null;
};

export type AiSuspensionState = "released" | "active" | "expired";

/** Status of one persisted AI suspension row. */
export function aiSuspensionState(row: AiSuspension, now = Date.now()): AiSuspensionState {
  if (row.released_at) return "released";
  return Date.parse(row.expires_at) > now ? "active" : "expired";
}
