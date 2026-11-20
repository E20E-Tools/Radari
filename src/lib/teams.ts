// R22 team usage: shared labels and error mapping (pure, client-safe).
export const USAGE_STATUSES = ["evaluating", "using", "retiring"] as const;
export type UsageStatus = (typeof USAGE_STATUSES)[number];

export const USAGE_LABEL: Record<UsageStatus, string> = {
  evaluating: "Evaluating",
  using: "Using",
  retiring: "Retiring",
};

/** Map database errors to plain messages; never echo raw provider text. */
export function teamErrorText(message: string | undefined | null): string {
  const m = (message ?? "").toLowerCase();
  if (/pgrst202|pgrst205|does not exist|could not find/.test(m))
    return "Team usage is not installed yet.";
  if (/role holders only/.test(m)) return "Only staff accounts can view this report.";
  if (/admins only|team owner|sign in required|permission denied|42501/.test(m))
    return "You are not allowed to change this team.";
  if (/teams_name_uq|duplicate key/.test(m)) return "A team with this name already exists.";
  if (/teams_name_len|name/.test(m) && /check|length|characters/.test(m))
    return "Team name must be 2–80 characters.";
  if (/unknown owner/.test(m)) return "The selected owner account was not found.";
  if (/invalid status/.test(m)) return "Choose evaluating, using or retiring.";
  if (/unknown team/.test(m)) return "That team no longer exists.";
  if (/unknown technology/.test(m)) return "That technology no longer exists.";
  return "Something went wrong. Please try again.";
}
