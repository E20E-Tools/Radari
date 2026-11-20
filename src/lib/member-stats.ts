import type { AppRole } from "./roles";

/** One row of per-account activity counts from `member_activity_stats`. */
export interface MemberStatsRow {
  user_id: string;
  sign_ins: number;
  edits: number;
  questions: number;
  last_activity: string | null;
}

export interface MemberBase {
  userId: string;
  email: string;
  createdAt: string;
  lastSignIn: string | null;
  role: AppRole;
  suspended?: boolean;
}

/** Maps one page of accounts onto their aggregated activity rows. Accounts with
 *  no activity row get zeros; the database aggregates, the page never scans. */
export function mapMemberStats(
  users: MemberBase[],
  stats: MemberStatsRow[],
): (MemberBase & {
  signIns: number;
  edits: number;
  questions: number;
  lastActivity: string | null;
})[] {
  const byId = new Map(stats.map((s) => [s.user_id, s]));
  return users.map((u) => {
    const s = byId.get(u.userId);
    return {
      ...u,
      suspended: Boolean(u.suspended),
      signIns: s?.sign_ins ?? 0,
      edits: s?.edits ?? 0,
      questions: s?.questions ?? 0,
      lastActivity: s?.last_activity ?? null,
    };
  });
}
